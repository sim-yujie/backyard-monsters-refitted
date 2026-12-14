import type { EntityManager } from "@mikro-orm/core";

import { MapRoomVersion } from "../../enums/MapRoom.js";
import { logger } from "../../utils/logger.js";
import {
  knownUses,
  passDayOf,
  passDayStart,
  passEnd,
  passLeft,
  passNextReset,
  passOpen,
  passReady,
  passUsedToday,
  sqlPassStore,
  type PassConfig,
  type PassState,
} from "./dailyPass.js";
import { nextUtcMidnight, utcDay } from "./schedule.js";

/**
 * "New to Map Room 2", the Frontier Pass (owner, 9 Nov 2026, beta 7; seven
 * sets, owner 11 Nov): each player gets {@link MR2_WELCOME_DAYS} days, once
 * ever, with {@link MR2_WELCOME_SETS} sets of two rewards:
 *
 * - a wild monster camp takeover at 10% of its full base price in resources
 *   (no next-to-yard half or Conquest on top; the Shiny price is the normal
 *   one): `takeoverCost.ts` `quoteTakeover`;
 * - a free Regular Starter Kit on any outpost, built as the resource path
 *   builds (prefabs, no worker): `services/yard/starterKit.ts`.
 *
 * **One set a day.** At most one cheap takeover and one free kit a day, the
 * day being the game's daily reset (UTC midnight, `schedule.ts` `utcDay`, as
 * the daily login calendar and the daily quests). The two count apart: a day
 * the kit was used still has its takeover. Days not played lose nothing: any
 * 7 of the 10 days will do (3 spare). The pass is done once 7 of each are
 * used or the 10 days are over.
 *
 * **The days are reset days** (owner, 28 Nov 2026: "issued on brand new
 * day rather than joining time", then "issued on next valid clock reset").
 * A pass starts at a daily reset (00:00 UTC); day N is N-1 resets later
 * ({@link welcomeDayOf}); the pass ends at the reset after day 10
 * ({@link welcomeEnd}). Until patch
 * 9.1 the days were 24-hour blocks from the joining moment, so the one-a-day
 * reset could fall twice inside one block and the card drew two uses on one
 * day.
 *
 * **When the days start.** A player who joins Map Room 2 after this ships
 * starts at the next daily reset after joining ({@link recordMr2Join}, from
 * `setMapVersion` and `joinMapRoom2`; {@link welcomeNextReset}). Until then
 * nothing is ready and the card says when it starts. A player already on Map Room 2 when it ships has no row,
 * so the first read for them writes one starting on the launch day: the
 * first time any server with this feature started, kept once in
 * `bym.game_setting` under {@link LAUNCH_SETTING_KEY} ({@link launchTime}).
 *
 * **Where it is kept.** One `bym.event_progress` row (`userid`,
 * `event_id = 'mr2-welcome'`), its `data` holding `start` (unix seconds) and,
 * per reward, the uses (`takeoverUses`, `kitUses`: when each was used, unix
 * seconds, null where not known; their count is the number used) and the
 * day of the last use (`takeoverDay`, `kitDay`, `YYYY-MM-DD` UTC). Each use is
 * one conditional UPDATE (fewer than 7 used, none today, inside the days), so
 * no use can be taken twice. Rows from the one-set pass (`takeoverUsed`,
 * `kitUsed`, `takeoverAt`, `kitAt`) are turned into this shape by migration
 * `20261116_Mr2WelcomeSevenSets.ts`, a used reward counting as 1 of 7; until
 * then they read the same way.
 *
 * Only a takeover paid in resources at the cheap price uses the day's
 * takeover. Paying Shiny is the usual price, so it does not count: the cheap
 * takeover stays ready (owner, 11 Nov: "Paying shiny should not count as it
 * is not discounted").
 */

export const MR2_WELCOME_EVENT_ID = "mr2-welcome";

/** The pass's length in days (owner, 11 Nov 2026: 10 days for 7 sets). */
export const MR2_WELCOME_DAYS = 10;

/** How many of each reward the pass gives, one of each a day at most. */
export const MR2_WELCOME_SETS = 7;

const DAY = 86_400;

export const MR2_WELCOME_SECONDS = MR2_WELCOME_DAYS * DAY;

/** 00:00 UTC of the day `at` falls in (the daily reset before it). */
export const welcomeDayStart = passDayStart;

