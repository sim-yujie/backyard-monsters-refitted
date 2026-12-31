import type { EntityManager } from "@mikro-orm/postgresql";

import {
  CATCH_UP_SECONDS,
  JOIN_SECONDS,
  LEASE_SECONDS,
  LOOK_KINDS,
  NONCE_SECONDS,
  NOTED_SECONDS,
  ONLINE_LOOK_SECONDS,
  PROTECTION_AHEAD_SECONDS,
  WAITING_MOST,
  type RadioKind,
} from "../../config/RadioTowerConfig.js";
import { BaseType } from "../../enums/Base.js";
import { SETTING_KEY } from "../discordLink/store.js";
import { finishedJob, type Found } from "./look.js";
import { countOne, newsExpiry, type Budget, type QuietHours } from "./quiet.js";
import type { AlertRow, AttackDetail } from "./words.js";

/**
 * The Radio Tower's three tables (migration `20270208_CreateRadioTower`). Every
 * time is Unix seconds. Whoever changes what waits for a player, or a message
 * on its way to them, holds their `radio_tower` row.
 */

/** What comes first when much is due (`radio_tower.rank`). `chat`: a test message, or a player whose chat must be opened first; those go one by one. */
export const RANK = { attack: 0, chat: 1, other: 2 } as const;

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
  readonly test_times: readonly number[];
  readonly paused: "blocked" | "left" | null;
  readonly day_ends_at: number;
  readonly day_count: number;
  readonly attack_sent_at: number | null;
  readonly told_to: number;
  readonly seen_at: number;
  readonly look_at: number | null;
  readonly due_at: number | null;
  readonly rank: number;
  readonly try_id: number | null;
  readonly tries: number;
  readonly unsure_at: number | null;
  readonly test_until: number | null;
}

type Raw = Record<string, any>;
const num = (raw: unknown): number | null => (raw === null || raw === undefined ? null : Number(raw));

const towerOf = (raw: Raw): TowerRow =>
  ({
    ...raw,
    test_times: (raw.test_times ?? []).map(Number),
    day_ends_at: Number(raw.day_ends_at),
    attack_sent_at: num(raw.attack_sent_at),
    told_to: Number(raw.told_to),
    seen_at: Number(raw.seen_at),
    look_at: num(raw.look_at),
    due_at: num(raw.due_at),
    try_id: num(raw.try_id),
    unsure_at: num(raw.unsure_at),
    test_until: num(raw.test_until),
  }) as TowerRow;
export const quietOf = (tower: TowerRow): QuietHours => ({ on: tower.quiet_on, from: tower.quiet_from, to: tower.quiet_to });
export const budgetOf = (tower: TowerRow): Budget => ({ count: tower.day_count, endsAt: tower.day_ends_at });

/** A tower that may send: on, reached by its test message, not paused, and still that Discord account's. Reads `r` and `u`. */
const SENDS = `(r.is_on AND r.tested AND r.paused IS NULL AND u.discord_verified AND u.discord_id = r.discord_id) IS TRUE`;
const marks = (list: readonly unknown[]): string => list.map(() => "?").join(", ");

export const readTower = async (em: EntityManager, userid: number): Promise<TowerRow | null> => {
  const [raw] = await em.execute<Raw[]>(`SELECT * FROM bym.radio_tower WHERE userid = ?`, [userid]);
  return raw ? towerOf(raw) : null;
};

/**
 * Locks the player's tower. The caller reads it in its next statement: one
 * that waited for the lock would still see the linked account of before.
 */
export const lockTower = async (tx: EntityManager, userid: number): Promise<boolean> =>
  (await tx.execute<Raw[]>(`SELECT 1 FROM bym.radio_tower WHERE userid = ? FOR UPDATE`, [userid])).length > 0;

const readSender = async (tx: EntityManager, userid: number): Promise<{ tower: TowerRow; sends: boolean; account: string | null } | null> => {
  const [raw] = await tx.execute<Raw[]>(
    `SELECT r.*, ${SENDS} AS sends, CASE WHEN u.discord_verified THEN u.discord_id END AS account
       FROM bym.radio_tower r JOIN bym."user" u ON u.userid = r.userid WHERE r.userid = ?`,
    [userid]
  );
  return raw ? { tower: towerOf(raw), sends: raw.sends === true, account: raw.account ?? null } : null;
};

/**
 * Stores the last sign of these players' games, for those with a tower that is
 * on. Their rows are locked first: an UPDATE joined to a list that has to wait
 * for a row somebody is changing skips that row without a word.
 */
