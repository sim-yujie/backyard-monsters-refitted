import type { EntityManager } from "@mikro-orm/postgresql";

import { dashboardLink } from "../../config/AlertConfig.js";
import { discordBotSetup, TICKET_QUIET_MS, type DiscordBotConfig, type DiscordBotSetup } from "../../config/DiscordBotConfig.js";
import { MONTHLY_LIMIT_MICROS, OTHERS_LIMIT_MICROS } from "../../config/ServiceAccountConfig.js";
import { logger } from "../../utils/logger.js";
import type { SendTelegram } from "../alerts/telegram.js";
import type { UsedUp } from "../serviceAccount/budget.js";
import type { ClaudeClient, TriagePicture } from "../serviceAccount/claudeTriage.js";
import { realClock, type Clock } from "../telegramBridge/outbox.js";
import { Gateway, type GatewaySocket } from "./gateway.js";
import { criticalMessage } from "./critical.js";
import { fetchPicture } from "./pictures.js";
import { reactionsOf, Reader, type Halt } from "./reader.js";
import { refreshAllRecords, refreshRecordOf } from "./records.js";
import { DiscordError, makeDiscordRest, type DiscordRest, type RestFetch } from "./rest.js";
import * as store from "./store.js";
import { missingStatusTags, readTags } from "./tags.js";
import {
  ChannelType,
  idTime,
  isHidden,
  isThreadType,
  type DiscordAttachment,
  type DiscordChannel,
  type DiscordGuild,
  type DiscordMessage,
  type DiscordTag,
} from "./types.js";
import { plainLine } from "./words.js";

/**
 * The Discord bot (owner, 26 Dec 2026; docs/design/discord-bot.md): reads
 * #suggestions and the tickets as they happen and puts what they are about on
 * the dashboard. It writes nothing on Discord; the owner's click on a tag is
 * `dashboard.ts`.
 *
 * - One server at a time is connected: the one holding the Redis lease
 *   {@link LEASE_KEY}, as with the Telegram chat bridge. While the owner's
 *   switch is off there is no lease, no connection and no timer.
 * - `gateway.ts` pushes events in. What is written because of them goes
 *   through one queue, in order, at most {@link MAX_QUEUE} long; past that,
 *   events are dropped and the whole list is gone through once instead.
 * - {@link Session.sync} goes through the whole list once: at each new session
 *   (a start, or a gap too long for Discord to replay). It is also the first
 *   reading of everything old, and can be cut off and started again at will.
 * - `reader.ts` asks Claude, from what waits in the database.
 *
 * Everything here catches its own failures: Discord or Claude being down, or
 * a fault in the bot, never reaches the game.
 */

export const LEASE_KEY = "discord-bot:lease";
export const STATUS_KEY = "discord-bot:status";
/** Tells every server that the switch moved. */
export const CONTROL_CHANNEL = "discord-bot:control";

const LEASE_MS = 30_000;
const RENEW_MS = 10_000;
const RETRY_LEAD_MS = 15_000;
const STATUS_TTL_MS = 60_000;
const MAX_QUEUE = 1000;
/** Reactions come in bursts: the post is counted once, this long after the first. */
const REACTION_WAIT_MS = 30_000;

export interface BotRedis {
  send(command: string, args: string[]): Promise<unknown>;
}

export interface BotDeps {
  readonly em: () => EntityManager;
  readonly redis: BotRedis;
  readonly claude: () => ClaudeClient | null;
  readonly telegram: SendTelegram;
  /** Calls the listener whenever the switch may have moved, and once it listens; answers its stop. */
  readonly onControl: (listener: () => void) => () => void;
  readonly setup?: DiscordBotSetup;
  readonly clock?: Clock;
  readonly fetch?: RestFetch;
  readonly connect?: (url: string) => GatewaySocket;
  readonly picture?: (file: DiscordAttachment) => Promise<TriagePicture | null>;
}

export type LineState = "connecting" | "connected" | "down" | "refused";

