import type { EntityManager } from "@mikro-orm/postgresql";

import { isAdminUser } from "../../config/AdminConfig.js";
import { claudeApiKey } from "../../config/ServiceAccountConfig.js";
import { discordBotSetup } from "../../config/DiscordBotConfig.js";
import { REASON_WORDS, type CriticalReason, type CriticalState } from "../discordBot/critical.js";
import { readBot } from "../discordBot/store.js";
import { readAccount } from "../serviceAccount/account.js";
import { nearestLimit, readSpent, USED_UP_WORDS, usedUp } from "../serviceAccount/budget.js";
import type { RepairKind } from "../repairs/record.js";
import type { StuckFix } from "../repairs/stuck.js";
import { factHash, type CaseAnswer, type LockReason } from "./answer.js";
import { keyOf, type CaseRef } from "./caseKey.js";
import { gatherFacts, type CaseFact, type CaseFacts } from "./facts.js";
import { doneSince, optionFor, repairOptions, type RepairOption } from "./options.js";
import { alikeTo, groupOf, MANY_BACK_MS, MANY_PLAYERS, playersIn, readPool, signsOfSubject, type GroupMember } from "./repeats.js";
import { readCase, type CaseRow } from "./store.js";
import { pageOf, readSubject, type CaseSubject } from "./subject.js";

/** One case as the dashboard shows it: the facts of this moment, and what Claude made of the earlier ones. */

export interface SuggestedRepairView {
  readonly kind: RepairKind;
  readonly baseid: string | null;
  readonly problem: string | null;
  readonly fix: StuckFix | null;
  readonly words: string;
  readonly plain: string;
  readonly why: string;
  /** `gone`: the server's own check says it does not apply now. */
  readonly state: "open" | "done" | "gone";
}

export interface SuggestionView {
  readonly state: CaseRow["state"];
  /** Why there is no suggestion, or no newer one; plain words, null when there is nothing to say. */
  readonly why: string | null;
  readonly askedAt: string | null;
  readonly canAsk: boolean;
  /** `n`: the fact's number on the page, null when it is gone since. */
  readonly cause: { readonly text: string; readonly sure: "likely" | "possible"; readonly facts: readonly { readonly n: number | null; readonly changed: boolean }[] } | null;
  readonly check: string;
  readonly repair: SuggestedRepairView | null;
  readonly draft: { readonly text: string; readonly english: string; readonly language: string; readonly lock: string | null } | null;
  /** The player's words in English, when they wrote in another language. */
  readonly translation: { readonly text: string; readonly language: string } | null;
}

export interface CaseView {
  readonly key: string;
  readonly facts: readonly Omit<CaseFact, "plain">[];
  /** Fact id to its nameless text; not sent to the page. */
  readonly plain: ReadonlyMap<string, string>;
  readonly suggestion: SuggestionView;
  readonly group: readonly GroupMember[];
  /** Different players in the group, this one included. */
  readonly players: number;
  /** Enough of them lately to say so: a reason to mark the case as critical, which only the owner or the lead does. */
  readonly many: boolean;
  /** Cases that look alike but were not put together. */
  readonly maybe: readonly { readonly key: string; readonly page: string; readonly line: string }[];
  readonly hand: CaseRow["hand"];
  /** The lead's words on a report; a ticket's are on the ticket. */
  readonly finding: string;
  readonly critical: { readonly state: CriticalState; readonly reason: string | null; readonly note: string } | null;
}

export const LOCK_WORDS: Readonly<Record<LockReason, string>> = {
  repair: "This draft says something is repaired or given. Do the repair first, or change the text.",
  promise: "This draft promises something. Change the text before you send it.",
  link: "This draft holds a link or an address. Change the text before you send it.",
};

const loose = (text: string): string => text.replace(/\s+/g, " ").trim();

/** What still keeps a draft from going out as it is, or null. Doing the repair opens the first lock, and only that one. */
const lockNow = (answer: CaseAnswer, askedAt: string, repairs: CaseFacts["repairs"]): LockReason | null => {
  const done = answer.repair ? doneSince(answer.repair, repairs, askedAt) : repairs.some((repair) => Date.parse(repair.at) >= Date.parse(askedAt));
  return answer.draft?.locks.find((lock) => lock !== "repair" || !done) ?? null;
};

