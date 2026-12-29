import type { EntityManager } from "@mikro-orm/postgresql";

import {
  MAX_READINGS,
  PICTURES_PER_CALL,
  SUGGESTIONS_PER_CALL,
  type DiscordBotConfig,
} from "../../config/DiscordBotConfig.js";
import { logger } from "../../utils/logger.js";
import { monthOf, nextMonth, type UsedUp } from "../serviceAccount/budget.js";
import type { ClaudeClient, TriagePicture } from "../serviceAccount/claudeTriage.js";
import { CATEGORY_NAMES } from "./tags.js";
import { askClaude } from "../serviceAccount/askClaude.js";
import {
  suggestionsRequest,
  suggestionsSchema,
  ticketRequest,
  ticketSchema,
  type KnownIdea,
  type SuggestionsAnswer,
  type SuggestionStatus,
} from "./claude.js";
import { checkCase } from "../cases/answer.js";
import { keyOf } from "../cases/caseKey.js";
import { prepareQuestion } from "../cases/question.js";
import { joinCases } from "../cases/repeats.js";
import { askLater, askNoMore, saveAnswer, ticketAsk } from "../cases/store.js";
import type { Clock } from "../telegramBridge/outbox.js";
import { allNotes, keyWords, notesFor, VERSIONS } from "./gameNotes.js";
import * as critical from "./critical.js";
import { refreshRecords } from "./records.js";
import { DiscordError, type DiscordRest } from "./rest.js";
import * as store from "./store.js";
import type { DiscordAttachment, DiscordMessage } from "./types.js";
import { conversationOf, gameNamesGiven, hashOf, plainLine, postCleaner, postWords, type Post } from "./words.js";

/**
 * Reads what waits, one thing at a time: tickets first, then suggestions.
 * It runs when {@link Reader.wake} is called and when the next thing falls
 * due (one timer, set only while something waits); it never looks for work on
 * a clock of its own. What waits is in the database, so a restart carries on
 * where the last server stopped.
 *
 * Tickets and suggestions are never in one question. When the money for
 * reports and suggestions is used up, only suggestions stop; tickets go on
 * until the whole month's limit (`serviceAccount/budget.ts`). The owner is
 * told once of each, and both go on by themselves when the next month starts.
 *
 * It also tells the owner of critical tickets, before anything else it does.
 */

/** A backlog this big gets the whole list of release notes, which Claude keeps between questions. */
const BACKLOG = 4;
/** Lines of the owner's list given to Claude for matching: all, up to the first number, else the most alike. */
const ALL_IDEAS = 150;
const LIKELY_IDEAS = 60;

const RETRY_MS = [60_000, 5 * 60_000, 15 * 60_000, 60 * 60_000];
/** Longest one timer runs (JavaScript's own limit is 24 days). */
const LONGEST_TIMER_MS = 20 * 24 * 3_600_000;

/** Why nothing is read, tickets included. `limit`: the whole month's money. */
export type Halt = "limit" | "setup" | "busy" | "discord";
/** Why one reading stopped; `share` can only come from suggestions. */
type Stop = Halt | "share";

export interface ReaderDeps {
  readonly em: () => EntityManager;
  readonly rest: DiscordRest;
  readonly claude: () => ClaudeClient | null;
  readonly clock: Clock;
  readonly config: DiscordBotConfig;
  readonly isTeam: (userId: string) => boolean;
  readonly picture: (file: DiscordAttachment) => Promise<TriagePicture | null>;
  /** Tells the owner which money is used up, once a month at most for each. */
  readonly tellLimit: (which: UsedUp) => Promise<void>;
  /** Tells the owner of these critical tickets in one message; false when it did not go out. */
  readonly tellCritical: (tickets: readonly critical.Untold[]) => Promise<boolean>;
  readonly onState: (halt: Halt | null, readAt: number | null) => void;
  /** Suggestions wait until this moment; tickets go on. */
  readonly onSuggestionsPaused: (until: number) => void;
}

const missing = (error: unknown): boolean => error instanceof DiscordError && error.status === 404;
const forbidden = (error: unknown): boolean => error instanceof DiscordError && error.status === 403;

/** Reactions on a post, thumbs down left out. */
export const reactionsOf = (message: DiscordMessage): number =>
  (message.reactions ?? []).filter((reaction) => !(reaction.emoji?.name ?? "").startsWith("👎")).reduce((sum, reaction) => sum + reaction.count, 0);

const alike = (a: ReadonlySet<string>, b: ReadonlySet<string>): number => [...a].filter((word) => b.has(word)).length;