/** What the connected server says about itself, for the dashboard of any server. No key, no names. */
export interface BotStatus {
  readonly state: LineState;
  readonly reason: string | null;
  /** What the owner should put right, in plain words. */
  readonly problems: readonly string[];
  readonly lastEventAt: number | null;
  readonly lastReadAt: number | null;
  /** Going through the whole list now. */
  readonly listing: boolean;
  /** Every open ticket was found since this server connected, so none is missing. */
  readonly ticketsSeen: boolean;
  /** Why Claude is not being asked at the moment, about tickets either. */
  readonly halt: Halt | null;
  /** Unix milliseconds: until then no suggestion is read, because their money is used up. Tickets are. */
  readonly suggestionsPausedUntil: number | null;
}

const isClosedTicket = (channel: DiscordChannel): boolean =>
  channel.thread_metadata?.archived === true || channel.thread_metadata?.locked === true || /^(closed|archived?|transcripts?)\b/i.test(channel.name ?? "");

/**
 * Whether Discord archived a thread by itself because nobody wrote. A person
 * who closes a post does it sooner than that; the bot is told only when.
 */
const wentQuiet = ({ id, last_message_id, thread_metadata: meta }: DiscordChannel): boolean => {
  if (!meta?.archived || !meta.archive_timestamp || !meta.auto_archive_duration) return false;
  const quietMs = new Date(meta.archive_timestamp).getTime() - idTime(last_message_id ?? id).getTime();
  return quietMs >= meta.auto_archive_duration * 60_000 * 0.95;
};

const isForum = (type: number): boolean => type === ChannelType.Forum || type === ChannelType.Media;

/** Telegram's words when money is used up. */
const LIMIT_MESSAGES: Readonly<Record<UsedUp, string>> = {
  limit: `This month's $${MONTHLY_LIMIT_MICROS / 1e6} for Claude is used up. Nothing is read until next month, Discord tickets included; what comes in until then waits.`,
  share: `This month's $${OTHERS_LIMIT_MICROS / 1e6} for reports and suggestions is used up. New ones wait until next month. Discord tickets are still read, with what is left of the $${MONTHLY_LIMIT_MICROS / 1e6}.`,
};

/** One stretch of being the connected server: from getting the lease to losing it. */
export class Session {
  private readonly gateway: Gateway;
  private readonly reader: Reader;
  private queue: Promise<void> = Promise.resolve();
  private queued = 0;
  private overflowed = false;
  private stopped = false;
  private ownerId: string | null = null;
  private tags: readonly DiscordTag[] = [];
  private readonly posts = new Set<string>();
  private readonly tickets = new Set<string>();
  private readonly reactionTimers = new Map<string, unknown>();
  private toldRefusal = false;
  private status: BotStatus = {
    state: "connecting",
    reason: null,
    problems: [],
    lastEventAt: null,
    lastReadAt: null,
    listing: false,
    ticketsSeen: false,
    halt: null,
    suggestionsPausedUntil: null,
  };