export const storeSeen = async (em: EntityManager, seen: ReadonlyMap<number, number>): Promise<void> => {
  if (seen.size === 0) return;
  await em.transactional(async (tx) => {
    const rows = await tx.execute<Raw[]>(`SELECT userid FROM bym.radio_tower WHERE userid = ANY (?::int[]) AND is_on ORDER BY userid FOR UPDATE`, [`{${[...seen.keys()].join(",")}}`]);
    const userids = rows.map((row) => Number(row.userid));
    if (userids.length === 0) return;
    await tx.execute(
      `UPDATE bym.radio_tower r SET seen_at = GREATEST(r.seen_at, v.at)
         FROM unnest(?::int[], ?::bigint[]) AS v (userid, at) WHERE r.userid = v.userid`,
      [`{${userids.join(",")}}`, `{${userids.map((userid) => seen.get(userid)!).join(",")}}`]
    );
  });
};

/**
 * The first few of a line are read from their index in its order. Left to
 * itself the database may read and sort the whole line, when its statistics
 * are from before the line grew: just when Discord is back.
 */
const firstOf = (em: EntityManager, query: string, params: unknown[]): Promise<Raw[]> =>
  em.transactional(async (tx) => {
    await tx.execute(`SET LOCAL enable_sort = off`);
    return tx.execute<Raw[]>(query, params);
  });

/* ── Looks ──────────────────────────────────────────────────────────── */

/** The player is back: their next look comes in five minutes, so it runs while they are here and again once they left. */
export const lookSoon = (em: EntityManager, userid: number, now: number): Promise<unknown> =>
  em.execute(`UPDATE bym.radio_tower SET look_at = GREATEST(scan_at, ?) WHERE userid = ? AND is_on AND tested AND kinds && ?::text[]`, [
    now + ONLINE_LOOK_SECONDS,
    userid,
    `{${LOOK_KINDS.join(",")}}`,
  ]);

export interface LookJob {
  readonly userid: number;
  readonly kinds: readonly RadioKind[];
  readonly told_to: number;
  readonly seen_at: number;
  /** `look_at` while this look runs; once it differs, another one was asked for. */
  readonly lease: number;
}

/** Takes up to `limit` due looks, for two minutes: a server that stops half way leaves them to the next. */
export const claimLooks = async (em: EntityManager, now: number, limit: number): Promise<LookJob[]> => {
  const rows = await firstOf(
    em,
    `UPDATE bym.radio_tower SET look_at = ? WHERE userid = ANY (ARRAY(
       SELECT userid FROM bym.radio_tower WHERE look_at <= ? ORDER BY look_at LIMIT ? FOR UPDATE SKIP LOCKED))
     RETURNING userid, kinds, told_to, seen_at, look_at, is_on AND tested AND paused IS NULL AS wants`,
    [now + 120, now, limit]
  );
  const idle = rows.filter((row) => !row.wants).map((row) => Number(row.userid));
  if (idle.length > 0) await em.execute(`UPDATE bym.radio_tower SET look_at = NULL WHERE userid IN (${marks(idle)}) AND NOT (is_on AND tested AND paused IS NULL)`, idle);
  return rows
    .filter((row) => row.wants)
    .map((row) => ({ userid: Number(row.userid), kinds: row.kinds, told_to: Number(row.told_to), seen_at: Number(row.seen_at), lease: Number(row.look_at) }));
};

/** Players still in the game have seen everything up to now. One statement for all of them, but whoever switched off or disconnected meanwhile. */
export const seenByOnline = (em: EntityManager, userids: readonly number[], now: number): Promise<unknown> =>
  em.execute(`UPDATE bym.radio_tower SET told_to = GREATEST(told_to, ?), look_at = ? WHERE userid IN (${marks(userids)}) AND is_on AND tested AND paused IS NULL`, [now, now + ONLINE_LOOK_SECONDS, ...userids]);

/**
 * Notes what a look found and moves `told_to`, together, and only if no other
 * look did since: a finished job is told once, by a look or by its notice ({@link noteNews}). Whoever switched off or
 * disconnected meanwhile is left alone. No look comes before `scan`.
 */
