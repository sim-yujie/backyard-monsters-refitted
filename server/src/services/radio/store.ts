import type { EntityManager } from "@mikro-orm/postgresql";

import { JOIN_SECONDS, LOOK_KINDS, NONCE_SECONDS, ONLINE_LOOK_SECONDS, STALE_SECONDS, type RadioKind } from "../../config/RadioTowerConfig.js";
import type { Found } from "./look.js";
import type { AlertRow } from "./words.js";

/** The Radio Tower's three tables (migration `20270208_CreateRadioTower`). Every time is Unix seconds. */

export interface TowerRow {
  readonly userid: number;
  readonly is_on: boolean;
  readonly kinds: readonly RadioKind[];
  readonly daily: number;
  readonly quiet_on: boolean;
  readonly quiet_from: number;
  readonly quiet_to: number;
  readonly tz: string;
  readonly discord_id: string | null;
  readonly channel_id: string | null;
  readonly tested: boolean;
  readonly test_failed: boolean;
  readonly paused: "blocked" | "left" | null;
  readonly day: string | null;
  readonly day_count: number;
  readonly attack_sent_at: number | null;
  readonly told_to: number;
  readonly look_at: number | null;
}

type Raw = Record<string, any>;
const num = (raw: unknown): number | null => (raw === null || raw === undefined ? null : Number(raw));

const towerOf = (raw: Raw): TowerRow =>
  ({ ...raw, attack_sent_at: num(raw.attack_sent_at), told_to: Number(raw.told_to), look_at: num(raw.look_at) }) as TowerRow;

/** A tower that may send: on, reached by its test message, not paused, and still that Discord account's. Reads `r` and `u`. */
const SENDS = `r.is_on AND r.tested AND r.paused IS NULL AND u.discord_verified AND u.discord_id = r.discord_id`;
const marks = (list: readonly unknown[]): string => list.map(() => "?").join(", ");

export const readTower = async (em: EntityManager, userid: number): Promise<TowerRow | null> => {
  const [raw] = await em.execute<Raw[]>(`SELECT * FROM bym.radio_tower WHERE userid = ?`, [userid]);
  return raw ? towerOf(raw) : null;
};

/* ── Looks ──────────────────────────────────────────────────────────── */

/** The player is back: their next look comes soon, so it runs while they are here and again once they left. */
export const lookSoon = (em: EntityManager, userid: number, now: number): Promise<unknown> =>
  em.execute(
    `UPDATE bym.radio_tower SET look_at = ? WHERE userid = ? AND is_on AND tested AND kinds && ?::text[] AND (look_at IS NULL OR look_at > ?)`,
    [now + ONLINE_LOOK_SECONDS, userid, `{${LOOK_KINDS.join(",")}}`, now + ONLINE_LOOK_SECONDS]
  );

export interface LookJob {
  readonly userid: number;
  readonly kinds: readonly RadioKind[];
  readonly told_to: number;
}

/** Takes up to `limit` due looks, for two minutes: a server that stops half way leaves them to the next. */
export const claimLooks = async (em: EntityManager, now: number, limit: number): Promise<LookJob[]> => {
  const rows = await em.execute<Raw[]>(
    `UPDATE bym.radio_tower SET look_at = ? WHERE userid IN (
       SELECT userid FROM bym.radio_tower WHERE look_at <= ? ORDER BY look_at LIMIT ? FOR UPDATE SKIP LOCKED)
     RETURNING userid, kinds, told_to, is_on AND tested AND paused IS NULL AS wants`,
    [now + 120, now, limit]
  );
  const idle = rows.filter((row) => !row.wants).map((row) => Number(row.userid));
  if (idle.length > 0) await em.execute(`UPDATE bym.radio_tower SET look_at = NULL WHERE userid IN (${marks(idle)}) AND NOT (is_on AND tested AND paused IS NULL)`, idle);
  return rows.filter((row) => row.wants).map((row) => ({ userid: Number(row.userid), kinds: row.kinds, told_to: Number(row.told_to) }));
};

/** Players still in the game have seen everything up to now. One statement for all of them. */
export const seenByOnline = (em: EntityManager, userids: readonly number[], now: number): Promise<unknown> =>
  em.execute(`UPDATE bym.radio_tower SET told_to = GREATEST(told_to, ?), look_at = ? WHERE userid IN (${marks(userids)})`, [now, now + ONLINE_LOOK_SECONDS, ...userids]);

/**
 * Notes what a look found and moves `told_to`, in one statement, and only if
 * no other look did since: a finished job is told once.
 */