/** The lines Claude may match the posts to. */
const ideasFor = (ideas: readonly KnownIdea[], posts: readonly Post[]): readonly KnownIdea[] => {
  if (ideas.length <= ALL_IDEAS) return ideas;
  const words = posts.map((post) => keyWords(`${post.title} ${post.text}`));
  return ideas
    .map((idea) => {
      const own = keyWords(idea.line);
      return { idea, score: Math.max(...words.map((post) => alike(post, own))) };
    })
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, LIKELY_IDEAS)
    .map(({ idea }) => idea);
};

type PostAnswer = SuggestionsAnswer["posts"][number];

/** The status to suggest: only what the server can check. */
const checkedStatus = (
  answer: PostAnswer,
  joined: KnownIdea | undefined,
  notes: string
): { status: SuggestionStatus | null; version: string | null; reason: string } => {
  const reason = plainLine(answer.reason, 200);
  const unsure = (why = reason) => ({ status: null, version: null, reason: why });
  switch (answer.status) {
    case "already_exists": {
      const version = answer.version.trim().replace(/^v(?=\d)/i, "");
      const shown = VERSIONS.has(version) && notes.split("\n").some((line) => line.startsWith(`${version} | `));
      return shown ? { status: "already_exists", version, reason } : unsure("Claude thinks the game has this, but could not say since which version.");
    }
    case "planned":
    case "not_doing":
      return joined?.status === answer.status ? { status: answer.status, version: null, reason } : unsure();
    case "under_review":
      return { status: "under_review", version: null, reason };
    case "unsure":
      return unsure();
  }
};

export class Reader {
  private running = false;
  private again = false;
  private stopped = false;
  private timer: unknown = null;
  private failures = 0;
  private haltedUntil = 0;
  private suggestionsUntil = 0;
  private tellFailures = 0;
  private tellAfter = 0;

  constructor(private readonly deps: ReaderDeps) {}

  stop(): void {
    this.stopped = true;
    if (this.timer !== null) this.deps.clock.clearTimeout(this.timer);
    this.timer = null;
  }

  /** Something may be due. Never throws. */
  wake(): void {
    if (this.stopped) return;
    if (this.running) {
      this.again = true;
      return;
    }
    this.running = true;
    void this.run()
      .catch((error) => {
        logger.error(`Discord bot: reading failed: ${error}`);
        this.halt("busy");
      })
      .finally(() => {
        this.running = false;
        if (this.again) {
          this.again = false;
          this.wake();
        } else void this.plan();
      });
  }

  private async plan(): Promise<void> {
    if (this.stopped) return;
    const due: number[] = [];
    let tell = false;
    try {
      const { ticket, suggestion } = await store.nextDueAt(this.deps.em());
      if (ticket !== null) due.push(ticket);
      if (suggestion !== null) due.push(Math.max(suggestion, this.suggestionsUntil));
      tell = await critical.hasUntold(this.deps.em());
    } catch {
      due.push(this.deps.clock.now() + RETRY_MS[0]!);
    }
    if (this.stopped || this.running) return;
    if (this.timer !== null) this.deps.clock.clearTimeout(this.timer);
    this.timer = null;
    const times = [...due.map((at) => Math.max(at, this.haltedUntil)), ...(tell ? [this.tellAfter] : [])];
    if (times.length === 0) return;
    const { clock } = this.deps;
    const wait = Math.min(...times) - clock.now();
    this.timer = clock.setTimeout(() => {
      this.timer = null;
      this.wake();
    }, Math.min(Math.max(wait, 0), LONGEST_TIMER_MS));
  }

  private halt(why: Halt): void {
    const now = this.deps.clock.now();
    if (why === "limit") this.haltedUntil = nextMonth(now);
    else {
      this.haltedUntil = now + (why === "setup" ? RETRY_MS.at(-1)! : RETRY_MS[Math.min(this.failures, RETRY_MS.length - 1)]!);
      this.failures += 1;
    }
    this.deps.onState(why, null);
  }

  private async tellUsedUp(which: UsedUp): Promise<void> {
    if (await store.claimLimitNotice(this.deps.em(), monthOf(this.deps.clock.now()), which)) await this.deps.tellLimit(which);
  }

  /** Sends what the owner has not been told yet; what does not go out is tried again later. */
  private async tellCritical(): Promise<void> {
    const { clock, em } = this.deps;
    if (clock.now() < this.tellAfter) return;
    const { tickets, waitUntil } = await critical.takeUntold(em(), clock.now());
    if (waitUntil !== null) this.tellAfter = waitUntil;
    if (tickets.length === 0) return;
    if (await this.deps.tellCritical(tickets)) {
      this.tellFailures = 0;
      return;
    }
    await critical.giveBack(em(), tickets);
    this.tellAfter = clock.now() + RETRY_MS[Math.min(this.tellFailures++, RETRY_MS.length - 1)]!;
  }