export const finishLook = (em: EntityManager, job: LookJob, { found, next, scan, to }: { found: readonly Found[]; next: number | null; scan: number; to: number }, now: number): Promise<boolean> =>
  em.transactional(async (tx) => {
    const sender = (await lockTower(tx, job.userid)) ? await readSender(tx, job.userid) : null;
    if (!sender?.sends || sender.tower.told_to !== job.told_to) return false;
    const { tower } = sender;
    const asked = tower.look_at;
    // They came back while this look ran: the one that asked for stays.
    const look = asked === job.lease || asked === null ? next : Math.min(next ?? Infinity, Math.max(asked, scan));
    await tx.execute(`UPDATE bym.radio_tower SET told_to = ?, look_at = ?, scan_at = ? WHERE userid = ?`, [Math.max(tower.told_to, to), look, scan, job.userid]);
    const expires_at = newsExpiry(now, quietOf(tower), tower.tz);
    const fresh = await markNoted(tx, found.map((one) => jobNotice(job.userid, one)), now);
    await addNews(
      tx,
      job.userid,
      found.filter((one) => fresh.has(jobNotice(job.userid, one))).map(({ kind, at, detail }) => ({ kind, at, detail, due_at: now + JOIN_SECONDS, expires_at })),
      now
    );
    return true;
  });

/* ── Waiting alerts ─────────────────────────────────────────────────── */

export type News = Omit<AlertRow, "id">;

/** Lets alerts wait: the newest {@link WAITING_MOST} of each kind. The tower's row is locked. */
export const addNews = async (tx: EntityManager, userid: number, news: readonly News[], now: number): Promise<void> => {
  const fresh = news.filter((one) => now < one.expires_at);
  if (fresh.length === 0) return;
  const kept = [...Map.groupBy(fresh, (one) => one.kind).values()].flatMap((some) => [...some].sort((a, b) => a.at - b.at).slice(-WAITING_MOST));
  await tx.execute(
    `INSERT INTO bym.radio_alert (userid, kind, at, due_at, expires_at, detail)
     SELECT ?, f.kind, f.at, f.due_at, f.expires_at, f.detail FROM jsonb_to_recordset(?::jsonb) AS f (kind text, at bigint, due_at bigint, expires_at bigint, detail jsonb)`,
    [userid, JSON.stringify(kept)]
  );
  await tx.execute(
    `DELETE FROM bym.radio_alert WHERE id IN (
       SELECT id FROM (SELECT id, row_number() OVER (PARTITION BY kind ORDER BY at DESC, id DESC) AS n FROM bym.radio_alert WHERE userid = ?) one WHERE n > ?)`,
    [userid, WAITING_MOST]
  );
  await planNext(tx, userid);
};

/** When something is to be done for the player next. A message on its way keeps its own time. */
const planNext = (tx: EntityManager, userid: number): Promise<unknown> =>
  tx.execute(
    `UPDATE bym.radio_tower r SET due_at = a.due_at, rank = CASE WHEN a.attack THEN ${RANK.attack} ELSE ${RANK.other} END
       FROM (SELECT min(due_at) AS due_at, COALESCE(bool_or(kind = 'attacks'), false) AS attack FROM bym.radio_alert WHERE userid = ?) a
      WHERE r.userid = ? AND r.try_id IS NULL AND r.test_until IS NULL`,
    [userid, userid]
  );

/** The in-game notices that are attack alerts, by `message.messagetype` (`outpostNotices.ts`). */
export const ATTACK_NOTICES: Readonly<Record<string, AttackDetail["what"]>> = {
  outpostattacked: "outpost",
  outposttaken: "taken",
  yardattacked: "yard",
  infernoattacked: "inferno",
};
const NOTICE_TYPES = Object.keys(ATTACK_NOTICES);

export interface Heard {
  /** What is told once (`radio_noted.id`): an attack notice's id, a finished job; null for a mail or friend notice. */
  readonly notice: string | null;
  readonly userid: number;
  readonly kind: RadioKind;
  readonly at: number;
  readonly detail: unknown;
}

const heardOf = (row: Raw): Heard & { notice: string } => ({
  notice: row.id,
  userid: Number(row.targetid),
  kind: "attacks",
  at: Number(row.updatetime),
  detail: { what: ATTACK_NOTICES[row.messagetype]!, subject: row.subject, message: row.message ?? "" } satisfies AttackDetail,
});

/** The attack notices of `ids` that are committed. */
export const readNotices = async (em: EntityManager, ids: readonly string[]): Promise<(Heard & { notice: string })[]> => {
  if (ids.length === 0) return [];
  const rows = await em.execute<Raw[]>(
    `SELECT id, targetid, messagetype, subject, message, updatetime FROM bym.message WHERE id IN (${marks(ids)}) AND messagetype IN (${marks(NOTICE_TYPES)})`,
    [...ids, ...NOTICE_TYPES]
  );
  return rows.map(heardOf);
};

const jobNotice = (userid: number, { key }: Found): string => `job:${userid}:${key}`;

