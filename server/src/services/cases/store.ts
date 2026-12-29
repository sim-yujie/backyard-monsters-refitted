import type { EntityManager } from "@mikro-orm/postgresql";

import { AUTO_ASKS_PER_PLAYER, CASE_CLAIM_MS, CASE_SETTLE_MS, OWNER_ASKS_PER_CASE } from "../../config/CaseConfig.js";
import { MAX_REPORT_AGE_MS } from "../../config/ServiceAccountConfig.js";
import { DESK_NOTICE } from "./notice.js";
import type { CaseAnswer } from "./answer.js";
import { keyOf, type CaseRef } from "./caseKey.js";
import { ensureCase } from "./repeats.js";

/** `bym.desk_case`: what is kept of a case, and which cases wait for Claude. */

export const HAND_RESULTS = ["fix_ready", "not_a_fault", "need_info", "other"] as const;
export type HandResult = (typeof HAND_RESULTS)[number];

export type AskState = "none" | "waiting" | "done" | "failed";
export type AskWhy = "" | "limit" | "setup" | "busy" | "unreadable" | "many";

export interface CaseRow {
  readonly state: AskState;
  readonly why: AskWhy;
  readonly dueAt: string | null;
  readonly askedAt: string | null;
  readonly ownerAsks: number;
  readonly answer: CaseAnswer | null;
  readonly apart: boolean;
  readonly groupId: number | null;
  readonly hand: {
    readonly state: "with" | "back";
    readonly at: string;
    readonly note: string;
    readonly result: HandResult | null;
    readonly words: string;
    readonly backAt: string | null;
  } | null;
  readonly finding: string;
}

const iso = (raw: Date | string | null): string | null => (raw === null ? null : new Date(raw).toISOString());
export const json = <T>(raw: unknown): T | null => (raw === null || raw === undefined ? null : ((typeof raw === "string" ? JSON.parse(raw) : raw) as T));

const EMPTY: CaseRow = { state: "none", why: "", dueAt: null, askedAt: null, ownerAsks: 0, answer: null, apart: false, groupId: null, hand: null, finding: "" };

export const readCase = async (em: EntityManager, key: string): Promise<CaseRow> => {
  const [row] = await em.execute<Record<string, any>[]>(
    `SELECT ask_state, why, due_at, asked_at, owner_asks, answer, apart, group_id, hand_state, handed_at, hand_note, hand_result, hand_words, back_at, finding
       FROM bym.desk_case WHERE case_key = ?`,
    [key]
  );
  if (!row) return EMPTY;
  return {
    state: row.ask_state,
    why: row.why,
    dueAt: iso(row.due_at),
    askedAt: iso(row.asked_at),
    ownerAsks: Number(row.owner_asks),
    answer: json<CaseAnswer>(row.answer),
    apart: row.apart,
    groupId: row.group_id === null ? null : Number(row.group_id),
    hand:
      row.hand_state === null
        ? null
        : { state: row.hand_state, at: iso(row.handed_at)!, note: row.hand_note, result: row.hand_result || null, words: row.hand_words, backAt: iso(row.back_at) },
    finding: row.finding,
  };
};

/* ── What waits for Claude ──────────────────────────────────────────── */

/** SQL: report `r` is the owner's to answer and still open. */
const OPEN = `r.source = 'game' AND r.status IN ('new', 'working')`;

/**
 * Notes what Claude should be asked, and nothing else: a new report; and one
 * asked about before when the player wrote since, or the owner did another
 * repair than the one suggested. Reports from before the switch was first
 * on, and old ones, wait for the owner's press.
 */