  private async run(): Promise<void> {
    const { clock, em } = this.deps;
    await this.tellCritical();
    if (clock.now() < this.haltedUntil) return;
    for (;;) {
      if (this.stopped) return;
      const ticket = await store.nextDueTicket(em(), clock.now());
      if (!ticket && clock.now() < this.suggestionsUntil) return;
      const halt = ticket ? await this.readTicket(ticket) : await this.readSuggestions();
      if (ticket) await this.tellCritical();
      if (halt === "nothing") return;
      if (!ticket && (halt === "share" || halt === "limit")) {
        // Tickets may still have money, and find out by themselves when that is gone too.
        this.suggestionsUntil = nextMonth(clock.now());
        this.deps.onState(null, null);
        this.deps.onSuggestionsPaused(this.suggestionsUntil);
        await this.tellUsedUp(halt);
        continue;
      }
      if (halt === "share" || halt === "limit") {
        this.halt("limit");
        return this.tellUsedUp("limit");
      }
      if (halt) return this.halt(halt);
      this.failures = 0;
      this.deps.onState(null, clock.now());
    }
  }

  /** Reads one ticket. Answers why to stop, or null to go on. */
  private async readTicket(ticket: store.DueTicket): Promise<Stop | null> {
    const { em, rest, clock } = this.deps;
    let messages: DiscordMessage[];
    try {
      messages = await rest.messages(ticket.channelId);
    } catch (error) {
      if (missing(error)) await store.deleteTicket(em(), ticket.channelId);
      else if (forbidden(error)) await store.settleTicket(em(), ticket);
      else return "discord";
      return null;
    }
    const authors = messages.flatMap((message) => [message.author, ...(message.mentions ?? [])]).filter((user) => user && !user.bot);
    const given = gameNamesGiven(messages, this.deps.isTeam);
    const accounts = await store.accountsOf(em(), given.player, given.names);
    const names = [...(await store.gameNamesOf(em(), authors.map((user) => user!.id))), ...accounts.map((account) => account.username)];
    const conversation = conversationOf(messages, this.deps.isTeam, names);
    if (conversation.lines.length === 0) {
      if (ticket.wordsHash !== null) await store.forgetTicketWords(em(), ticket.channelId);
      else await askNoMore(em(), keyOf({ kind: "ticket", id: ticket.channelId }), "");
      await store.settleTicket(em(), ticket);
      return null;
    }
    // Only when it is certain. Discord gives the last 100 messages, so a name seen before may have left them: it stays.
    if (accounts.length > 0 || ticket.wordsDeleted) await store.saveTicketPlayer(em(), ticket.channelId, accounts.length === 1 ? accounts[0]!.userid : null);
    const { again, earlier: earlierDraft } = await ticketAsk(em(), ticket.channelId);
    if (conversation.hash === ticket.wordsHash && !again) {
      await store.settleTicket(em(), ticket);
      return null;
    }
    const claude = this.deps.claude();
    if (!claude) return "setup";

    const present = new Set(conversation.pictures.map((picture) => picture.id));
    // A picture was deleted: what was said about the earlier ones may hold it, so all that are left are looked at again.
    const fresh = ticket.picturesRead.some((id) => !present.has(id));
    const earlier = fresh ? "" : ticket.pictures;
    const known = new Set(fresh ? [] : ticket.picturesRead);
    const unseen = conversation.pictures.filter((picture) => !known.has(picture.id));
    const pictures: TriagePicture[] = [];
    for (const file of unseen.slice(-PICTURES_PER_CALL)) {
      const picture = await this.deps.picture(file);
      if (picture) pictures.push(picture);
    }
    const readAt = clock.now();
    const ref = { kind: "ticket", id: ticket.channelId } as const;
    // Discord's own copy of the words says more than the summary kept from the last reading.
    const about = await prepareQuestion(em(), ref, readAt, conversation.lines.join("\n"), names);
    // Deleted on Discord just now: its row is gone, and so is the question.
    if (!about) return null;
    const words = { lines: conversation.lines, earlierPictures: earlier, pictures, missingPictures: unseen.length - pictures.length, earlierDraft };
    if (this.stopped) return "busy";
    const put = (one: typeof words) => askClaude(em, claude, ticketRequest(one, about.question), ticketSchema, () => clock.now(), { usedFor: "tickets" });
    let asked = await put(words);
    if (asked.kind === "unreadable" && asked.refused && pictures.length > 0) {
      asked = await put({ ...words, pictures: [], missingPictures: unseen.length });
    }
    if (asked.kind === "stop") {
      // It cannot be read again now, so what may hold a deleted message goes at once.
      if (ticket.wordsDeleted) await store.forgetTicketWords(em(), ticket.channelId);
      // The owner pressed for it and waits: the page says why nothing comes.
      if (again) await askLater(em(), about.subject.key, asked.stop === "share" ? "limit" : asked.stop, clock.now());
      return asked.stop;
    }
    if (asked.kind === "unreadable") {
      await store.ticketTryFailed(em(), ticket, MAX_READINGS, clock.now() + RETRY_MS[1]!);
      if (again && ticket.attempts + 1 >= MAX_READINGS) await askNoMore(em(), about.subject.key, "unreadable");
      return null;
    }
    const { answer } = asked;
    const line = (text: string, max: number) => plainLine(text, max, conversation.clean);
    await store.saveTicketReading(
      em(),
      ticket,
      {
        kind: answer.kind,
        title: line(answer.title, 120) || "No title",
        summary: line(answer.summary, 500),
        pictures: line(answer.pictures, 400),
        sure: answer.sure,
        critical: answer.critical,
      },
      conversation.hash,
      [...present],
      clock.now()
    );
    const { answer: checked, sameAs } = checkCase(answer, about.question, about.names);
    if ((await saveAnswer(em(), ref, checked, readAt)) && sameAs !== null) await joinCases(em(), about.subject.key, sameAs, "claude");
    return null;
  }