/** The jobs of `bym.notification` rows, for players whose tower is on. */
const FINISHED = `SELECT n.id, n.userid, n.baseid, n.created_at::text AS created, CASE WHEN r.is_on THEN n.jobs END AS jobs,
         n.baseid IS NOT NULL AND r.is_on AND EXISTS (SELECT 1 FROM bym.save s WHERE s.userid = n.userid AND s.type = '${BaseType.INFERNO}' AND s.baseid::text = n.baseid) AS inferno`;
const jobsOf = (row: Raw): Heard[] => {
  const userid = Number(row.userid);
  return (Array.isArray(row.jobs) ? row.jobs : []).flatMap((job): Heard[] => {
    const found = finishedJob(job, row.baseid ?? null, row.inferno === true);
    return found ? [{ notice: jobNotice(userid, found), userid, kind: found.kind, at: found.at, detail: found.detail }] : [];
  });
};

/** Of the notices of finished jobs `ids`: those that are committed, and what they tell. */
export const readFinished = async (em: EntityManager, ids: readonly number[]): Promise<{ id: number; userid: number; heard: Heard[] }[]> => {
  if (ids.length === 0) return [];
  const rows = await em.execute<Raw[]>(`${FINISHED} FROM bym.notification n LEFT JOIN bym.radio_tower r ON r.userid = n.userid WHERE n.id IN (${marks(ids)})`, [...ids]);
  return rows.map((row) => ({ id: Number(row.id), userid: Number(row.userid), heard: jobsOf(row) }));
};

/** Where a started server is in the half hour before its start. */
export interface CatchUp {
  readonly until: number;
  readonly after: { readonly at: string; readonly id: string } | null;
}

/** The next attack notices of that half hour, none from before `since`, oldest first, and where to go on; `next` null at the end. */
export const missedNotices = async (em: EntityManager, { until, after }: CatchUp, since: number, limit: number): Promise<{ heard: (Heard & { notice: string })[]; next: CatchUp | null }> => {
  const rows = await em.execute<Raw[]>(
    `SELECT m.id, m.targetid, m.messagetype, m.subject, m.message, m.updatetime, m.created_at::text AS created
       FROM bym.message m
      WHERE m.created_at >= to_timestamp(?) AND m.created_at <= to_timestamp(?) AND m.messagetype IN (${marks(NOTICE_TYPES)})
        ${after ? "AND (m.created_at, m.id) > (?::timestamptz, ?)" : ""}
      ORDER BY m.created_at, m.id LIMIT ?`,
    [Math.max(since, until - CATCH_UP_SECONDS), until, ...NOTICE_TYPES, ...(after ? [after.at, after.id] : []), limit]
  );
  const last = rows.length < limit ? null : rows[rows.length - 1]!;
  return { heard: rows.map(heardOf), next: last && { until, after: { at: last.created, id: last.id } } };
};

/** {@link missedNotices} for the notices of finished jobs. Each player's own few are read by their index. */
export const missedFinished = async (em: EntityManager, { until, after }: CatchUp, since: number, limit: number): Promise<{ rows: { id: number; userid: number; heard: Heard[] }[]; next: CatchUp | null }> => {
  const rows = await em.execute<Raw[]>(
    `${FINISHED}
       FROM bym.radio_tower r JOIN bym.notification n ON n.userid = r.userid
      WHERE r.is_on AND r.tested AND r.paused IS NULL AND n.kind = 'jobs' AND n.created_at >= to_timestamp(?) AND n.created_at <= to_timestamp(?)
        ${after ? "AND (n.created_at, n.id) > (?::timestamptz, ?::bigint)" : ""}
      ORDER BY n.created_at, n.id LIMIT ?`,
    [Math.max(since, until - CATCH_UP_SECONDS), until, ...(after ? [after.at, after.id] : []), limit]
  );
  const last = rows.length < limit ? null : rows[rows.length - 1]!;
  return {
    rows: rows.map((row) => ({ id: Number(row.id), userid: Number(row.userid), heard: jobsOf(row) })),
    next: last && { until, after: { at: last.created, id: String(last.id) } },
  };
};

/** Those of `userids` whose tower may send. */
export const sendersAmong = async (em: EntityManager, userids: readonly number[]): Promise<Set<number>> => {
  if (userids.length === 0) return new Set();
  const rows = await em.execute<Raw[]>(`SELECT r.userid FROM bym.radio_tower r JOIN bym."user" u ON u.userid = r.userid WHERE r.userid IN (${marks(userids)}) AND ${SENDS}`, [...userids]);
  return new Set(rows.map((row) => Number(row.userid)));
};

