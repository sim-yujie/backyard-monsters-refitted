import type { EntityManager } from "@mikro-orm/core";
import type { EntityManager as SqlEntityManager } from "@mikro-orm/postgresql";

import { REAL_DAY_SECONDS } from "../../config/FrostmawDevClock.js";
import { keepFrostmawTitle } from "../titles/titles.js";
import { NO_WASTELAND, type WastelandRecord, type WastelandYardState } from "./wasteland.js";

/**
 * `bym.frostmaw_wasteland` and `bym.frostmaw_wasteland_help` (migrations
 * `20261221_CreateFrostmawWasteland.ts`, `20261231_AddWastelandHelpDamage.ts`,
 * `20270101_AddWastelandHelpTotals.ts`). Server-only: no client route writes
 * a yard's state or a clear; only an attack's landing does
 * (`wastelandFight.ts`), under the row's lock.
 */

interface WastelandRow {
  run_start: Date | string;
  cleared: Record<string, number> | string | null;
  yards: Record<string, WastelandYardState> | string | null;
  throne_cleared_at: Date | string | null;
  krampus_claimed_at: Date | string | null;
  call_baseid: string | null;
  call_at: Date | string | null;
}

const seconds = (value: Date | string | null): number | null =>
  value === null ? null : Math.floor(new Date(value).getTime() / 1000);

const json = <T>(value: T | string | null, fallback: T): T => {
  if (value === null || value === undefined) return fallback;
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
};

const sql = (em: EntityManager): SqlEntityManager => em as SqlEntityManager;

// One Krampus ever: one claimed on the everyday map (`everyday/`) counts as claimed here too.
const COLUMNS = `run_start, cleared, yards, throne_cleared_at,
       COALESCE(krampus_claimed_at, (SELECT e.krampus_claimed_at FROM bym.everyday_wasteland e
                                      WHERE e.userid = frostmaw_wasteland.userid)) AS krampus_claimed_at,
       call_baseid, call_at`;

const recordOf = (row: WastelandRow | undefined): WastelandRecord => {
  if (!row) return NO_WASTELAND;
  const callAt = seconds(row.call_at);
  return {
    runStart: seconds(row.run_start),
    cleared: json(row.cleared, {}),
    yards: json(row.yards, {}),
    throneClearedAt: seconds(row.throne_cleared_at),
    krampusClaimedAt: seconds(row.krampus_claimed_at),
    call: row.call_baseid && callAt !== null ? { baseid: row.call_baseid, at: callAt } : null,
  };
};

/** The player's Wasteland as stored (any run); {@link NO_WASTELAND} with no row. */
export const readWasteland = async (em: EntityManager, userid: number): Promise<WastelandRecord> => {
  const rows = await sql(em).execute<WastelandRow[]>(`SELECT ${COLUMNS} FROM bym.frostmaw_wasteland WHERE userid = ?`, [userid]);
  return recordOf(rows[0]);
};

/**
 * The player's Wasteland in the run that started at `runStart`, its row
 * locked for this transaction: made if there is none, started afresh if it
 * is another run's (the Krampus claim is kept). Run inside a transaction.
 */
export const lockWasteland = async (em: EntityManager, userid: number, runStart: number): Promise<WastelandRecord> => {
  // A new run clears the throne: its title is stored for good first (beta 12 titles).
  await keepFrostmawTitle(sql(em), userid, runStart);
  await sql(em).execute(
    `INSERT INTO bym.frostmaw_wasteland AS w (userid, run_start) VALUES (?, to_timestamp(?))
     ON CONFLICT (userid) DO UPDATE
        SET run_start = EXCLUDED.run_start, cleared = '{}'::jsonb, yards = '{}'::jsonb,
            throne_cleared_at = NULL, call_baseid = NULL, call_at = NULL, updated_at = now()
      WHERE w.run_start IS DISTINCT FROM EXCLUDED.run_start`,
    [userid, runStart]
  );
  const rows = await sql(em).execute<WastelandRow[]>(
    `SELECT ${COLUMNS} FROM bym.frostmaw_wasteland WHERE userid = ? FOR UPDATE`,
    [userid]
  );
  return recordOf(rows[0]);
};

