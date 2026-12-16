import type { EntityManager } from "@mikro-orm/core";
import type { EntityManager as SqlEntityManager } from "@mikro-orm/postgresql";

import { REAL_DAY_SECONDS } from "../../config/FrostmawDevClock.js";
import { NO_WASTELAND, type WastelandRecord, type WastelandYardState } from "./wasteland.js";

/**
 * `bym.frostmaw_wasteland` and `bym.frostmaw_wasteland_help` (migrations
 * `20261221_CreateFrostmawWasteland.ts`, `20261231_AddWastelandHelpDamage.ts`). Server-only: no client route writes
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

const COLUMNS = `run_start, cleared, yards, throne_cleared_at, krampus_claimed_at, call_baseid, call_at`;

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
 * Whether `helper` was paid for clearing `baseid` of `owner`'s map in the
 * run, and how many helps they were paid for today (UTC). `daySeconds`: the
 * run's day (a real one but on a dev server's Frostmaw clock, `FrostmawDevClock.ts`).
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
      WHERE helper_userid = ? AND (at >= to_timestamp(?) OR (owner_userid = ? AND run_start = to_timestamp(?) AND baseid = ?))`,
    [owner, runStart, baseid, dayStart, helper, dayStart, owner, runStart, baseid]
  );
  return { paidForYard: Number(row?.for_yard ?? 0) > 0, paidToday: Number(row?.today ?? 0) };
};

/**
 * Records a paid help, with the points of damage the helper's attack added
 * itself (`wasteland.ts` `helperAddedDamage`; patch 11.9, the caller is shown
 * it); false when that help was paid already (a race), so the Shiny is not
 * paid twice.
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
    `INSERT INTO bym.frostmaw_wasteland_help (helper_userid, owner_userid, run_start, baseid, shiny, at, damage)
     VALUES (?, ?, to_timestamp(?), ?, ?, to_timestamp(?), ?)
     ON CONFLICT DO NOTHING RETURNING helper_userid`,
    [helper, owner, runStart, baseid, shiny, now, Math.max(0, Math.min(100, Math.floor(damage)))]
  );
  return rows.length > 0;
};

/** A friend's paid help on the caller's map, for the caller (patch 11.9, owner 16 Dec 2026). */
export interface PaidHelp {
  readonly username: string;
  readonly baseid: string;
  /** Points of damage the friend's attack added itself. */
  readonly damage: number;
  /** Unix seconds it landed. */
  readonly at: number;
  /** The caller has had the "who helped" note for it (on any device). */
  readonly seen: boolean;
}

/**
 * The paid helps on `owner`'s map in the run that started at `runStart`,
 * newest first: only those saved with their damage (helps paid before patch
 * 11.9 have none and are left out, owner 16 Dec 2026). Unpaid helps were
 * never written. Read when the caller's map opens (the owner index).
 */
export const paidHelps = async (em: EntityManager, owner: number, runStart: number, limit = 60): Promise<PaidHelp[]> => {
  const rows = await sql(em).execute<
    { username: string | null; baseid: string; damage: number | string; at: Date | string; seen_at: Date | string | null }[]
  >(
    `SELECT u.username, h.baseid, h.damage, h.at, h.seen_at
       FROM bym.frostmaw_wasteland_help h
       LEFT JOIN bym."user" u ON u.userid = h.helper_userid
      WHERE h.owner_userid = ? AND h.run_start = to_timestamp(?) AND h.damage IS NOT NULL
      ORDER BY h.at DESC, h.helper_userid
      LIMIT ?`,
    [owner, runStart, limit]
  );
  return rows.map((row) => ({
    username: String(row.username ?? ""),
    baseid: String(row.baseid),
    damage: Number(row.damage),
    at: seconds(row.at) ?? 0,
    seen: row.seen_at !== null,
  }));
};

/**
 * Marks the caller's paid helps that landed at or before `upTo` (unix
 * seconds; the newest the note showed) seen, so the note does not come back
 * on any device. A help landing after the note was drawn stays new. Returns
 * how many were marked; again is no harm.
 */
export const markHelpsSeen = async (em: EntityManager, owner: number, runStart: number, upTo: number): Promise<number> => {
  const rows = await sql(em).execute<{ baseid: string }[]>(
    `UPDATE bym.frostmaw_wasteland_help SET seen_at = now()
      WHERE owner_userid = ? AND run_start = to_timestamp(?) AND damage IS NOT NULL AND seen_at IS NULL AND at <= to_timestamp(?)
     RETURNING baseid`,
    [owner, runStart, upTo]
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