/** Marks notices as read; returns those nobody had. */
export const markNoted = async (em: EntityManager, ids: readonly string[], now: number): Promise<Set<string>> => {
  if (ids.length === 0) return new Set();
  const rows = await em.execute<Raw[]>(`INSERT INTO bym.radio_noted (id, at) SELECT DISTINCT id, ?::bigint FROM jsonb_array_elements_text(?::jsonb) AS id ORDER BY id ON CONFLICT DO NOTHING RETURNING id`, [now, JSON.stringify(ids)]);
  return new Set(rows.map((row) => row.id));
};

/** One player's news becomes alerts, each attack notice and each finished job once however often it is read. */
export const noteNews = (em: EntityManager, userid: number, heard: readonly Heard[], now: number): Promise<void> =>
  em.transactional(async (tx) => {
    const sender = (await lockTower(tx, userid)) ? await readSender(tx, userid) : null;
    const fresh = await markNoted(tx, heard.flatMap(({ notice }) => (notice === null ? [] : [notice])), now);
    if (!sender?.sends) return;
    const { tower } = sender;
    const news = heard.filter(
      ({ notice, kind, at }) =>
        // `delete`: a job can be in two notices read together.
        (notice === null || fresh.delete(notice)) &&
        // A job so old that the mark of a look which told it may be gone: only if no look came past it.
        (kind === "attacks" || notice === null || at > tower.told_to || now - at < NOTED_SECONDS)
    );
    // The first attack goes at once, one after it 30 minutes after the last message that held one.
    const attackDue = Math.max(now, (tower.attack_sent_at ?? 0) + JOIN_SECONDS);
    await addNews(
      tx,
      userid,
      news
        .filter(({ kind }) => tower.kinds.includes(kind))
        .map(({ kind, at, detail }) => ({ kind, at, detail, due_at: kind === "attacks" ? attackDue : at + JOIN_SECONDS, expires_at: newsExpiry(at, quietOf(tower), tower.tz) })),
      now
    );
    // An attack may have given the yard Protection: a look at the hour before its end, without one now.
    if (tower.kinds.includes("protection") && news.some(({ detail }) => (detail as { what?: string }).what === "yard")) {
      const [yard] = await tx.execute<Raw[]>(`SELECT protected FROM bym.save WHERE saveuserid = ? AND type = '${BaseType.MAIN}' LIMIT 1`, [userid]);
      const ends = Number(yard?.protected ?? 0);
      const tell = Math.max(now, ends - PROTECTION_AHEAD_SECONDS);
      if (ends > now) await tx.execute(`UPDATE bym.radio_tower SET look_at = GREATEST(scan_at, LEAST(COALESCE(look_at, ?), ?)) WHERE userid = ?`, [tell, tell, userid]);
    }
  });

/* ── A player's turn ────────────────────────────────────────────────── */

/** A player whose turn it is, for one server and one minute. */
export interface Turn {
  readonly userid: number;
  /** `due_at` while this server has them; once it or `tryId` differs, it no longer does. */
  readonly lease: number;
  tryId: number | null;
  /** From before this turn: how often it was tried, and the first try that may have arrived. */
  tries: number;
  unsureAt: number | null;
}

/**
 * Takes up to `limit` players with something due: at most `chats` who
 * need one opened, then attacks, then the rest. Each kind is read from
 * its own stretch of the index, so a long line costs no more than a short one.
 */
export const takeTurns = async (em: EntityManager, now: number, limit: number, chats: number): Promise<Turn[]> => {
  const turns: Turn[] = [];
  for (const [rank, most] of [[RANK.chat, chats], [RANK.attack, limit], [RANK.other, limit]] as const) {
    const room = Math.min(most, limit - turns.length);
    if (room <= 0) continue;
    const rows = await firstOf(
      em,
      `UPDATE bym.radio_tower SET due_at = ? WHERE userid = ANY (ARRAY(
         SELECT userid FROM bym.radio_tower WHERE rank = ${rank} AND due_at <= ? ORDER BY due_at LIMIT ? FOR UPDATE SKIP LOCKED))
       RETURNING userid, due_at, try_id, tries, unsure_at`,
      [now + LEASE_SECONDS, now, room]
    );
    turns.push(...rows.map((row) => ({ userid: Number(row.userid), lease: Number(row.due_at), tryId: num(row.try_id), tries: Number(row.tries), unsureAt: num(row.unsure_at) })));
  }
  return turns;
};

const stillTheirs = (tower: TowerRow, turn: Turn): boolean => tower.due_at === turn.lease && tower.try_id === turn.tryId;

