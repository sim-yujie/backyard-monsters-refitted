import type { EntityManager } from "@mikro-orm/core";
import type { EntityManager as SqlEntityManager } from "@mikro-orm/postgresql";

import { logger } from "../../utils/logger.js";

/**
 * Battle event clears and the prize each one pays (beta 10, owner 30 Nov
 * 2026), in `bym.event_clear` (migration `20261212_CreateEventClears.ts`).
 *
 * A player CLEARS a run of a battle event when they beat it: Brukkarg War's
 * 5th yard (`yards/yardPrizes.ts`), Wild Monster Invasion 1 or 2's wave 30
 * (`waves/waveLanding.ts`, the event's `clearWave`), Monster Madness's 100M
 * points (`monsterMadnessClears.ts`), and Monster Blitzkrieg once it is built
 * (a `clearWave` on its wave event). Creature Carnage, the Christmas waves,
 * the seasonal hunts and the Krallen Hunt never clear. Each run clears once;
 * a later run of the same event clears again. Clears count across events.
 *
 * Each clear pays ONE prize the player picks (`clearPrize.ts`): a Spurtz
 * Cannon (up to two), a cannon's next tier, or one champion crystal. The pick waits until the player
 * makes it: it is never lost, and the Events page offers it each time it
 * opens (`GET /bm/events`, `clears`).
 *
 * The two rules are each one statement, so neither can land twice whatever
 * races it (a replay, a double request, two tabs):
 * - {@link EventClearStore.record}: the primary key `(userid, run_id)`;
 * - {@link EventClearStore.pick}: `UPDATE ... WHERE pick IS NULL`.
 *
 * Lock order: the yard landings record a clear inside their transaction,
 * after the main yard's row lock; Monster Madness records one from the map's
 * takeover, outside any save lock, and must not lock the save afterwards in
 * the same transaction (as `progressStore.ts` asks for its counters). The pick
 * runs as a yard action: save lock first, then this table.
 *
 * LOAD (design for scale, owner 25 Nov 2026), at 400 / 4,000 / 40,000 daily
 * players. Rows: one per player per cleared run. If a quarter of the daily
 * players clear each run and about 6 runs a month go live (2 WMI, 2 Brukkarg,
 * 2 Monster Madness), that is ~600 / 6,000 / 60,000 rows a month, about 40
 * bytes each before the index: under 3 MB a month at 40,000, nothing to
 * sweep for years. Writes per clear: 1 insert (and the event's own guard row,
 * which it already writes); per pick: 1 update, inside the yard action's
 * transaction that already writes the save. Reads per Events open: 1 index
 * range on the primary key's `userid` prefix (`GET /bm/events` already reads
 * the player's event progress in the same request, in parallel), returning
 * the player's own few rows. Nothing ever reads more than one player's rows,
 * and nothing runs on a timer. On a yard load only Monster Madness's catch-up
 * may write here, and only once a run's claims have closed since the yard's
 * mark (`monsterMadnessClears.ts`): most loads read nothing.
 */

/** The two prizes a clear can pay. */
export const CLEAR_PRIZES = ["cannon", "upgrade", "crystal"] as const;
export type ClearPrize = (typeof CLEAR_PRIZES)[number];

/** One cleared run. */
export interface EventClear {
  /** The run's id (`brukwar-<start>`, `wmi1-<start>`, `monster-madness-<start>`). */
  readonly run: string;
  /** The event's key (`brukwar`, `wmi1`, `wmi2`, `monster-madness`). */
  readonly event: string;
  /** When it was cleared (unix s). */
  readonly clearedAt: number;
  /** The prize picked, or null while it waits. */
  readonly pick: ClearPrize | null;
}

/** A player's clears: how many in all, and those whose prize waits, oldest first. */
export interface PlayerClears {
  readonly total: number;
  readonly waiting: readonly EventClear[];
}

export const NO_CLEARS: PlayerClears = { total: 0, waiting: [] };

export interface EventClearStore {
  /**
   * Records that the player cleared `run` of `event` at `now`, its prize
   * waiting. Returns whether it was recorded: false when that run was
   * cleared already, so a run pays one prize.
   */
  record(em: EntityManager, userid: number, run: string, event: string, now: number): Promise<boolean>;
  /** The player's clears. */
  read(em: EntityManager, userid: number): Promise<PlayerClears>;
  /**
   * Records `prize` as picked for `run` at `now`, if its prize waits.
   * Returns the clear as it was (its event), or null when there is no such
   * clear or its prize was picked already.
   */
  pick(em: EntityManager, userid: number, run: string, prize: ClearPrize, now: number): Promise<EventClear | null>;
}