  constructor(
    private readonly config: DiscordBotConfig,
    private readonly rest: DiscordRest,
    private readonly clock: Clock,
    private readonly deps: BotDeps,
    private readonly publish: (status: BotStatus) => void
  ) {
    const anyHost = config.apiUrl.startsWith("http://");
    this.reader = new Reader({
      em: deps.em,
      rest,
      claude: deps.claude,
      clock,
      config,
      isTeam: (id) => id === this.ownerId || config.teamIds.has(id),
      picture: deps.picture ?? ((file) => fetchPicture(file, { anyHost })),
      tellLimit: async (which) => {
        const link = dashboardLink("suggestions");
        await deps.telegram(
          `${LIMIT_MESSAGES[which]}${link ? `\n${link}` : ""}`
        );
      },
      tellCritical: async (tickets) => {
        const result = await deps.telegram(criticalMessage(tickets, config.guildId));
        if (!result.sent) logger.warn(`Discord bot: the owner was not told of ${tickets.length} critical ticket(s): ${result.reason}`);
        return result.sent;
      },
      onState: (halt, readAt) => this.say({ halt, ...(readAt !== null && { lastReadAt: readAt }) }),
      onSuggestionsPaused: (until) => this.say({ suggestionsPausedUntil: until }),
    });
    this.gateway = new Gateway({
      token: config.token,
      info: () => rest.gateway(),
      clock,
      anyHost,
      ...(deps.connect && { connect: deps.connect }),
      // For a server the bot is on, GUILD_CREATE follows with everything `sync` needs.
      onNewSession: (guildIds) => {
        // What happened since the last line was lost: only the look through the list says what is there.
        this.say({ ticketsSeen: false });
        if (!guildIds.includes(config.guildId)) this.say({ problems: ["The bot is not on your Discord server. Invite it, or check DISCORD_BOT_GUILD_ID."] });
      },
      onEvent: (type, data) => this.event(type, data),
      onState: (state, reason) => {
        if (state !== this.status.state) logger.info(`Discord bot: ${state}${reason ? ` (${reason})` : ""}`);
        this.say({ state, reason });
        if (state === "refused" && !this.toldRefusal) {
          this.toldRefusal = true;
          void deps.telegram(`The Discord bot has stopped: ${reason}`).catch(() => undefined);
        }
      },
    });
  }

  start(): void {
    this.publish(this.status);
    // The first look through the list wakes the reader.
    this.gateway.start();
  }

  stop(): void {
    this.stopped = true;
    this.gateway.stop();
    this.reader.stop();
    for (const timer of this.reactionTimers.values()) this.clock.clearTimeout(timer);
    this.reactionTimers.clear();
  }

  /** Everything queued so far is done (tests). */
  settled(): Promise<void> {
    return this.queue;
  }

  current(): BotStatus {
    return this.status;
  }

  /** Looks for what waits to be read. */
  look(): void {
    this.reader.wake();
  }

  private say(change: Partial<BotStatus>): void {
    this.status = { ...this.status, ...change };
    if (!this.stopped) this.publish(this.status);
  }

  /** One thing after another; a failed one is logged and the next goes on. */
  private enqueue(what: string, run: () => Promise<void>): void {
    if (this.stopped) return;
    if (this.queued >= MAX_QUEUE) {
      this.overflowed = true;
      this.say({ ticketsSeen: false });
      return;
    }
    this.queued += 1;
    this.queue = this.queue
      .then(() => (this.stopped ? undefined : run()))
      .catch((error) => logger.warn(`Discord bot: ${what} failed: ${error}`))
      .then(() => {
        this.queued -= 1;
        if (this.overflowed && this.queued === 0) {
          this.overflowed = false;
          this.relist();
        }
      });
  }

  /** Goes through the whole list again, asking Discord for it. */
  private relist(): void {
    this.enqueue("going through the list", async () => {
      const [channels, threads] = await Promise.all([this.rest.channels(this.config.guildId), this.rest.activeThreads(this.config.guildId)]);
      await this.sync(channels, threads);
    });
  }

  /* ── What is what ───────────────────────────────────────────────── */

  private isPost(channel: DiscordChannel): boolean {
    return isThreadType(channel.type) && channel.parent_id === this.config.suggestionsId;
  }

  private isTicket(channel: DiscordChannel): boolean {
    const { ticketParentIds, ticketIgnoreIds, suggestionsId } = this.config;
    return (
      (channel.type === ChannelType.Text || isThreadType(channel.type)) &&
      channel.parent_id != null &&
      ticketParentIds.has(channel.parent_id) &&
      channel.parent_id !== suggestionsId &&
      !ticketIgnoreIds.has(channel.id) &&
      // A channel named in the settings holds tickets; it is not one.
      !ticketParentIds.has(channel.id) &&
      !isHidden(channel)
    );
  }

  /* ── Events ─────────────────────────────────────────────────────── */