export interface Taken {
  readonly tower: TowerRow;
  /** The dashboard's switch, read now. */
  readonly on: boolean;
  readonly sends: boolean;
  /** The Discord account connected now. */
  readonly account: string | null;
  readonly alerts: readonly AlertRow[];
}

/**
 * The player's row, locked, and what waits, as they are now; null when the
 * turn is no longer this server's. `sent`: only what the try began with.
 * `holdSwitch`: the dashboard cannot switch it off before this transaction
 * ends; that lock comes last, so it is held shortest.
 */
export const takeTower = async (tx: EntityManager, turn: Turn, { sent, holdSwitch = false }: { sent: boolean; holdSwitch?: boolean }): Promise<Taken | null> => {
  const sender = (await lockTower(tx, turn.userid)) ? await readSender(tx, turn.userid) : null;
  if (!sender || !stillTheirs(sender.tower, turn)) return null;
  // Alerts are noted with this row locked, so one noted after the try began has a larger number.
  const alerts = await tx.execute<Raw[]>(`SELECT id, kind, at, due_at, expires_at, detail FROM bym.radio_alert WHERE userid = ? ${sent ? "AND id < ?" : ""} ORDER BY at, id`, [
    turn.userid,
    ...(sent ? [turn.tryId] : []),
  ]);
  const [setting] = await tx.execute<Raw[]>(`SELECT value->>'on' = 'true' AS "on" FROM bym.game_setting WHERE key = ? ${holdSwitch ? "FOR SHARE" : ""}`, [SETTING_KEY]);
  return {
    ...sender,
    on: setting?.on === true,
    alerts: alerts.map((row) => ({ id: Number(row.id), kind: row.kind, at: Number(row.at), due_at: Number(row.due_at), expires_at: Number(row.expires_at), detail: row.detail })),
  };
};

/** Only `kept` go on waiting, until `until`; no message is on its way. */
export const keepWaiting = async (tx: EntityManager, userid: number, kept: readonly AlertRow[], until: number): Promise<void> => {
  await tx.execute(`DELETE FROM bym.radio_alert WHERE userid = ? AND id NOT IN (${marks(kept)})`, [userid, ...kept.map((alert) => alert.id)]);
  await tx.execute(`UPDATE bym.radio_tower SET due_at = ?, rank = ?, try_id = NULL, tries = 0 WHERE userid = ?`, [
    until,
    kept.some((alert) => alert.kind === "attacks") ? RANK.attack : RANK.other,
    userid,
  ]);
};

/**
 * All that waits becomes a message with a nonce of its own, or, where an
 * earlier try may have arrived, stays that message. `sending`: from here on it
 * may arrive, whatever happens to this server.
 */
export const beginTry = async (tx: EntityManager, turn: Turn, rank: number, sending: boolean, now: number): Promise<void> => {
  const [row] = await tx.execute<Raw[]>(
    `UPDATE bym.radio_tower SET try_id = CASE WHEN unsure_at IS NULL THEN nextval('bym.radio_alert_id_seq') ELSE try_id END, rank = ?, unsure_at = ${sending ? "COALESCE(unsure_at, ?)" : "unsure_at"}
      WHERE userid = ? RETURNING try_id`,
    [rank, ...(sending ? [now] : []), turn.userid]
  );
  turn.tryId = Number(row!.try_id);
};

/** Whether a repeat at `at` could arrive a second time. */
export const pastNonce = (unsureAt: number | null, at: number): boolean => unsureAt !== null && at - unsureAt >= NONCE_SECONDS;

/** Asks again at `at`. `unsureAt`: the first try that may have arrived, null when surely none did. */
export const tryAgain = (em: EntityManager, turn: Turn, at: number, tries: number, unsureAt: number | null): Promise<unknown> =>
  em.execute(`UPDATE bym.radio_tower SET due_at = ?, tries = ?, unsure_at = ? WHERE userid = ? AND due_at = ? AND try_id IS NOT DISTINCT FROM ?`, [
    at,
    tries,
    unsureAt,
    turn.userid,
    turn.lease,
    turn.tryId,
  ]);

/**
 * No message is on its way any more. One that arrived at `sentAt`, or may
 * have, counts for that day and starts the attacks' 30 minutes; one that surely
 * did not (null) counts for nothing. What was in it goes; `all`: everything
 * that waits. A test that did not arrive is lost.
 */
