import type { EntityManager } from "@mikro-orm/core";
import type { EntityManager as SqlEntityManager } from "@mikro-orm/postgresql";

import { utcDay } from "./schedule.js";

/**
 * A daily pass: a player's run of N daily-reset days, with S uses of each of
 * its rewards, at most one of each reward a UTC day, any S of the N days.
 * Two passes are built on it:
 *
 * - the Map Room 2 "Frontier Pass" (`mr2Welcome.ts`: 10 days, 7 sets of a
 *   cheap takeover and a free Starter Kit);
 * - the "Rookie Pass" (`rookiePass.ts`: 10 days, 7 free -1 h coupons).
 *
 * **The days are reset days.** Day 1 is the UTC day the pass starts on, day
 * N is N-1 resets (00:00 UTC) later ({@link passDayOf}); the pass ends at the
 * first reset at or after `start` + N days ({@link passEnd}). A pass whose
 * start is a reset gets exactly N days; one whose start is part way through a
 * day (the Rookie Pass, which starts when the tutorial ends) gets a short day
 * 1 and ends at the reset after day N.
 *
 * **Where it is kept.** One `bym.event_progress` row (`userid`, `event_id` =
 * the pass's {@link PassConfig.eventId}), its `data` holding `start` (unix
 * seconds) and, per reward `r`, `<r>Uses` (when each was used, unix seconds,
 * null where not known; their count is the number used) and `<r>Day` (the
 * UTC day, `YYYY-MM-DD`, of the last use). Each use is one conditional
 * UPDATE (fewer than S used, none today, inside the days), so no use can be
 * taken twice, also when two requests race.
 */

export const PASS_DAY = 86_400;

/** A pass's shape. Reward names go into SQL keys: lower-case letters only. */
export interface PassConfig<R extends string = string> {
  /** `bym.event_progress.event_id`. */
  readonly eventId: string;
  /** How many reset days the pass runs. */
  readonly days: number;
  /** How many of each reward it gives, one a day at most. */
  readonly sets: number;
  /** Its rewards' names. */
  readonly rewards: readonly R[];
  /** `bym.game_setting` key of the pass's launch time (unix seconds). */
  readonly launchKey: string;
  /**
   * Also read a row from the one-set Frontier Pass (`<r>Used`, `<r>At`; a
   * used reward counts as 1 of S, on the day it was used). Map Room 2 only.
   */
  readonly legacyOneSet?: boolean;
}

/** One player's pass. */
export interface PassState<R extends string = string> {
  /** Unix seconds. */
  readonly start: number;
  /** Per reward, when each use was made (unix seconds; null where not known). */
  readonly uses: Readonly<Record<R, readonly (number | null)[]>>;
  /** Per reward, the UTC day (`YYYY-MM-DD`) of the last use, null when none or not known. */
  readonly lastDay: Readonly<Record<R, string | null>>;
}

/** 00:00 UTC of the day `at` falls in (the daily reset before it). */
export const passDayStart = (at: number): number => Math.floor(at / PASS_DAY) * PASS_DAY;

/** The first daily reset (00:00 UTC) at or after `at`. */
export const passNextReset = (at: number): number => Math.ceil(at / PASS_DAY) * PASS_DAY;

/** When a pass of `days` days starting at `start` ends: the first reset at or after `start` + `days` days. */
export const passEnd = (days: number, start: number): number =>
  Math.ceil((start + days * PASS_DAY) / PASS_DAY) * PASS_DAY;

/** Which day of the pass `at` falls on: 1 on the UTC day it started, counted in daily resets. */
export const passDayOf = (start: number, at: number): number =>
  Math.floor(at / PASS_DAY) - Math.floor(start / PASS_DAY) + 1;

/** A pass starting at `start` with nothing used. */
export const newPass = <R extends string>(config: PassConfig<R>, start: number): PassState<R> => ({
  start,
  uses: Object.fromEntries(config.rewards.map((reward) => [reward, []])) as unknown as Record<R, (number | null)[]>,
  lastDay: Object.fromEntries(config.rewards.map((reward) => [reward, null])) as unknown as Record<R, string | null>,
});

/** Whether the pass runs at `now`. */
export const passOpen = <R extends string>(
  config: PassConfig<R>,
  state: PassState<R> | null,
  now: number
): state is PassState<R> => state !== null && now >= state.start && now < passEnd(config.days, state.start);

/** How many uses of `reward` were made. */
export const passUsed = <R extends string>(state: PassState<R>, reward: R): number => state.uses[reward]?.length ?? 0;

/** How many of `reward` are left of the pass's sets. */
export const passLeft = <R extends string>(config: PassConfig<R>, state: PassState<R>, reward: R): number =>
  Math.max(0, config.sets - passUsed(state, reward));