export const finishLook = async (em: EntityManager, job: LookJob, found: readonly Found[], now: number, next: number | null): Promise<boolean> => {
  const rows = await em.execute<Raw[]>(
    `WITH moved AS (UPDATE bym.radio_tower SET told_to = ?, look_at = ? WHERE userid = ? AND told_to = ? RETURNING userid),
          noted AS (INSERT INTO bym.radio_alert (userid, kind, at, due_at, detail)
                    SELECT moved.userid, f.kind, f.at, ?, f.detail FROM moved, jsonb_to_recordset(?::jsonb) AS f (kind text, at bigint, detail jsonb))
     SELECT userid FROM moved`,
    [now, next, job.userid, job.told_to, now + JOIN_SECONDS, JSON.stringify(found)]
  );
  return rows.length > 0;
};

/* ── Waiting alerts ─────────────────────────────────────────────────── */

/** Players with something due, those with an attack first. */
export const duePlayers = async (em: EntityManager, now: number, limit: number): Promise<number[]> => {
  const rows = await em.execute<Raw[]>(
    `SELECT userid FROM bym.radio_alert WHERE due_at <= ? GROUP BY userid ORDER BY bool_or(kind = 'attacks') DESC, min(due_at) LIMIT ?`,
    [now, limit]
  );
  return rows.map((row) => Number(row.userid));
};

/** The player's tower, locked, with all that waits; `sends` false: it may not send now. Null: another server has it. */
export const takeWaiting = async (tx: EntityManager, userid: number): Promise<{ tower: TowerRow | null; sends: boolean; busy: boolean; alerts: AlertRow[] } | null> => {
  const [raw] = await tx.execute<Raw[]>(
    `SELECT r.*, (${SENDS}) IS TRUE AS sends, EXISTS (SELECT 1 FROM bym.radio_message m WHERE m.userid = r.userid) AS busy
       FROM bym.radio_tower r JOIN bym."user" u ON u.userid = r.userid WHERE r.userid = ? FOR UPDATE OF r SKIP LOCKED`,
    [userid]
  );
  if (!raw) {
    const known = await tx.execute(`SELECT 1 FROM bym.radio_tower WHERE userid = ?`, [userid]);
    return known.length > 0 ? null : { tower: null, sends: false, busy: false, alerts: [] };
  }
  const alerts = await tx.execute<Raw[]>(`SELECT id, kind, at, due_at, detail FROM bym.radio_alert WHERE userid = ? ORDER BY at, id`, [userid]);
  return {
    tower: towerOf(raw),
    sends: raw.sends === true,
    busy: raw.busy === true,
    alerts: alerts.map((row) => ({ id: Number(row.id), kind: row.kind, at: Number(row.at), due_at: Number(row.due_at), detail: row.detail })),
  };
};

export const dropAlerts = (tx: EntityManager, ids: readonly number[]): Promise<unknown> =>
  ids.length === 0 ? Promise.resolve() : tx.execute(`DELETE FROM bym.radio_alert WHERE id IN (${marks(ids)})`, [...ids]);

export const dropAllAlerts = (em: EntityManager, userid: number): Promise<unknown> => em.execute(`DELETE FROM bym.radio_alert WHERE userid = ?`, [userid]);

/** Asks about the player's alerts again at `until`. */
export const postpone = (tx: EntityManager, userid: number, until: number): Promise<unknown> =>
  tx.execute(`UPDATE bym.radio_alert SET due_at = ? WHERE userid = ? AND due_at < ?`, [until, userid, until]);

/** The alerts become one message, counted against the day. */
export const queueMessage = async (
  tx: EntityManager,
  tower: TowerRow,
  alerts: readonly AlertRow[],
  message: { content: string; attack: boolean; day: string; dayCount: number },
  now: number
): Promise<void> => {
  await tx.execute(`INSERT INTO bym.radio_message (userid, urgent, content, expires_at, next_try_at) VALUES (?, ?, ?, ?, ?)`, [
    tower.userid,
    message.attack,
    message.content,
    now + STALE_SECONDS,
    now,
  ]);
  await tx.execute(`UPDATE bym.radio_tower SET day = ?, day_count = ?, attack_sent_at = ? WHERE userid = ?`, [
    message.day,
    message.dayCount,
    message.attack ? now : tower.attack_sent_at,
    tower.userid,
  ]);
  await dropAlerts(tx, alerts.map((alert) => alert.id));
};

/* ── Messages on their way ──────────────────────────────────────────── */

export interface MessageRow {
  readonly id: number;
  readonly userid: number;
  readonly test: boolean;
  readonly content: string;
  readonly expires_at: number;
  readonly tries: number;
  /** The first try that may have arrived. */
  readonly unsure_at: number | null;
  /** The Discord account connected now, or null. */
  readonly account: string | null;
  /** The chat kept for that account, or null. */
  readonly channel: string | null;
  /** The player still wants it: the switch is on (and for a test, always). */
  readonly wanted: boolean;
}