export const endTry = async (tx: EntityManager, tower: TowerRow, sentAt: number | null, all: boolean, arrived = false): Promise<void> => {
  const { userid, try_id } = tower;
  const test = tower.test_until !== null;
  if (sentAt !== null && !test) {
    const day = countOne(budgetOf(tower), sentAt, tower.tz);
    await tx.execute(`UPDATE bym.radio_tower SET day_count = ?, day_ends_at = ?${tower.rank === RANK.attack ? ", attack_sent_at = ?" : ""} WHERE userid = ?`, [
      day.count,
      day.endsAt,
      ...(tower.rank === RANK.attack ? [sentAt] : []),
      userid,
    ]);
  }
  if (all) await tx.execute(`DELETE FROM bym.radio_alert WHERE userid = ?`, [userid]);
  else if (!test && try_id !== null) await tx.execute(`DELETE FROM bym.radio_alert WHERE userid = ? AND id < ?`, [userid, try_id]);
  await tx.execute(`UPDATE bym.radio_tower SET try_id = NULL, tries = 0, unsure_at = NULL, test_until = NULL, test_failed = test_failed OR ? WHERE userid = ?`, [test && !arrived, userid]);
  await planNext(tx, userid);
};

/** Nothing waits for the player any more, not even a message that is being tried. */
export const stopNews = async (tx: EntityManager, userid: number): Promise<void> => {
  const tower = await readTower(tx, userid);
  if (tower) await endTry(tx, tower, tower.unsure_at, true);
};

/** How a turn ended for good. `unsureAt`: an earlier try may have arrived then. */
export type End = { readonly how: "arrived"; readonly account: string } | { readonly how: "failed" | "blocked" | "left"; readonly unsureAt: number | null };

/** Writes what became of the message, in one step. False when the turn is no longer this server's: nothing is written. */
export const endTurn = (em: EntityManager, turn: Turn, end: End, now: number): Promise<boolean> =>
  em.transactional(async (tx) => {
    const tower = (await lockTower(tx, turn.userid)) ? await readTower(tx, turn.userid) : null;
    if (!tower || !stillTheirs(tower, turn)) return false;
    if (end.how === "arrived") {
      await endTry(tx, tower, now, false, true);
      // The test message: alerts start from now, if it is still that account.
      if (tower.test_until !== null) {
        await tx.execute(
          `UPDATE bym.radio_tower SET tested = true, test_failed = false, paused = NULL, told_to = ?, look_at = CASE WHEN kinds && ?::text[] THEN GREATEST(scan_at, ?) END
            WHERE userid = ? AND discord_id = ?`,
          [now, `{${LOOK_KINDS.join(",")}}`, now, turn.userid, end.account]
        );
      }
      return true;
    }
    // Discord cannot reach the player: nothing more is noted or sent until a test arrives.
    const pausing = end.how !== "failed";
    await endTry(tx, tower, end.unsureAt, pausing);
    if (pausing) await tx.execute(`UPDATE bym.radio_tower SET paused = ?, look_at = NULL WHERE userid = ?`, [end.how, turn.userid]);
    return true;
  });

/** Keeps an account's chat, or forgets it (null). Only a test message may bring a new account. */
export const keepChannel = (em: EntityManager, turn: Turn, account: string, channel: string | null): Promise<void> =>
  em.transactional(async (tx) => {
    const sender = (await lockTower(tx, turn.userid)) ? await readSender(tx, turn.userid) : null;
    if (!sender || !stillTheirs(sender.tower, turn) || sender.account !== account) return;
    const same = sender.tower.discord_id === account;
    if (!same && sender.tower.test_until === null) return;
    await tx.execute(`UPDATE bym.radio_tower SET tested = tested AND ?, discord_id = ?, channel_id = ? WHERE userid = ?`, [same, account, channel, turn.userid]);
  });

/* ── Keeping it small ───────────────────────────────────────────────── */

const dropNoted = async (em: EntityManager, now: number, limit: number): Promise<number> =>
  (await em.execute<Raw[]>(`DELETE FROM bym.radio_noted WHERE id IN (SELECT id FROM bym.radio_noted WHERE at <= ? ORDER BY at LIMIT ?) RETURNING id`, [now - NOTED_SECONDS, limit])).length;

/** Gives up these players' tries. What waits besides stays. */
const endTries = async (em: EntityManager, userids: readonly Raw[]): Promise<void> => {
  for (const { userid } of userids) {
    await em.transactional(async (tx) => {
      const tower = (await lockTower(tx, Number(userid))) ? await readTower(tx, Number(userid)) : null;
      if (tower) await endTry(tx, tower, tower.unsure_at, false);
    });
  }
};