/** Whether `reward` was used on the UTC day `now` falls in. */
export const passUsedToday = <R extends string>(state: PassState<R>, reward: R, now: number): boolean => {
  const day = state.lastDay[reward] ?? null;
  return day !== null && day >= utcDay(now);
};

/** Whether `reward` can be used at `now`: inside the days, some left, none used today. */
export const passReady = <R extends string>(
  config: PassConfig<R>,
  state: PassState<R> | null,
  reward: R,
  now: number
): boolean =>
  passOpen(config, state, now) && passLeft(config, state, reward) > 0 && !passUsedToday(state, reward, now);

/** The uses whose time is known. */
export const knownUses = (uses: readonly (number | null)[] | undefined): number[] =>
  (uses ?? []).filter((at): at is number => at !== null);

/** The pass with one use of `reward` at `now` added (the memory stores' claim). */
export const withUse = <R extends string>(state: PassState<R>, reward: R, now: number): PassState<R> => ({
  ...state,
  uses: { ...state.uses, [reward]: [...(state.uses[reward] ?? []), Math.floor(now)] },
  lastDay: { ...state.lastDay, [reward]: utcDay(now) },
});

export interface PassStore<R extends string = string> {
  /** The player's row, or null. */
  read(em: EntityManager, userid: number): Promise<PassState<R> | null>;
  /** Writes a row starting at `start` unless the player has one (once ever). */
  start(em: EntityManager, userid: number, start: number): Promise<void>;
  /** Marks `reward` used if it is ready at `now`; returns whether it was. */
  claim(em: EntityManager, userid: number, reward: R, now: number): Promise<boolean>;
  /** The launch time, written as `now` the first time it is asked for. */
  launchTime(em: EntityManager, now: number): Promise<number>;
  /** Forgets the cached launch time (tests). */
  forgetLaunch(): void;
}

const sql = (em: EntityManager): SqlEntityManager => em as SqlEntityManager;

const secondsOrNull = (value: unknown): number | null => {
  const seconds = Number(value);
  return value !== undefined && value !== null && Number.isFinite(seconds) ? seconds : null;
};

const SAFE_NAME = /^[a-z]+$/;

const checkConfig = (config: PassConfig): void => {
  for (const reward of config.rewards) {
    if (!SAFE_NAME.test(reward)) throw new Error(`Pass ${config.eventId}: reward name ${reward} must be lower-case letters`);
  }
};

/** One reward's uses and last day from a row (and, with `legacy`, a one-set row not yet migrated). */
const usesFrom = (record: Record<string, unknown>, reward: string, legacy: boolean) => {
  const list = record[`${reward}Uses`];
  if (Array.isArray(list)) {
    const day = record[`${reward}Day`];
    return { uses: list.map(secondsOrNull), day: typeof day === "string" ? day : null };
  }
  if (!legacy || record[`${reward}Used`] !== true) return { uses: [], day: null };
  const at = secondsOrNull(record[`${reward}At`]);
  return { uses: [at], day: at === null ? null : utcDay(at) };
};

/** A row's `data` as a pass, or null when it has no start. */
export const passStateOf = <R extends string>(config: PassConfig<R>, raw: unknown): PassState<R> | null => {
  const data = typeof raw === "string" ? (JSON.parse(raw) as unknown) : raw;
  if (data === null || typeof data !== "object") return null;
  const record = data as Record<string, unknown>;
  const start = Number(record.start);
  if (!Number.isFinite(start)) return null;
  const uses = {} as Record<R, (number | null)[]>;
  const lastDay = {} as Record<R, string | null>;
  for (const reward of config.rewards) {
    const read = usesFrom(record, reward, config.legacyOneSet === true);
    uses[reward] = read.uses;
    lastDay[reward] = read.day;
  }
  return { start, uses, lastDay };
};

/** SQL for one reward's uses (a JSON array), read as {@link usesFrom} does. */
const usesSql = (reward: string, legacy: boolean): string =>
  legacy
    ? `COALESCE(data->'${reward}Uses', CASE WHEN COALESCE((data->>'${reward}Used')::boolean, false)
     THEN jsonb_build_array(data->'${reward}At') ELSE '[]'::jsonb END)`
    : `COALESCE(data->'${reward}Uses', '[]'::jsonb)`;

/** SQL for one reward's last day (`YYYY-MM-DD`, '' when none), read as {@link usesFrom} does. */
const daySql = (reward: string, legacy: boolean): string =>
  legacy
    ? `COALESCE(data->>'${reward}Day', CASE WHEN COALESCE((data->>'${reward}Used')::boolean, false) AND data->>'${reward}At' IS NOT NULL
     THEN to_char(to_timestamp((data->>'${reward}At')::bigint) AT TIME ZONE 'UTC', 'YYYY-MM-DD') END, '')`
    : `COALESCE(data->>'${reward}Day', '')`;