/** Writes the map of a row {@link lockWasteland} locked. */
export const writeWasteland = async (em: EntityManager, userid: number, record: WastelandRecord): Promise<void> => {
  await sql(em).execute(
    `UPDATE bym.frostmaw_wasteland
        SET cleared = ?::jsonb, yards = ?::jsonb,
            throne_cleared_at = CASE WHEN ?::bigint IS NULL THEN NULL ELSE to_timestamp(?::bigint) END,
            call_baseid = ?,
            call_at = CASE WHEN ?::bigint IS NULL THEN NULL ELSE to_timestamp(?::bigint) END,
            updated_at = now()
      WHERE userid = ? AND run_start = to_timestamp(?)`,
    [
      JSON.stringify(record.cleared),
      JSON.stringify(record.yards),
      record.throneClearedAt,
      record.throneClearedAt,
      record.call?.baseid ?? null,
      record.call?.at ?? null,
      record.call?.at ?? null,
      userid,
      record.runStart,
    ]
  );
};

/** One friend's open call for help, for the helper's map. */
export interface FriendCall {
  readonly userid: number;
  readonly username: string;
  readonly baseid: string;
  readonly at: number;
}

/**
 * The calls for help open among `userid`'s friends in the run that started
 * at `runStart`, newest first (one indexed join; read when the map opens,
 * never polled).
 */
export const friendCalls = async (em: EntityManager, userid: number, runStart: number, limit = 50): Promise<FriendCall[]> => {
  const rows = await sql(em).execute<{ userid: number; username: string; call_baseid: string; call_at: Date | string }[]>(
    `SELECT w.userid, u.username, w.call_baseid, w.call_at
       FROM bym.friend f
       JOIN bym.frostmaw_wasteland w ON w.userid = f.friend_userid
       JOIN bym."user" u ON u.userid = w.userid
      WHERE f.userid = ? AND w.call_baseid IS NOT NULL AND w.run_start = to_timestamp(?)
      ORDER BY w.call_at DESC
      LIMIT ?`,
    [userid, runStart, limit]
  );
  return rows.map((row) => ({
    userid: Number(row.userid),
    username: String(row.username ?? ""),
    baseid: String(row.call_baseid),
    at: seconds(row.call_at) ?? 0,
  }));
};

/**
 * Whether `helper` was paid for helping on `baseid` of `owner`'s map in the
 * run, and how many helps they were paid for today (UTC). `daySeconds`: the
 * run's day (a real one but on a dev server's Frostmaw clock, `FrostmawDevClock.ts`).
 * Only paid rows count (`shiny > 0`; `at` is when it was paid): a help that
 * paid nothing (patch 11.10, kept so the caller is shown it) never blocks or
 * causes a payment.
 */
export const helperPaidFacts = async (
  em: EntityManager,
  helper: number,
  owner: number,
  runStart: number,
  baseid: string,
  now: number,
  daySeconds: number = REAL_DAY_SECONDS
): Promise<{ paidForYard: boolean; paidToday: number }> => {
  const dayStart = Math.floor(now / daySeconds) * daySeconds;
  const [row] = await sql(em).execute<{ for_yard: number | string; today: number | string }[]>(
    `SELECT
        COUNT(*) FILTER (WHERE owner_userid = ? AND run_start = to_timestamp(?) AND baseid = ?) AS for_yard,
        COUNT(*) FILTER (WHERE at >= to_timestamp(?)) AS today
       FROM bym.frostmaw_wasteland_help
      WHERE helper_userid = ? AND shiny > 0
        AND (at >= to_timestamp(?) OR (owner_userid = ? AND run_start = to_timestamp(?) AND baseid = ?))`,
    [owner, runStart, baseid, dayStart, helper, dayStart, owner, runStart, baseid]
  );
  return { paidForYard: Number(row?.for_yard ?? 0) > 0, paidToday: Number(row?.today ?? 0) };
};

const points = (damage: number): number => Math.max(0, Math.min(100, Math.floor(damage)));

/** How many helps `helper` was paid for today (UTC), for the Help cards: counted as {@link helperPaidFacts} counts. */
export const helpsPaidToday = async (em: EntityManager, helper: number, now: number, daySeconds: number = REAL_DAY_SECONDS): Promise<number> => {
  const [row] = await sql(em).execute<{ today: number | string }[]>(
    `SELECT COUNT(*) AS today FROM bym.frostmaw_wasteland_help WHERE helper_userid = ? AND shiny > 0 AND at >= to_timestamp(?)`,
    [helper, Math.floor(now / daySeconds) * daySeconds]
  );
  return Number(row?.today ?? 0);
};

/**
 * Records a paid help: the Shiny, `at` now (when it was paid), and the points
 * of damage the helper's attack added itself (`wasteland.ts`
 * `helperAddedDamage`) added to what their earlier attacks on the yard did
 * (patch 11.10). An earlier help on the yard that paid nothing becomes this
 * paid one. False when the yard was paid already (a race), so the Shiny is
 * not paid twice: record the damage with {@link recordUnpaidHelp} then.
 */