const sql = (em: EntityManager): SqlEntityManager => em as SqlEntityManager;

interface ClearRow {
  run_id: string;
  event_key: string;
  cleared_at: number | string;
  pick: string | null;
}

const prizeOf = (raw: unknown): ClearPrize | null =>
  (CLEAR_PRIZES as readonly string[]).includes(String(raw)) ? (raw as ClearPrize) : null;

const clearOf = (row: ClearRow): EventClear => ({
  run: row.run_id,
  event: row.event_key,
  clearedAt: Number(row.cleared_at) || 0,
  pick: prizeOf(row.pick),
});

const byClearedAt = (a: EventClear, b: EventClear): number => a.clearedAt - b.clearedAt || a.run.localeCompare(b.run);

const summarise = (clears: readonly EventClear[]): PlayerClears => ({
  total: clears.length,
  waiting: clears.filter((one) => one.pick === null).sort(byClearedAt),
});

/** The store on `bym.event_clear`. */
export const sqlClearStore: EventClearStore = {
  async record(em, userid, run, event, now) {
    const rows = await sql(em).execute<{ userid: number }[]>(
      `INSERT INTO bym.event_clear (userid, run_id, event_key, cleared_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (userid, run_id) DO NOTHING
       RETURNING userid`,
      [userid, run, event, Math.floor(now)]
    );
    return rows.length > 0;
  },

  async read(em, userid) {
    const rows = await sql(em).execute<ClearRow[]>(
      `SELECT run_id, event_key, cleared_at, pick FROM bym.event_clear WHERE userid = ?`,
      [userid]
    );
    return summarise(rows.map(clearOf));
  },

  async pick(em, userid, run, prize, now) {
    const rows = await sql(em).execute<ClearRow[]>(
      `UPDATE bym.event_clear SET pick = ?, picked_at = ?
        WHERE userid = ? AND run_id = ? AND pick IS NULL
       RETURNING run_id, event_key, cleared_at, NULL AS pick`,
      [prize, Math.floor(now), userid, run]
    );
    return rows[0] ? clearOf(rows[0]) : null;
  },
};

/**
 * The same rules on a Map, for tests and anything without a database.
 * Single-threaded, so each call is atomic as the SQL statements are.
 */
export const memoryClearStore = (): EventClearStore & { rows: Map<string, EventClear & { userid: number }> } => {
  const rows = new Map<string, EventClear & { userid: number }>();
  const key = (userid: number, run: string) => `${userid}:${run}`;
  return {
    rows,
    async record(_em, userid, run, event, now) {
      if (rows.has(key(userid, run))) return false;
      rows.set(key(userid, run), { userid, run, event, clearedAt: Math.floor(now), pick: null });
      return true;
    },
    async read(_em, userid) {
      return summarise(
        [...rows.values()]
          .filter((one) => one.userid === userid)
          .map(({ run, event, clearedAt, pick }) => ({ run, event, clearedAt, pick }))
      );
    },
    async pick(_em, userid, run, prize) {
      const one = rows.get(key(userid, run));
      if (!one || one.pick !== null) return null;
      rows.set(key(userid, run), { ...one, pick: prize });
      return { run: one.run, event: one.event, clearedAt: one.clearedAt, pick: null };
    },
  };
};

let current: EventClearStore = sqlClearStore;

export const clearStore = (): EventClearStore => current;

/** Swaps the store (tests); returns the one it replaced. */
export const useClearStore = (store: EventClearStore): EventClearStore => {
  const previous = current;
  current = store;
  return previous;
};

/**
 * Records a clear through {@link clearStore} and logs it. The event's own
 * guard (a prize paid once, a wave beaten once, a ladder tier claimed once)
 * runs first; this is the second guard, so a clear lands once even if one of
 * them were ever skipped.
 */
export const recordClear = async (
  em: EntityManager,
  userid: number,
  run: string,
  event: string,
  now: number
): Promise<boolean> => {
  const recorded = await clearStore().record(em, userid, run, event, now);
  logger.info("Event run {run} cleared by userid {userid}{again}", {
    event: "event-clear",
    eventKey: event,
    run,
    userid,
    again: recorded ? "" : " (already cleared)",
    recorded,
  });
  return recorded;
};