/** Deletes what is past its end, up to `limit` of each. Runs while Discord rests, too. Returns the most it found of one. */
export const dropExpired = async (em: EntityManager, now: number, limit: number): Promise<number> => {
  const alerts = await em.execute<Raw[]>(
    `DELETE FROM bym.radio_alert WHERE id IN (SELECT id FROM bym.radio_alert WHERE expires_at <= ? ORDER BY expires_at LIMIT ? FOR UPDATE SKIP LOCKED) RETURNING userid`,
    [now, limit]
  );
  // Who has nothing left waiting need not be asked about. Locked first, so the second statement sees every alert noted before.
  if (alerts.length > 0) {
    await em.transactional(async (tx) => {
      const held = await tx.execute<Raw[]>(`SELECT userid FROM bym.radio_tower WHERE userid = ANY (?::int[]) AND unsure_at IS NULL AND test_until IS NULL ORDER BY userid FOR UPDATE SKIP LOCKED`, [
        `{${[...new Set(alerts.map((row) => row.userid))].join(",")}}`,
      ]);
      await tx.execute(
        `UPDATE bym.radio_tower r SET due_at = NULL, rank = ${RANK.other}, try_id = NULL, tries = 0
          WHERE userid = ANY (?::int[]) AND NOT EXISTS (SELECT 1 FROM bym.radio_alert a WHERE a.userid = r.userid)`,
        [`{${held.map((row) => row.userid).join(",")}}`]
      );
    });
  }
  const tests = await em.execute<Raw[]>(`SELECT userid FROM bym.radio_tower WHERE test_until <= ? ORDER BY test_until LIMIT ?`, [now, limit]);
  await endTries(em, tests);
  return Math.max(alerts.length, tests.length, await dropNoted(em, now, limit));
};

/**
 * `bym.game_setting`: since when the Radio Tower is on without a break, as
 * `{ at }`. It outlives a restart, and goes when a server finds it switched
 * off, by the dashboard or by RADIO_TOWER, so that what happened meanwhile is
 * never told.
 */
const SINCE_KEY = "radio_tower_since";
export const onSince = async (em: EntityManager, now: number): Promise<number> => {
  await em.execute(`INSERT INTO bym.game_setting (key, value, updated_at, updated_by) VALUES (?, ?::jsonb, now(), NULL) ON CONFLICT (key) DO NOTHING`, [SINCE_KEY, JSON.stringify({ at: now })]);
  const [row] = await em.execute<Raw[]>(`SELECT value->>'at' AS at FROM bym.game_setting WHERE key = ?`, [SINCE_KEY]);
  return num(row?.at) ?? now;
};

/**
 * The Radio Tower is off: nothing goes on waiting, and none of it is kept. The
 * ids of notices stay their two hours, so that none is told again. Returns
 * false once nothing at all is left.
 */
export const clearNews = async (em: EntityManager, now: number, limit: number): Promise<boolean> => {
  await em.execute(`DELETE FROM bym.game_setting WHERE key = ?`, [SINCE_KEY]);
  for (let left = true; left; ) {
    // One that may have arrived counts for its day.
    const unsure = await em.execute<Raw[]>(`SELECT userid FROM bym.radio_tower WHERE unsure_at IS NOT NULL LIMIT ?`, [limit]);
    await endTries(em, unsure);
    const alerts = await em.execute<Raw[]>(`DELETE FROM bym.radio_alert WHERE id IN (SELECT id FROM bym.radio_alert ORDER BY id LIMIT ?) RETURNING id`, [limit]);
    const towers = await em.execute<Raw[]>(
      `UPDATE bym.radio_tower SET due_at = NULL, rank = ${RANK.other}, try_id = NULL, tries = 0, test_failed = test_failed OR test_until IS NOT NULL, test_until = NULL
        WHERE userid IN (SELECT userid FROM bym.radio_tower WHERE due_at IS NOT NULL LIMIT ? FOR UPDATE) RETURNING userid`,
      [limit]
    );
    left = Math.max(unsure.length, alerts.length, towers.length) > 0;
  }
  while ((await dropNoted(em, now, limit)) >= limit);
  return (await em.execute<Raw[]>(`SELECT 1 FROM bym.radio_noted LIMIT 1`)).length > 0;
};

/** The nearest second something is due, or null. Four index reads. */
export const nextDue = async (em: EntityManager): Promise<number | null> => {
  const [row] = await em.execute<Raw[]>(
    `SELECT LEAST((SELECT min(look_at) FROM bym.radio_tower WHERE look_at IS NOT NULL),
                  ${Object.values(RANK).map((rank) => `(SELECT min(due_at) FROM bym.radio_tower WHERE rank = ${rank} AND due_at IS NOT NULL)`).join(",\n                  ")}) AS next`
  );
  return num(row?.next);
};