/** The store of `config`'s pass on `bym.event_progress` and `bym.game_setting`. */
export const sqlPassStore = <R extends string>(config: PassConfig<R>): PassStore<R> => {
  checkConfig(config);
  const legacy = config.legacyOneSet === true;
  const seconds = config.days * PASS_DAY;
  let cachedLaunch: number | null = null;
  const emptyUses = config.rewards.map((reward) => `'${reward}Uses', '[]'::jsonb`).join(", ");
  return {
    async read(em, userid) {
      const [row] = await sql(em).execute<{ data: unknown }[]>(
        `SELECT data FROM bym.event_progress WHERE userid = ? AND event_id = ?`,
        [userid, config.eventId]
      );
      return row ? passStateOf(config, row.data) : null;
    },

    async start(em, userid, start) {
      await sql(em).execute(
        `INSERT INTO bym.event_progress (userid, event_id, data)
         VALUES (?, ?, jsonb_build_object('start', ?::bigint, ${emptyUses}))
         ON CONFLICT (userid, event_id) DO NOTHING`,
        [userid, config.eventId, Math.floor(start)]
      );
    },

    // One conditional UPDATE: inside the days, fewer than `sets` used, none
    // today. The end is passEnd in integer SQL: start + N days rounded up to
    // a reset. Two claims at once both wait on the row, and the second sees
    // the first's use (Postgres re-checks the WHERE on the updated row), so
    // it fails.
    async claim(em, userid, reward, now) {
      if (!config.rewards.includes(reward)) return false;
      const at = Math.floor(now);
      const today = utcDay(now);
      const legacyDrop = legacy ? ` - '${reward}Used' - '${reward}At'` : "";
      const rows = await sql(em).execute<{ userid: number }[]>(
        `UPDATE bym.event_progress
            SET data = (data${legacyDrop})
                       || jsonb_build_object('${reward}Uses', ${usesSql(reward, legacy)} || to_jsonb(?::bigint), '${reward}Day', ?::text),
                updated_at = now()
          WHERE userid = ? AND event_id = ?
            AND jsonb_array_length(${usesSql(reward, legacy)}) < ?
            AND ${daySql(reward, legacy)} < ?
            AND (data->>'start')::bigint <= ?
            AND (((data->>'start')::bigint + ?::bigint + ?::bigint) / ?::bigint) * ?::bigint > ?
         RETURNING userid`,
        [at, today, userid, config.eventId, config.sets, today, now, seconds, PASS_DAY - 1, PASS_DAY, PASS_DAY, now]
      );
      return rows.length > 0;
    },

    async launchTime(em, now) {
      if (cachedLaunch !== null) return cachedLaunch;
      await sql(em).execute(
        `INSERT INTO bym.game_setting (key, value, updated_at) VALUES (?, to_jsonb(?::bigint), now())
         ON CONFLICT (key) DO NOTHING`,
        [config.launchKey, Math.floor(now)]
      );
      const [row] = await sql(em).execute<{ value: unknown }[]>(`SELECT value FROM bym.game_setting WHERE key = ?`, [
        config.launchKey,
      ]);
      const value = Number(typeof row?.value === "string" ? JSON.parse(row.value) : row?.value);
      if (!Number.isFinite(value)) return Math.floor(now);
      cachedLaunch = value;
      return value;
    },

    forgetLaunch() {
      cachedLaunch = null;
    },
  };
};

/** The same rules on Maps, for tests. */
export const memoryPassStore = <R extends string>(
  config: PassConfig<R>,
  launch: number | null = null
): PassStore<R> & { rows: Map<number, PassState<R>>; launch: number | null } => {
  const store = {
    rows: new Map<number, PassState<R>>(),
    launch,
    async read(_em: EntityManager, userid: number) {
      return store.rows.get(userid) ?? null;
    },
    async start(_em: EntityManager, userid: number, start: number) {
      if (!store.rows.has(userid)) store.rows.set(userid, newPass(config, Math.floor(start)));
    },
    async claim(_em: EntityManager, userid: number, reward: R, now: number) {
      const state = store.rows.get(userid) ?? null;
      if (!state || !passReady(config, state, reward, now)) return false;
      store.rows.set(userid, withUse(state, reward, now));
      return true;
    },
    async launchTime(_em: EntityManager, now: number) {
      if (store.launch === null) store.launch = Math.floor(now);
      return store.launch;
    },
    forgetLaunch() {
      store.launch = null;
    },
  };
  return store;
};