  private event(type: string, data: any): void {
    const guildId = type.startsWith("GUILD_") ? data?.id : data?.guild_id;
    if (guildId !== undefined && guildId !== this.config.guildId) return;
    if (this.handle(type, data)) this.say({ lastEventAt: this.clock.now() });
  }

  /** Whether the event was one the bot cares about. */
  private handle(type: string, data: any): boolean {
    const em = () => this.deps.em();
    switch (type) {
      case "GUILD_CREATE": {
        const guild = data as DiscordGuild;
        if (guild.unavailable) return false;
        this.ownerId = guild.owner_id ?? this.ownerId;
        this.enqueue("going through the list", () => this.sync(guild.channels ?? [], guild.threads ?? []));
        return true;
      }
      case "GUILD_UPDATE":
        this.ownerId = data.owner_id ?? this.ownerId;
        return true;
      case "GUILD_DELETE":
        if (data.unavailable !== true) this.say({ ticketsSeen: false, problems: ["The bot is not on your Discord server any more. Invite it again."] });
        return true;
      case "CHANNEL_CREATE":
      case "CHANNEL_UPDATE":
      case "THREAD_CREATE":
      case "THREAD_UPDATE":
        return this.channelSeen(data as DiscordChannel);
      case "THREAD_LIST_SYNC": {
        const threads = (data.threads ?? []) as DiscordChannel[];
        return threads.map((thread) => this.channelSeen(thread)).some(Boolean);
      }
      case "CHANNEL_DELETE":
      case "THREAD_DELETE": {
        const id = String(data.id);
        const wasPost = this.posts.delete(id) || data.parent_id === this.config.suggestionsId;
        const wasTicket = this.tickets.delete(id);
        if (wasPost) this.enqueue("a deleted suggestion", () => store.deleteSuggestion(em(), id));
        if (wasTicket) this.enqueue("a deleted ticket", () => store.deleteTicket(em(), id));
        return wasPost || wasTicket;
      }
      case "MESSAGE_CREATE":
      case "MESSAGE_UPDATE":
        return this.messageSeen(data as DiscordMessage);
      case "MESSAGE_DELETE":
        return this.messagesDeleted(String(data.channel_id), [String(data.id)]);
      case "MESSAGE_DELETE_BULK":
        return this.messagesDeleted(String(data.channel_id), (data.ids ?? []).map(String));
      case "MESSAGE_REACTION_ADD":
      case "MESSAGE_REACTION_REMOVE":
      case "MESSAGE_REACTION_REMOVE_ALL":
      case "MESSAGE_REACTION_REMOVE_EMOJI": {
        const id = String(data.channel_id);
        if (data.message_id !== id || !this.posts.has(id)) return false;
        if (!this.reactionTimers.has(id)) {
          this.reactionTimers.set(
            id,
            this.clock.setTimeout(() => {
              this.reactionTimers.delete(id);
              this.enqueue("counting reactions", () => this.lookAgain(id));
            }, REACTION_WAIT_MS)
          );
        }
        return true;
      }
      default:
        return false;
    }
  }

  private channelSeen(channel: DiscordChannel): boolean {
    if (channel.id === this.config.suggestionsId) {
      const names = (tags: readonly DiscordTag[]) => JSON.stringify(tags.map((tag) => [tag.id, tag.name]));
      const changed = names(this.tags) !== names(channel.available_tags ?? []);
      if (changed) this.relist();
      return changed;
    }
    if (this.isPost(channel)) {
      this.posts.add(channel.id);
      this.enqueue("a suggestion", async () => {
        await this.savePost(channel);
        await refreshRecordOf(this.deps.em(), channel.id);
        this.reader.wake();
      });
      return true;
    }
    if (this.isTicket(channel)) {
      const known = this.tickets.has(channel.id);
      const closed = isClosedTicket(channel);
      this.tickets.add(channel.id);
      this.enqueue("a ticket", async () => {
        // An old closed ticket that only got a new name is not taken in now.
        if (known || !closed) await store.saveTicket(this.deps.em(), channel.id, idTime(channel.id), closed, null);
      });
      return true;
    }
    // Ticket tools often move a closed ticket to another category.
    if (this.tickets.delete(channel.id)) {
      this.enqueue("a moved ticket", () => store.closeTicket(this.deps.em(), channel.id, this.clock.now()));
      return true;
    }
    return false;
  }