/** Takes up to `limit` messages to try now, for a minute: a server that stops half way leaves them to the next. */
export const claimMessages = async (em: EntityManager, now: number, limit: number): Promise<MessageRow[]> => {
  const rows = await em.execute<Raw[]>(
    `WITH taken AS (
       UPDATE bym.radio_message SET next_try_at = ? WHERE id IN (
         SELECT id FROM bym.radio_message WHERE next_try_at <= ? ORDER BY test DESC, urgent DESC, next_try_at LIMIT ? FOR UPDATE SKIP LOCKED)
       RETURNING *)
     SELECT m.*, CASE WHEN u.discord_verified THEN u.discord_id END AS account,
            CASE WHEN r.discord_id = u.discord_id THEN r.channel_id END AS channel, (r.is_on AND (m.test OR r.paused IS NULL)) IS TRUE AS wanted
       FROM taken m LEFT JOIN bym."user" u ON u.userid = m.userid LEFT JOIN bym.radio_tower r ON r.userid = m.userid
      ORDER BY m.test DESC, m.urgent DESC, m.id`,
    [now + 60, now, limit]
  );
  return rows.map((row) => ({
    id: Number(row.id),
    userid: Number(row.userid),
    test: row.test,
    content: row.content,
    expires_at: Number(row.expires_at),
    tries: Number(row.tries),
    unsure_at: num(row.unsure_at),
    account: row.account ?? null,
    channel: row.channel ?? null,
    wanted: row.wanted === true,
  }));
};

/** Just before the call: from here on it may have arrived. */
export const markTrying = (em: EntityManager, id: number, now: number): Promise<unknown> =>
  em.execute(`UPDATE bym.radio_message SET tries = tries + 1, unsure_at = COALESCE(unsure_at, ?) WHERE id = ?`, [now, id]);

/** Asks again at `at`; `sure` when it surely did not arrive. */
export const retryAt = (em: EntityManager, id: number, at: number, sure: boolean): Promise<unknown> =>
  em.execute(`UPDATE bym.radio_message SET next_try_at = ?${sure ? ", unsure_at = NULL" : ""} WHERE id = ?`, [at, id]);

/** Whether a repeat could arrive a second time. */
export const pastNonce = (row: Pick<MessageRow, "unsure_at">, now: number): boolean => row.unsure_at !== null && now - row.unsure_at >= NONCE_SECONDS;

export const deleteMessage = (em: EntityManager, id: number): Promise<unknown> => em.execute(`DELETE FROM bym.radio_message WHERE id = ?`, [id]);

export const keepChannel = (em: EntityManager, userid: number, account: string, channel: string | null): Promise<unknown> =>
  em.execute(
    `UPDATE bym.radio_tower SET tested = tested AND discord_id IS NOT DISTINCT FROM ?, discord_id = ?, channel_id = ? WHERE userid = ?`,
    [account, account, channel, userid]
  );

/** The test message arrived: alerts may start, from now. */
export const testArrived = (em: EntityManager, userid: number, account: string, now: number): Promise<unknown> =>
  em.execute(
    `UPDATE bym.radio_tower SET tested = true, test_failed = false, paused = NULL, told_to = ?, look_at = CASE WHEN kinds && ?::text[] THEN ?::bigint END
      WHERE userid = ? AND discord_id = ?`,
    [now, `{${LOOK_KINDS.join(",")}}`, now, userid, account]
  );
export const testLost = (em: EntityManager, userid: number): Promise<unknown> => em.execute(`UPDATE bym.radio_tower SET test_failed = true WHERE userid = ?`, [userid]);

/** Discord cannot reach the player: nothing more is noted or sent until a test arrives. */
export const pause = async (em: EntityManager, userid: number, why: "blocked" | "left"): Promise<void> => {
  await em.execute(`UPDATE bym.radio_tower SET paused = ?, look_at = NULL WHERE userid = ?`, [why, userid]);
  await dropAllAlerts(em, userid);
};

/** The nearest second something is due, or null. Three index reads. */
export const nextDue = async (em: EntityManager): Promise<number | null> => {
  const [row] = await em.execute<Raw[]>(
    `SELECT LEAST((SELECT min(look_at) FROM bym.radio_tower WHERE look_at IS NOT NULL), (SELECT min(due_at) FROM bym.radio_alert), (SELECT min(next_try_at) FROM bym.radio_message)) AS next`
  );
  return num(row?.next);
};