export const recordHelp = async (
  em: EntityManager,
  helper: number,
  owner: number,
  runStart: number,
  baseid: string,
  shiny: number,
  now: number,
  damage: number
): Promise<boolean> => {
  const rows = await sql(em).execute<{ helper_userid: number }[]>(
    `INSERT INTO bym.frostmaw_wasteland_help AS h (helper_userid, owner_userid, run_start, baseid, shiny, at, damage, last_at)
     VALUES (?, ?, to_timestamp(?), ?, ?, to_timestamp(?), ?, to_timestamp(?))
     ON CONFLICT (helper_userid, owner_userid, run_start, baseid) DO UPDATE
        SET shiny = EXCLUDED.shiny, at = EXCLUDED.at, last_at = EXCLUDED.last_at,
            damage = LEAST(100, COALESCE(h.damage, 0) + EXCLUDED.damage)
      WHERE h.shiny <= 0
     RETURNING helper_userid`,
    [helper, owner, runStart, baseid, shiny, now, points(damage), now]
  );
  return rows.length > 0;
};

/**
 * Records a friend's help that paid no Shiny (patch 11.10, owner 16 Dec
 * 2026: every friend who did a big share is named, paid or not): the points
 * their attack added go onto what their earlier attacks on the yard did, and
 * `last_at` moves to now. A paid row keeps its Shiny and `at` (when it was
 * paid), so the Shiny's counts never move; a new row has `shiny` 0. Nothing
 * for an attack that added nothing.
 */
export const recordUnpaidHelp = async (
  em: EntityManager,
  helper: number,
  owner: number,
  runStart: number,
  baseid: string,
  now: number,
  damage: number
): Promise<void> => {
  const added = points(damage);
  if (added <= 0) return;
  await sql(em).execute(
    `INSERT INTO bym.frostmaw_wasteland_help AS h (helper_userid, owner_userid, run_start, baseid, shiny, at, damage, last_at)
     VALUES (?, ?, to_timestamp(?), ?, 0, to_timestamp(?), ?, to_timestamp(?))
     ON CONFLICT (helper_userid, owner_userid, run_start, baseid) DO UPDATE
        SET damage = LEAST(100, COALESCE(h.damage, 0) + EXCLUDED.damage), last_at = EXCLUDED.last_at`,
    [helper, owner, runStart, baseid, now, added, now]
  );
};

/**
 * A friend's help on the caller's map, for the caller (patch 11.9; from 11.10
 * paid or not, owner 16 Dec 2026). Also a helper's own help, for their
 * thank-you note ({@link helperThanks}), with the caller's name.
 */
export interface PaidHelp {
  /** The friend who helped (for the caller), or the caller helped (for the helper's thanks). */
  readonly username: string;
  /** The friend who helped; on the caller's own list only. */
  readonly userid?: number;
  /** The caller can give them fame now (beta 13), set on helps not seen yet: the note offers it. */
  readonly fame?: boolean;
  readonly baseid: string;
  /** Points of damage the friend's attacks on the yard added themselves, summed. */
  readonly damage: number;
  /** Unix seconds the latest of them landed. */
  readonly at: number;
  /** The note for it has shown (on any device). */
  readonly seen: boolean;
}

/**
 * The friends' helps the caller is shown on `owner`'s map in the run that
 * started at `runStart`, newest first: those whose attacks on the yard added
 * up to `minDamage` points or more (the run's `helperMinDamage`, the same bar
 * as the Shiny; paid or not, patch 11.10). Only rows saved with their damage:
 * helps paid before patch 11.9 have none and are left out (owner 16 Dec 2026).
 * Read when the caller's map opens (the owner index).
 */
export const paidHelps = async (em: EntityManager, owner: number, runStart: number, minDamage = 0, limit = 60): Promise<PaidHelp[]> => {
  const rows = await sql(em).execute<
    { helper_userid: number | string; username: string | null; baseid: string; damage: number | string; at: Date | string; seen_at: Date | string | null }[]
  >(
    `SELECT h.helper_userid, u.username, h.baseid, h.damage, COALESCE(h.last_at, h.at) AS at, h.seen_at
       FROM bym.frostmaw_wasteland_help h
       LEFT JOIN bym."user" u ON u.userid = h.helper_userid
      WHERE h.owner_userid = ? AND h.run_start = to_timestamp(?) AND h.damage IS NOT NULL AND h.damage >= ?
      ORDER BY COALESCE(h.last_at, h.at) DESC, h.helper_userid
      LIMIT ?`,
    [owner, runStart, Math.max(0, minDamage), limit]
  );
  return rows.map((row) => ({
    username: String(row.username ?? ""),
    userid: Number(row.helper_userid),
    baseid: String(row.baseid),
    damage: Number(row.damage),
    at: seconds(row.at) ?? 0,
    seen: row.seen_at !== null,
  }));
};