/** Whether `text` is Claude's draft unchanged while it is locked: the words why, or null. `others`: it goes to more players than the one a repair was done for. */
export const draftLock = async (em: EntityManager, ref: CaseRef, text: string, repairs: CaseFacts["repairs"], others = false): Promise<string | null> => {
  const { answer, askedAt } = await readCase(em, keyOf(ref));
  if (!answer?.draft || !askedAt || ![answer.draft.text, answer.draft.english].some((draft) => loose(draft) === loose(text))) return null;
  if (others && answer.draft.locks.includes("repair")) return "This draft says something was repaired or given to one player. Change the text before you send it to others.";
  const lock = lockNow(answer, askedAt, repairs);
  return lock && LOCK_WORDS[lock];
};

/** Why Claude cannot be asked at all right now, or null. */
export const claudeAway = async (em: EntityManager, ref: CaseRef, now: number): Promise<string | null> => {
  if (!claudeApiKey()) return "Claude is not set up on this server.";
  if (ref.kind === "report" && (await readAccount(em)).mode === "off") return "Suggestions are switched off.";
  if (ref.kind === "ticket") {
    if (discordBotSetup().off !== null) return "The Discord bot is not set up on this server.";
    if (!(await readBot(em)).on) return "The Discord bot is switched off.";
  }
  const up = usedUp(await readSpent(em, now));
  return up === "limit" || (up === "share" && ref.kind === "report") ? USED_UP_WORDS[up] : null;
};

const WHY_WORDS: Readonly<Record<Exclude<CaseRow["why"], "limit">, string | null>> = {
  "": null,
  setup: "Claude refused the key or the account. Check the credit in the Claude Console.",
  busy: "Claude could not be reached. It is tried again by itself.",
  unreadable: "Claude gave no answer that can be used.",
  many: "This player sent many reports today, so Claude is only asked when you press.",
};

/** Why this case was not asked about. A refused question can cost more than the last cents, before {@link usedUp} says so. */
const whyWords = async (em: EntityManager, ref: CaseRef, why: CaseRow["why"], now: number): Promise<string | null> =>
  why === "limit" ? USED_UP_WORDS[ref.kind === "ticket" ? "limit" : nearestLimit(await readSpent(em, now))] : WHY_WORDS[why];

const suggestionOf = (row: CaseRow, facts: readonly CaseFact[], options: readonly RepairOption[], repairs: CaseFacts["repairs"], away: string | null, why: string | null): SuggestionView => {
  const { answer, askedAt } = row;
  const seen = answer !== null && askedAt !== null;
  const option = answer?.repair ? optionFor(answer.repair, options) : null;
  const done = answer?.repair && askedAt ? doneSince(answer.repair, repairs, askedAt) : false;
  const lock = seen ? lockNow(answer, askedAt, repairs) : null;
  return {
    state: row.state,
    why: row.state === "done" ? null : (away ?? why ?? (row.state === "none" ? "Claude has not been asked about this one." : null)),
    askedAt,
    canAsk: away === null,
    cause: answer?.cause
      ? {
          text: answer.cause.text,
          sure: answer.cause.sure,
          facts: answer.cause.facts.map(({ id, hash }) => {
            const index = facts.findIndex((fact) => fact.id === id);
            return { n: index < 0 ? null : index + 1, changed: index < 0 || factHash(facts[index]!) !== hash };
          }),
        }
      : null,
    check: answer?.check ?? "",
    repair: answer?.repair
      ? {
          kind: answer.repair.kind,
          baseid: answer.repair.baseid ?? null,
          problem: answer.repair.problem ?? null,
          fix: answer.repair.fix ?? null,
          words: option?.words ?? "A repair that was suggested before",
          plain: option?.plain ?? answer.repair.kind,
          why: answer.repair.why,
          state: done ? "done" : option ? "open" : "gone",
        }
      : null,
    draft: answer?.draft ? { text: answer.draft.text, english: answer.draft.english, language: answer.draft.language, lock: lock && LOCK_WORDS[lock] } : null,
    translation: answer?.translation ?? null,
  };
};