export const noteDue = async (em: EntityManager, firstOnAt: string, now: number): Promise<void> => {
  const recent = new Date(now - MAX_REPORT_AGE_MS);
  const settle = `interval '${CASE_SETTLE_MS} milliseconds'`;
  await em.execute(
    `INSERT INTO bym.desk_case (case_key, bug_report_id, ask_state, due_at)
     SELECT 'report-' || r.id, r.id, 'waiting', r.created_at + ${settle} FROM bym.bug_report r
       LEFT JOIN bym.desk_case c ON c.bug_report_id = r.id
      WHERE ${OPEN} AND r.created_at >= ? AND r.created_at > ? AND r.mail_thread_id IS NULL AND (c.case_key IS NULL OR c.ask_state = 'none')
     ON CONFLICT (case_key) DO UPDATE SET ask_state = 'waiting', due_at = EXCLUDED.due_at WHERE desk_case.ask_state = 'none'`,
    [new Date(firstOnAt), recent]
  );
  await em.execute(
    `UPDATE bym.desk_case c SET ask_state = 'waiting', why = '', attempts = 0, due_at = ?::timestamptz + ${settle}
       FROM bym.bug_report r
      WHERE r.id = c.bug_report_id AND ${OPEN} AND c.ask_state IN ('done', 'failed') AND c.asked_at IS NOT NULL
        AND (EXISTS (SELECT 1 FROM bym.message m WHERE m.threadid = r.mail_thread_id AND m.userid = r.userid AND m.created_at > c.asked_at AND m.created_at > ?)
          OR EXISTS (SELECT 1 FROM bym.player_repair p WHERE p.bug_report_id = r.id AND p.repaired_at > c.asked_at AND p.repaired_at > ?
                      AND p.kind IS DISTINCT FROM c.answer #>> '{repair,kind}'))`,
    [new Date(now), recent, recent]
  );
};

export interface DueCase {
  readonly key: string;
  readonly reportId: number;
  readonly attempts: number;
  /** The owner pressed for it, so the limit per player does not count. */
  readonly byOwner: boolean;
}

/** Takes the next report that is due, for this server alone. */
export const claimDue = async (em: EntityManager, now: number): Promise<DueCase | null> => {
  const [row] = await em.execute<{ case_key: string; bug_report_id: string; attempts: number; by_owner: boolean }[]>(
    `UPDATE bym.desk_case SET claimed_until = ? WHERE case_key = (
       SELECT case_key FROM bym.desk_case WHERE ask_state = 'waiting' AND bug_report_id IS NOT NULL AND due_at <= ? AND (claimed_until IS NULL OR claimed_until <= ?)
        ORDER BY by_owner DESC, due_at LIMIT 1 FOR UPDATE SKIP LOCKED)
     RETURNING case_key, bug_report_id, attempts, by_owner`,
    [new Date(now + CASE_CLAIM_MS), new Date(now), new Date(now)]
  );
  return row ? { key: row.case_key, reportId: Number(row.bug_report_id), attempts: Number(row.attempts), byOwner: row.by_owner } : null;
};

/** When the next report is due, or its claim runs out; null while none waits. */
export const nextDue = async (em: EntityManager): Promise<number | null> => {
  const [row] = await em.execute<{ at: Date | string | null }[]>(
    `SELECT min(greatest(due_at, claimed_until)) AS at FROM bym.desk_case WHERE ask_state = 'waiting' AND bug_report_id IS NOT NULL`
  );
  return row?.at ? new Date(row.at).getTime() : null;
};

/** Not asked now: tried again at `at`. `counts`: an answer that could not be used. */
export const askLater = async (em: EntityManager, key: string, why: AskWhy, at: number, counts = false): Promise<void> => {
  await em.execute(`UPDATE bym.desk_case SET why = ?, due_at = ?, claimed_until = NULL, attempts = attempts + ? WHERE case_key = ? AND ask_state = 'waiting'`, [
    why,
    new Date(at),
    counts ? 1 : 0,
    key,
  ]);
};