/**
 * Marks the caller's helps shown (those at `minDamage` or more, as
 * {@link paidHelps}) whose latest attack landed at or before `upTo` (unix
 * seconds; the newest the note showed) seen, so the note does not come back
 * on any device. A help landing, or reaching the bar, after the note was
 * drawn stays new; a help seen stays seen when its total grows (the card
 * shows the new total). Returns how many were marked; again is no harm.
 */
export const markHelpsSeen = async (em: EntityManager, owner: number, runStart: number, upTo: number, minDamage = 0): Promise<number> => {
  const rows = await sql(em).execute<{ baseid: string }[]>(
    `UPDATE bym.frostmaw_wasteland_help SET seen_at = now()
      WHERE owner_userid = ? AND run_start = to_timestamp(?) AND damage IS NOT NULL AND damage >= ?
        AND seen_at IS NULL AND COALESCE(last_at, at) <= to_timestamp(?)
     RETURNING baseid`,
    [owner, runStart, Math.max(0, minDamage), upTo]
  );
  return rows.length;
};

/**
 * The helper's thank-you notes not shown yet (patch 11.10, owner 16 Dec
 * 2026): their helps in the run whose attacks on a yard added up to
 * `minDamage` points or more, paid or not, newest first, each with the
 * caller's name ("Your help on uwupeasant's Gate 2 did +34%"). Only helps
 * from this patch on (`last_at` set); the primary key leads with the helper.
 */
export const helperThanks = async (em: EntityManager, helper: number, runStart: number, minDamage = 0, limit = 20): Promise<PaidHelp[]> => {
  const rows = await sql(em).execute<{ username: string | null; baseid: string; damage: number | string; last_at: Date | string }[]>(
    `SELECT u.username, h.baseid, h.damage, h.last_at
       FROM bym.frostmaw_wasteland_help h
       LEFT JOIN bym."user" u ON u.userid = h.owner_userid
      WHERE h.helper_userid = ? AND h.run_start = to_timestamp(?) AND h.last_at IS NOT NULL
        AND h.damage >= ? AND h.helper_seen_at IS NULL
      ORDER BY h.last_at DESC, h.owner_userid
      LIMIT ?`,
    [helper, runStart, Math.max(0, minDamage), limit]
  );
  return rows.map((row) => ({
    username: String(row.username ?? ""),
    baseid: String(row.baseid),
    damage: Number(row.damage),
    at: seconds(row.last_at) ?? 0,
    seen: false,
  }));
};

/** Marks the helper's thank-you notes up to `upTo` (unix seconds, the newest shown) seen, on any device; as {@link markHelpsSeen}. */
export const markThanksSeen = async (em: EntityManager, helper: number, runStart: number, upTo: number, minDamage = 0): Promise<number> => {
  const rows = await sql(em).execute<{ baseid: string }[]>(
    `UPDATE bym.frostmaw_wasteland_help SET helper_seen_at = now()
      WHERE helper_userid = ? AND run_start = to_timestamp(?) AND last_at IS NOT NULL AND damage >= ?
        AND helper_seen_at IS NULL AND last_at <= to_timestamp(?)
     RETURNING baseid`,
    [helper, runStart, Math.max(0, minDamage), upTo]
  );
  return rows.length;
};

/** Adds Shiny to a player's main yard as one addition (never a balance), in the caller's transaction. */
export const addShinyToMainYard = async (em: EntityManager, userid: number, shiny: number): Promise<void> => {
  if (shiny <= 0) return;
  await sql(em).execute(
    `UPDATE bym.save SET credits = credits + ?
      WHERE basesaveid = (SELECT save_basesaveid FROM bym."user" WHERE userid = ?) AND type = 'main'`,
    [shiny, userid]
  );
};

/**
 * Marks the throne's Krampus claimed at `now`, once ever, and only with the
 * throne cleared in this run. True when this call marked it.
 */
export const markKrampusClaimed = async (em: EntityManager, userid: number, runStart: number, now: number): Promise<boolean> => {
  const rows = await sql(em).execute<{ userid: number }[]>(
    `UPDATE bym.frostmaw_wasteland SET krampus_claimed_at = to_timestamp(?), updated_at = now()
      WHERE userid = ? AND run_start = to_timestamp(?) AND throne_cleared_at IS NOT NULL AND krampus_claimed_at IS NULL
     RETURNING userid`,
    [now, userid, runStart]
  );
  return rows.length > 0;
};