  private messageSeen(message: DiscordMessage): boolean {
    const { channel_id: channelId } = message;
    if (this.posts.has(channelId)) {
      // Only the opening post is the suggestion; the talk under it is not read.
      if (message.id !== channelId) return false;
      this.enqueue("a suggestion's words", async () => {
        await store.requeueSuggestion(this.deps.em(), channelId);
        this.reader.wake();
      });
      return true;
    }
    if (!this.tickets.has(channelId)) return false;
    const { author } = message;
    if (author && (author.id === this.ownerId || this.config.teamIds.has(author.id))) return true;
    // The ticket tool's own messages count only when they carry the player's answers to its form.
    const byTool = author?.bot === true || message.webhook_id !== undefined;
    if (byTool && !(message.embeds ?? []).some((embed) => (embed.fields ?? []).length > 0)) return true;
    this.ticketHeard(channelId, false);
    return true;
  }

  private ticketHeard(channelId: string, deleted: boolean): void {
    this.enqueue("a ticket's words", async () => {
      await store.ticketHeard(this.deps.em(), channelId, this.clock.now(), TICKET_QUIET_MS, deleted);
      this.reader.wake();
    });
  }

  private messagesDeleted(channelId: string, ids: readonly string[]): boolean {
    if (this.posts.has(channelId) && ids.includes(channelId)) {
      this.enqueue("a deleted suggestion", () => store.forgetSuggestionWords(this.deps.em(), channelId));
      return true;
    }
    if (!this.tickets.has(channelId)) return false;
    this.ticketHeard(channelId, true);
    return true;
  }

  /* ── The whole list ─────────────────────────────────────────────── */

  private async savePost(thread: DiscordChannel): Promise<void> {
    const { status, done, category } = readTags(thread.applied_tags ?? [], this.tags);
    await store.saveSuggestion(this.deps.em(), {
      threadId: thread.id,
      title: plainLine(thread.name ?? "", 100) || "No title",
      authorId: thread.owner_id ?? null,
      postedAt: idTime(thread.id),
      category: plainLine(category, 100),
      status,
      done,
      archived: thread.thread_metadata?.archived === true,
      quiet: wentQuiet(thread),
    });
  }

  /** Counts a post's reactions again, and reads it again if its words changed. */
  private async lookAgain(threadId: string): Promise<void> {
    try {
      const message = await this.rest.message(threadId, threadId);
      await store.saveReactions(this.deps.em(), threadId, reactionsOf(message));
      await refreshRecordOf(this.deps.em(), threadId);
    } catch (error) {
      if (error instanceof DiscordError && error.status === 404) return store.forgetSuggestionWords(this.deps.em(), threadId);
      throw error;
    }
  }

  /**
   * Brings the store in line with Discord: every suggestion (archived ones
   * too), every open ticket, and nothing that is gone.
   */
  private async sync(channels: readonly DiscordChannel[], threads: readonly DiscordChannel[]): Promise<void> {
    this.say({ listing: true });
    try {
      // Tickets first: a release waits for them, and the suggestions can take long.
      const ticketProblems = await this.syncTickets(channels, threads);
      if (this.stopped) return;
      this.say({ ticketsSeen: ticketProblems.length === 0 });
      const problems = [...(await this.syncSuggestions(channels, threads)), ...ticketProblems];
      if (this.stopped) return;
      await refreshAllRecords(this.deps.em());
      await store.markListed(this.deps.em(), this.clock.now());
      for (const problem of problems) logger.warn(`Discord bot: ${problem}`);
      this.say({ problems });
    } catch (error) {
      const refused = error instanceof DiscordError && error.status === 403;
      this.say({
        problems: [
          refused
            ? "Discord does not let the bot read everything it should. Check its permissions."
            : "Going through the whole list did not finish. It is done again at the next connection.",
        ],
      });
      throw error;
    } finally {
      this.say({ listing: false });
      this.reader.wake();
    }
  }