/** The first daily reset (00:00 UTC) at or after `at`: when a pass joined at `at` starts. */
export const welcomeNextReset = passNextReset;

/**
 * When a pass starting at `start` ends: the first daily reset (00:00 UTC) at
 * or after `start` + 10 days.
 *
 * - A pass that starts at a reset (every pass written since patch 9.1, see
 *   {@link recordMr2Join}) gets exactly 10 days: it ends at the reset after
 *   day 10.
 * - A pass written before 9.1 started at the joining moment. It ended 10 x 24
 *   hours later; rounded up to the next reset it keeps every hour it had and
 *   its last part-day becomes a whole extra day (the card shows it as a longer
 *   day 10; e.g. joined 21 Nov 03:56 UTC:
 *   was over on 1 Dec 03:56, now at 2 Dec 00:00).
 *
 * The claim's SQL repeats this sum (`claim` in {@link sqlWelcomeStore}).
 */
export const welcomeEnd = (start: number): number => passEnd(MR2_WELCOME_DAYS, start);

/** Which day of the pass `at` falls on: 1 on the UTC day it started, counted in daily resets. */
export const welcomeDayOf = passDayOf;

/** `bym.game_setting` key of the launch time (unix seconds). */
export const LAUNCH_SETTING_KEY = "mr2_welcome_launch";

/** The cheap takeover's share of the camp's full base price. */
export const CHEAP_TAKEOVER_SHARE = 0.1;

/** One player's window. */
export interface WelcomeState {
  /** Unix seconds. */
  readonly start: number;
  /** When each cheap takeover was used (unix seconds; null where not known). */
  readonly takeoverUses: readonly (number | null)[];
  /** When each free kit was used (unix seconds; null where not known). */
  readonly kitUses: readonly (number | null)[];
  /** The UTC day (`YYYY-MM-DD`) the takeover was last used, if known. */
  readonly takeoverDay?: string | null;
  /** The UTC day (`YYYY-MM-DD`) the kit was last used, if known. */
  readonly kitDay?: string | null;
}

export type WelcomeReward = "takeover" | "kit";

/** The Frontier Pass as a daily pass (`dailyPass.ts`). */
export const MR2_WELCOME_PASS: PassConfig<WelcomeReward> = {
  eventId: MR2_WELCOME_EVENT_ID,
  days: MR2_WELCOME_DAYS,
  sets: MR2_WELCOME_SETS,
  rewards: ["takeover", "kit"],
  launchKey: LAUNCH_SETTING_KEY,
  legacyOneSet: true,
};

/** A {@link WelcomeState} as the daily pass reads it. */
export const welcomeAsPass = (state: WelcomeState): PassState<WelcomeReward> => ({
  start: state.start,
  uses: { takeover: state.takeoverUses, kit: state.kitUses },
  lastDay: { takeover: state.takeoverDay ?? null, kit: state.kitDay ?? null },
});

/** A daily pass row as a {@link WelcomeState}. */
export const welcomeOfPass = (state: PassState<WelcomeReward>): WelcomeState => ({
  start: state.start,
  takeoverUses: state.uses.takeover,
  kitUses: state.uses.kit,
  takeoverDay: state.lastDay.takeover,
  kitDay: state.lastDay.kit,
});

/** What the client is told (`GET /bm/events` `mr2Welcome`). */
export interface WelcomeStatus {
  /** 00:00 UTC of day 1 (unix seconds); the days count in daily resets from here. */
  startsAt: number;
  /** The reset after the last day ({@link welcomeEnd}): 10 days after `startsAt`, one more for a pass from before 9.1. */
  endsAt: number;
  /** Days left counting today: 10 on day 1 of 10 (and before it starts), 1 on the last day. */
  daysLeft: number;
  /** How many of each reward the pass gives ({@link MR2_WELCOME_SETS}). */
  sets: number;
  /** The cheap takeover can be used now. */
  takeover: boolean;
  /** The free Regular kit can be used now. */
  kit: boolean;
  /** Cheap takeovers left of `sets`. */
  takeoverLeft: number;
  /** Free kits left of `sets`. */
  kitLeft: number;
  /** Today's takeover is used (it is back at `nextDayAt` if any are left). */
  takeoverToday: boolean;
  /** Today's kit is used (it is back at `nextDayAt` if any are left). */
  kitToday: boolean;
  /** The next daily reset (unix seconds, UTC midnight). */
  nextDayAt: number;
  /** When each takeover was used (unix seconds), where known. */
  takeoverUses: number[];
  /** When each kit was used (unix seconds), where known. */
  kitUses: number[];
}