/** Not asked any more until something changes or the owner presses. */
export const askNoMore = async (em: EntityManager, key: string, why: AskWhy): Promise<void> => {
  await em.execute(`UPDATE bym.desk_case SET ask_state = ?, why = ?, due_at = NULL, claimed_until = NULL, by_owner = false WHERE case_key = ?`, [why === "" ? "none" : "failed", why, key]);
};

/**
 * Keeps a checked answer. `readAt`: when its facts were read, so what comes in
 * while Claude thinks is asked about again.
 */
export const saveAnswer = async (em: EntityManager, ref: CaseRef, answer: CaseAnswer, readAt: number): Promise<boolean> => {
  if (!(await ensureCase(em, ref))) return false;
  await em.execute(
    `UPDATE bym.desk_case SET ask_state = 'done', why = '', answer = ?::jsonb, asked_at = ?, due_at = NULL, claimed_until = NULL, attempts = 0, by_owner = false WHERE case_key = ?`,
    [JSON.stringify(answer), new Date(readAt), keyOf(ref)]
  );
  return true;
};

/** Questions asked in the last day about this player's reports. */
export const playersAsks = async (em: EntityManager, userid: number, now: number): Promise<number> => {
  const [row] = await em.execute<{ n: string }[]>(
    `SELECT count(*) AS n FROM bym.service_usage u JOIN bym.bug_report r ON r.id = u.bug_report_id WHERE r.userid = ? AND r.created_at > ? AND u.at > ?`,
    [userid, new Date(now - 30 * 86_400_000), new Date(now - 86_400_000)]
  );
  return Number(row?.n ?? 0);
};
export const overPlayersShare = async (em: EntityManager, userid: number | null, now: number): Promise<boolean> =>
  userid !== null && (await playersAsks(em, userid, now)) >= AUTO_ASKS_PER_PLAYER;

export type AskRefusal = "notFound" | "waiting" | "tooMany";

/** The owner's "Ask Claude" or "New draft". A ticket is read again by the Discord bot, which the caller wakes. */
export const ownerAsks = (em: EntityManager, ref: CaseRef, now: number): Promise<AskRefusal | null> =>
  em.transactional(async (tx) => {
    if (!(await ensureCase(tx, ref))) return "notFound";
    const key = keyOf(ref);
    const [row] = await tx.execute<{ owner_asks: number; ask_state: AskState; by_owner: boolean }[]>(
      `SELECT owner_asks, ask_state, by_owner FROM bym.desk_case WHERE case_key = ? FOR UPDATE`,
      [key]
    );
    if (row!.ask_state === "waiting" && row!.by_owner) return "waiting";
    if (Number(row!.owner_asks) >= OWNER_ASKS_PER_CASE) return "tooMany";
    await tx.execute(
      `UPDATE bym.desk_case SET ask_state = 'waiting', why = '', due_at = ?, attempts = 0, owner_asks = owner_asks + 1, by_owner = true WHERE case_key = ?`,
      [new Date(now), key]
    );
    if (ref.kind === "ticket") {
      await tx.execute(`UPDATE bym.discord_ticket SET due_at = ?, first_due_at = coalesce(first_due_at, ?), attempts = 0 WHERE channel_id = ?`, [new Date(now), new Date(now), ref.id]);
    }
    // A case that already waited changes nothing the triggers look at.
    await tx.execute(DESK_NOTICE, [ref.kind === "report" ? "reports" : "tickets"]);
    return null;
  });

/** Whether the owner asked for a new draft on this ticket, though nobody wrote since; and the draft they had. */
export const ticketAsk = async (em: EntityManager, channelId: string): Promise<{ again: boolean; earlier: string }> => {
  const [row] = await em.execute<{ by_owner: boolean; answer: unknown }[]>(`SELECT by_owner, answer FROM bym.desk_case WHERE ticket_id = ? AND ask_state = 'waiting'`, [channelId]);
  return { again: row?.by_owner === true, earlier: row?.by_owner ? (json<CaseAnswer>(row.answer)?.draft?.text ?? "") : "" };
};