  private async syncSuggestions(channels: readonly DiscordChannel[], threads: readonly DiscordChannel[]): Promise<string[]> {
    const { suggestionsId } = this.config;
    if (!suggestionsId) return ["Suggestions are not read: DISCORD_BOT_SUGGESTIONS_CHANNEL_ID is empty."];
    const forum = channels.find((channel) => channel.id === suggestionsId);
    if (!forum || isHidden(forum)) return ["The bot cannot see the suggestions channel. Check the channel id and the bot's permissions."];
    if (!isForum(forum.type)) return ["The suggestions channel is not a forum channel, so suggestions are not read. The bot needs one post per suggestion."];
    this.tags = forum.available_tags ?? [];

    const listed = new Set<string>();
    const take = async (thread: DiscordChannel) => {
      if (!this.isPost(thread) || listed.has(thread.id)) return;
      listed.add(thread.id);
      this.posts.add(thread.id);
      await this.savePost(thread);
    };
    for (const thread of threads) await take(thread);
    let before: string | null = null;
    for (;;) {
      if (this.stopped) return [];
      const page: { threads: DiscordChannel[]; more: boolean } = await this.rest.archivedThreads(suggestionsId, before);
      for (const thread of page.threads) await take(thread);
      const next: string | null = page.threads.at(-1)?.thread_metadata?.archive_timestamp ?? null;
      if (!page.more || !next || next === before) break;
      before = next;
    }
    for (const id of await store.suggestionIds(this.deps.em())) {
      if (this.stopped) return [];
      if (listed.has(id)) continue;
      // Opened or archived while the list was read, perhaps: only Discord's own "no such thread" deletes it.
      if (await this.isGone(id)) await store.deleteSuggestion(this.deps.em(), id);
    }
    // Reactions and edits made while the bot was away. Archived posts take no reactions.
    for (const id of await store.openReadSuggestions(this.deps.em())) {
      if (this.stopped) return [];
      await store.requeueSuggestion(this.deps.em(), id);
    }
    const lacking = missingStatusTags(this.tags);
    return lacking.length ? [`The suggestions channel has no tag named ${lacking.map((name) => `"${name}"`).join(", ")}.`] : [];
  }

  private async syncTickets(channels: readonly DiscordChannel[], threads: readonly DiscordChannel[]): Promise<string[]> {
    const { ticketParentIds } = this.config;
    if (ticketParentIds.size === 0) return ["Tickets are not read: DISCORD_BOT_TICKET_PARENT_IDS is empty."];
    const known = new Set(await store.ticketIds(this.deps.em()));
    const now = this.clock.now();
    const seen = new Set<string>();
    for (const channel of [...channels, ...threads]) {
      if (!this.isTicket(channel)) continue;
      const closed = isClosedTicket(channel);
      this.tickets.add(channel.id);
      // Closed tickets from before the bot are left alone.
      if (closed && !known.has(channel.id)) continue;
      seen.add(channel.id);
      await store.saveTicket(this.deps.em(), channel.id, idTime(channel.id), closed, closed ? null : new Date(now));
    }
    for (const id of known) {
      if (this.stopped) return [];
      if (seen.has(id)) continue;
      if (await this.isGone(id)) await store.deleteTicket(this.deps.em(), id);
      else await store.closeTicket(this.deps.em(), id, now);
    }
    const unseen = [...ticketParentIds].filter((id) => !channels.some((channel) => channel.id === id && !isHidden(channel)));
    return unseen.length ? [`The bot cannot see ${unseen.length === 1 ? "one" : unseen.length} of the ticket categories. Check the ids and the bot's permissions.`] : [];
  }