/** Whether the window runs at `now`. */
export const welcomeOpen = (state: WelcomeState | null, now: number): state is WelcomeState =>
  state !== null && passOpen(MR2_WELCOME_PASS, welcomeAsPass(state), now);

/** How many of `reward` are left of {@link MR2_WELCOME_SETS}. */
export const welcomeLeft = (state: WelcomeState, reward: WelcomeReward): number =>
  passLeft(MR2_WELCOME_PASS, welcomeAsPass(state), reward);

/** Whether `reward` was used on the day (daily reset) `now` falls in. */
export const welcomeUsedToday = (state: WelcomeState, reward: WelcomeReward, now: number): boolean =>
  passUsedToday(welcomeAsPass(state), reward, now);

/** Whether `reward` can be used at `now`: inside the days, some left, none used today. */
export const welcomeReady = (state: WelcomeState | null, reward: WelcomeReward, now: number): boolean =>
  state !== null && passReady(MR2_WELCOME_PASS, welcomeAsPass(state), reward, now);

const known = knownUses;

/**
 * The card's status: null only when the pass is over (or there is none). The
 * card stays on the Events page for all the days, rewards used or not (owner,
 * 9 Nov 2026: it left once both were used). Between joining and the first
 * reset it is there with nothing ready (`now` < `startsAt`), saying when it
 * starts.
 */
export const welcomeStatus = (state: WelcomeState | null, now: number): WelcomeStatus | null => {
  if (state === null) return null;
  const endsAt = welcomeEnd(state.start);
  if (now >= endsAt) return null;
  return {
    startsAt: welcomeDayStart(state.start),
    endsAt,
    daysLeft: now < state.start ? MR2_WELCOME_DAYS : Math.max(1, Math.ceil((endsAt - now) / DAY)),
    sets: MR2_WELCOME_SETS,
    takeover: welcomeReady(state, "takeover", now),
    kit: welcomeReady(state, "kit", now),
    takeoverLeft: welcomeLeft(state, "takeover"),
    kitLeft: welcomeLeft(state, "kit"),
    takeoverToday: welcomeUsedToday(state, "takeover", now),
    kitToday: welcomeUsedToday(state, "kit", now),
    nextDayAt: nextUtcMidnight(now),
    takeoverUses: known(state.takeoverUses),
    kitUses: known(state.kitUses),
  };
};

/** The cheap price of each resource: 10% of the camp's full base price. */
export const cheapTakeoverPrice = (fullBase: number): number => Math.round(fullBase * CHEAP_TAKEOVER_SHARE);

/** Whether a main save is on Map Room 2. */
export const onMapRoom2 = (save: { mr2upgraded?: boolean | null; mapversion?: number | null } | null | undefined) =>
  !!save && (!!save.mr2upgraded || save.mapversion === MapRoomVersion.V2);

export interface WelcomeStore {
  /** The player's row, or null. */
  read(em: EntityManager, userid: number): Promise<WelcomeState | null>;
  /** Writes a row starting at `start` unless the player has one (once ever). */
  start(em: EntityManager, userid: number, start: number): Promise<void>;
  /** Marks `reward` used if it is ready at `now`; returns whether it was. */
  claim(em: EntityManager, userid: number, reward: WelcomeReward, now: number): Promise<boolean>;
  /** The launch time, written as `now` the first time it is asked for. */
  launchTime(em: EntityManager, now: number): Promise<number>;
}

const passStore = sqlPassStore(MR2_WELCOME_PASS);

/** Forgets the cached launch time (tests). */
export const forgetLaunchTime = (): void => passStore.forgetLaunch();

/**
 * The store on `bym.event_progress` and `bym.game_setting`: the daily pass's
 * (`dailyPass.ts`), which also reads a one-set row not yet migrated
 * (`takeoverUsed`, `kitUsed`, `takeoverAt`, `kitAt`; a used reward counts as
 * 1 of 7 on the day it was used) and drops those keys on the next use.
 */
export const sqlWelcomeStore: WelcomeStore = {
  async read(em, userid) {
    const state = await passStore.read(em, userid);
    return state ? welcomeOfPass(state) : null;
  },
  start: (em, userid, start) => passStore.start(em, userid, start),
  claim: (em, userid, reward, now) => passStore.claim(em, userid, reward, now),
  launchTime: (em, now) => passStore.launchTime(em, now),
};