  /** Reads the next few suggestions together. */
  private async readSuggestions(): Promise<Stop | "nothing" | null> {
    const { em, rest, clock } = this.deps;
    const waiting = await store.waitingSuggestions(em(), clock.now(), SUGGESTIONS_PER_CALL);
    if (waiting.length === 0) return "nothing";
    // One that failed before goes by itself, so it cannot hold the others up.
    const batch = waiting[0]!.attempts > 0 ? waiting.slice(0, 1) : waiting.filter((post) => post.attempts === 0);

    const posts: (store.WaitingSuggestion & Post & { hash: string; clean: (text: string) => string })[] = [];
    for (const entry of batch) {
      let message: DiscordMessage;
      try {
        message = await rest.message(entry.threadId, entry.threadId);
      } catch (error) {
        if (missing(error)) await store.forgetSuggestionWords(em(), entry.threadId);
        else if (forbidden(error)) await store.countSuggestionTry(em(), [entry.threadId], 1);
        else return "discord";
        continue;
      }
      await store.saveReactions(em(), entry.threadId, reactionsOf(message));
      const names = await store.gameNamesOf(em(), message.author ? [message.author.id] : []);
      const words = postWords(entry.title, message, names);
      const hash = hashOf(words);
      if (hash === entry.wordsHash) await store.keepReading(em(), entry.threadId);
      else posts.push({ ...entry, ...words, hash, clean: postCleaner(message, names) });
    }
    if (posts.length === 0) return null;
    const claude = this.deps.claude();
    if (!claude) return "setup";
    if (this.stopped) return "busy";

    const backlog = (await store.countBacklog(em())) >= BACKLOG;
    const notes = backlog ? allNotes() : notesFor(posts.map((post) => `${post.title} ${post.text}`).join("\n"));
    const own = new Set(posts.map((post) => post.groupId));
    const ideas = ideasFor((await store.knownIdeas(em())).filter((idea) => !own.has(idea.id)), posts);
    const request = suggestionsRequest(
      posts.map((post) => ({ title: post.title, text: post.text, category: post.category || CATEGORY_NAMES.none, inGame: post.inGame })),
      ideas,
      notes,
      backlog
    );
    const asked = await askClaude(em, claude, request, suggestionsSchema, () => clock.now(), { usedFor: "discord" });
    if (asked.kind === "stop") return asked.stop;
    const answers = new Map(asked.kind === "answer" ? asked.answer.posts.map((answer) => [answer.post, answer]) : []);
    const lineOf = new Map<number, number>();
    const unanswered: string[] = [];
    for (const [index, post] of posts.entries()) {
      const answer = answers.get(index + 1);
      const line = answer ? plainLine(answer.line, 160, post.clean) : "";
      if (!answer || !line) {
        unanswered.push(post.threadId);
        continue;
      }
      // Only a line that was offered, or an earlier post of this very list, can be joined.
      const [, where, number] = /^([LP])(\d+)$/.exec(answer.same_as.trim()) ?? [];
      const joined = where === "L" ? ideas.find((idea) => idea.id === Number(number)) : undefined;
      const join = joined?.id ?? (where === "P" && Number(number) <= index ? (lineOf.get(Number(number)) ?? null) : null);
      const saved = await store.saveReading(
        em(),
        { threadId: post.threadId, line, ...checkedStatus(answer, joined, notes), wordsHash: post.hash, join },
        clock.now()
      );
      if (saved !== null) lineOf.set(index + 1, saved);
    }
    await refreshRecords(em(), [...new Set(lineOf.values())]);
    await store.countSuggestionTry(em(), unanswered, MAX_READINGS);
    return null;
  }
}