  private async isGone(channelId: string): Promise<boolean> {
    try {
      await this.rest.channel(channelId);
      return false;
    } catch (error) {
      if (error instanceof DiscordError && error.status === 404) return true;
      if (error instanceof DiscordError && error.status === 403) return false;
      throw error;
    }
  }
}

/** Why the bot is off on this server, or null when its settings are complete. */
export const discordBotOff = (): string | null => discordBotSetup().off;

/** Starts the bot; answers its stop, or null when it is not set up (then nothing runs at all). */
export const startDiscordBot = (deps: BotDeps): (() => Promise<void>) | null => {
  const setup = deps.setup ?? discordBotSetup();
  if (!setup.config) {
    logger.info(`Discord bot: off (${setup.off})`);
    return null;
  }
  const { config } = setup;
  const clock = deps.clock ?? realClock;
  const rest = makeDiscordRest({ token: config.token, apiUrl: config.apiUrl, clock, ...(deps.fetch && { fetch: deps.fetch }) });
  const me = crypto.randomUUID();
  let session: Session | null = null;
  let timer: unknown = null;
  let stopped = false;
  let turn: Promise<void> = Promise.resolve();

  /** The owner's dashboard reads the release check again (`chat/deskGateway.ts`). */
  const tellDesk = (): Promise<unknown> => deps.em().execute(`SELECT pg_notify('bym_desk', 'tickets')`).catch(() => undefined);

  let said = "";
  const publish = (status: BotStatus): void => {
    const now = JSON.stringify([status.state, status.problems, status.ticketsSeen, status.halt, status.suggestionsPausedUntil]);
    const moved = now !== said;
    said = now;
    deps.redis
      .send("SET", [STATUS_KEY, JSON.stringify(status), "PX", String(STATUS_TTL_MS)])
      .then(() => (moved ? tellDesk() : undefined))
      .catch(() => undefined);
  };

  const stepDown = async (release: boolean): Promise<void> => {
    if (!session) return;
    session.stop();
    session = null;
    if (!release) return;
    const holder = await deps.redis.send("GET", [LEASE_KEY]).catch(() => null);
    if (holder !== me) return;
    await deps.redis.send("DEL", [LEASE_KEY, STATUS_KEY]).catch(() => null);
    said = "";
    await tellDesk();
  };

  /** The switch as last read; null when it must be read again. */
  let on: boolean | null = null;
  /** The owner did something on the dashboard: what waits may be due now. */
  let pressed = false;

  /** Brings this server to where the switch and the lease say it should be. */
  const tick = async (): Promise<void> => {
    if (timer !== null) clock.clearTimeout(timer);
    timer = null;
    if (stopped) return;
    try {
      on ??= (await store.readBot(deps.em())).on;
      if (!on) await stepDown(true);
      else if (session) {
        if ((await deps.redis.send("GET", [LEASE_KEY])) === me) {
          await deps.redis.send("PEXPIRE", [LEASE_KEY, String(LEASE_MS)]);
          publish(session.current());
          if (pressed) session.look();
        } else {
          logger.warn("Discord bot: lease lost; stopping here");
          await stepDown(false);
        }
      } else if ((await deps.redis.send("SET", [LEASE_KEY, me, "NX", "PX", String(LEASE_MS)])) && !stopped) {
        logger.info("Discord bot: running on this server");
        session = new Session(config, rest, clock, deps, publish);
        session.start();
      }
      pressed = false;
    } catch (error) {
      logger.warn(`Discord bot: ${error}`);
    }
    // While the switch is off there is nothing to do until it moves.
    if (!stopped && on !== false) timer = clock.setTimeout(check, session ? RENEW_MS : RETRY_LEAD_MS);
  };

  const check = (): void => {
    turn = turn.then(tick);
  };

  const stopControl = deps.onControl(() => {
    on = null;
    pressed = true;
    check();
  });
  check();

  return async () => {
    stopped = true;
    stopControl();
    if (timer !== null) clock.clearTimeout(timer);
    await turn;
    await stepDown(true);
  };
};