const readMark = async (em: EntityManager, key: string): Promise<CaseView["critical"]> => {
  const [mark] = await em.execute<{ state: CriticalState; reason: CriticalReason | null; note: string }[]>(`SELECT state, reason, note FROM bym.discord_ticket_critical WHERE channel_id = ?`, [key]);
  return mark ? { state: mark.state, reason: mark.reason && REASON_WORDS[mark.reason], note: mark.note } : null;
};

export interface ReadCase {
  readonly subject: CaseSubject;
  readonly view: CaseView;
}

/** Everything about one case; null when its report or ticket is gone. */
export const caseView = async (em: EntityManager, ref: CaseRef, now: number): Promise<ReadCase | null> => {
  const subject = await readSubject(em, ref);
  if (!subject) return null;
  const found = await gatherFacts(em, subject, now);
  const options = await repairOptions(em, subject, found, isAdminUser);
  const row = await readCase(em, subject.key);
  const group = await groupOf(em, subject.key);
  const together = new Set(group.map((member) => member.key));
  const own = { key: subject.key, userid: subject.player?.userid ?? null, at: subject.at };
  return {
    subject,
    view: {
      key: subject.key,
      facts: found.facts.map(({ plain: _plain, ...fact }) => fact),
      plain: new Map(found.facts.map((fact) => [fact.id, fact.plain])),
      suggestion: suggestionOf(row, found.facts, options, found.repairs, await claudeAway(em, ref, now), await whyWords(em, ref, row.why, now)),
      group,
      players: playersIn(own, group),
      many: group.length > 0 && playersIn(own, group, now - MANY_BACK_MS) >= MANY_PLAYERS,
      maybe: alikeTo(signsOfSubject(subject), await readPool(em, subject.key, now))
        .filter(({ signs }) => !together.has(signs.key))
        .slice(0, 5)
        .map(({ signs }) => ({ key: signs.key, page: signs.page, line: signs.line.slice(0, 140) })),
      hand: row.hand,
      finding: row.finding,
      critical: await readMark(em, ref.kind === "report" ? subject.key : ref.id),
    },
  };
};

export interface CaseMark {
  /** Its address on the dashboard. */
  readonly key: string;
  readonly hand: "with" | "back" | null;
  /** Players in its group; 1 for a case by itself. */
  readonly players: number;
  /** Of a handed case, so the list of them does not hang on what else is loaded. */
  readonly handed: { readonly title: string; readonly who: string | null; readonly at: string } | null;
}

/** What the lists show of the cases: which are with the lead and how many players share one. */
export const caseMarks = async (em: EntityManager): Promise<CaseMark[]> => {
  const rows = await em.execute<{ case_key: string; bug: string | null; hand_state: "with" | "back" | null; players: string | null; title: string; who: string | null; at: Date | string | null }[]>(
    `SELECT c.case_key, t.bug_report_id AS bug, c.hand_state, g.players, coalesce(c.back_at, c.handed_at) AS at, u.username AS who, left(coalesce(t.title, r.message), 200) AS title FROM bym.desk_case c
       LEFT JOIN (SELECT o.group_id, count(DISTINCT coalesce('u' || coalesce(r.userid, t.player_userid), o.case_key)) AS players
                    FROM bym.desk_case o LEFT JOIN bym.bug_report r ON r.id = o.bug_report_id LEFT JOIN bym.discord_ticket t ON t.channel_id = o.ticket_id
                   WHERE o.group_id IS NOT NULL GROUP BY o.group_id) g ON g.group_id = c.group_id
       LEFT JOIN bym.bug_report r ON r.id = c.bug_report_id LEFT JOIN bym.discord_ticket t ON t.channel_id = c.ticket_id
       LEFT JOIN bym."user" u ON u.userid = coalesce(r.userid, t.player_userid)
      WHERE (c.hand_state IS NOT NULL OR c.group_id IS NOT NULL) AND (r.status IN ('new', 'working') OR (t.channel_id IS NOT NULL AND t.closed_at IS NULL) OR c.hand_state IS NOT NULL)
      LIMIT 2000`
  );
  return rows.map((row) => ({ key: pageOf(row.case_key, row.bug), hand: row.hand_state, players: Math.max(1, Number(row.players ?? 1)), handed: row.hand_state && { title: row.title, who: row.who, at: new Date(row.at!).toISOString() } }));
};