/** A pass starting at `start` with nothing used. */
export const newWelcome = (start: number): WelcomeState => ({ start, takeoverUses: [], kitUses: [] });

/** The same rules on Maps, for tests. */
export const memoryWelcomeStore = (
  launch: number | null = null
): WelcomeStore & { rows: Map<number, WelcomeState>; launch: number | null } => {
  const store = {
    rows: new Map<number, WelcomeState>(),
    launch,
    async read(_em: EntityManager, userid: number) {
      return store.rows.get(userid) ?? null;
    },
    async start(_em: EntityManager, userid: number, start: number) {
      if (!store.rows.has(userid)) store.rows.set(userid, newWelcome(Math.floor(start)));
    },
    async claim(_em: EntityManager, userid: number, reward: WelcomeReward, now: number) {
      const state = store.rows.get(userid) ?? null;
      if (!welcomeReady(state, reward, now) || !state) return false;
      const at = Math.floor(now);
      const today = utcDay(now);
      store.rows.set(userid, {
        ...state,
        ...(reward === "takeover"
          ? { takeoverUses: [...state.takeoverUses, at], takeoverDay: today }
          : { kitUses: [...state.kitUses, at], kitDay: today }),
      });
      return true;
    },
    async launchTime(_em: EntityManager, now: number) {
      if (store.launch === null) store.launch = Math.floor(now);
      return store.launch;
    },
  };
  return store;
};

let current: WelcomeStore = sqlWelcomeStore;

/** The store the game uses; tests swap it ({@link useWelcomeStore}). */
export const welcomeStore = (): WelcomeStore => current;

/** Swaps the store (tests); returns the one it replaced. */
export const useWelcomeStore = (store: WelcomeStore): WelcomeStore => {
  const previous = current;
  current = store;
  return previous;
};

/**
 * The player's window, writing it first for a player already on Map Room 2
 * with none (they were there at launch: it starts on the launch day, from
 * its 00:00 UTC, like every pass written since patch 9.1).
 * Null for a player not on Map Room 2 who has none.
 *
 * Throws on a database error; {@link readWelcome} is the forgiving form.
 */
export const welcomeState = async (
  em: EntityManager,
  userid: number,
  inMapRoom2: boolean,
  now: number
): Promise<WelcomeState | null> => {
  const store = welcomeStore();
  const found = await store.read(em, userid);
  if (found || !inMapRoom2) return found;
  await store.start(em, userid, welcomeDayStart(await store.launchTime(em, now)));
  return store.read(em, userid);
};

/**
 * {@link welcomeState}, or null if it cannot be read: a reward that cannot be
 * looked up is simply not offered. Do not call it inside a transaction whose
 * later writes matter (a failed statement aborts the transaction).
 */
export const readWelcome = async (
  em: EntityManager,
  userid: number,
  inMapRoom2: boolean,
  now: number
): Promise<WelcomeState | null> => {
  try {
    return await welcomeState(em, userid, inMapRoom2, now);
  } catch (error) {
    logger.warn("Could not read the Map Room 2 welcome for {userid}: {error}", { userid, error: String(error) });
    return null;
  }
};

/**
 * Writes a player's pass on joining Map Room 2 (nothing if they ever had one),
 * starting at the next daily reset (owner, 28 Nov 2026: "issued on next valid
 * clock reset"): day 1 is the day after they join (the same day if they join
 * at 00:00 UTC exactly) and the pass is exactly 10 reset days
 * ({@link welcomeEnd}). Nothing is ready before it starts.
 */
export const recordMr2Join = (em: EntityManager, userid: number, now: number): Promise<void> =>
  welcomeStore().start(em, userid, welcomeNextReset(now));

/** Uses one of `reward` if one is ready today; whether it did. */
export const claimWelcome = (em: EntityManager, userid: number, reward: WelcomeReward, now: number): Promise<boolean> =>
  welcomeStore().claim(em, userid, reward, now);

/**
 * Fixes the launch time at server start, so players already on Map Room 2
 * get their pass days from the moment the feature went live rather than from
 * their next visit. Forgiving: the first read does the same later.
 */
export const ensureWelcomeLaunch = async (em: EntityManager, now: number): Promise<void> => {
  try {
    await welcomeStore().launchTime(em, now);
  } catch (error) {
    logger.warn("Could not fix the Map Room 2 welcome launch time: {error}", { error: String(error) });
  }
};
