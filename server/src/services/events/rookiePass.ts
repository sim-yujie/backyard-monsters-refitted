import type { EntityManager } from "@mikro-orm/core";

import type { EventReward } from "../../game-data/events/eventRewards.js";
import { logger } from "../../utils/logger.js";
import { readOnboarding, type OnboardingSave } from "../onboarding/state.js";
import {
  knownUses,
  memoryPassStore,
  passDayStart,
  passEnd,
  passLeft,
  passReady,
  passUsedToday,
  PASS_DAY,
  sqlPassStore,
  type PassConfig,
  type PassState,
  type PassStore,
} from "./dailyPass.js";
import { nextUtcMidnight } from "./schedule.js";

/**
 * The "Rookie Pass" (owner, 14 Dec 2026, grilling for day-1 return): a new
 * player's first 10 days after the tutorial hand out free -1 h building
 * coupons, one a UTC day, 7 in all. A daily pass (`dailyPass.ts`), as Map
 * Room 2's Frontier Pass is.
 *
 * - **Who.** Only accounts made after this shipped: the main save's
 *   `createtime` at or after the launch time, kept once in
 *   `bym.game_setting` under {@link ROOKIE_LAUNCH_KEY} (written the first
 *   time any server with this feature starts, {@link ensureRookieLaunch}).
 *   Existing players never see it.
 * - **When.** It starts the moment the tutorial ends (`onboarding.guide`
 *   `done`, at `endedAt`). Day 1 is the UTC day the player is on then, so the
 *   first claim is open at once but only until the next 00:00 UTC (it can be
 *   well under 24 h). The pass covers 10 UTC days from that day, day 1
 *   through day 10 ({@link rookieStartOf}: the row's `start` is 00:00 UTC of
 *   day 1, so `passEnd` is exactly 10 resets later).
 * - **Claims.** At most one a UTC day and 7 in all; days missed lose nothing.
 *   Each gives one free -1 h coupon (`FREESP2`, {@link ROOKIE_REWARD}), which
 *   works on building build/upgrade/fortify timers (`controllers/yard/speedup.ts`)
 *   and stays with the player after the pass ends.
 * - **Gone.** After the 10 days, or once 7 are claimed ({@link rookieStatus}
 *   null).
 *
 * A guide `skipped` counts as ended too (Skip went in beta 11, so a new
 * account cannot skip; an old one is kept out by its `createtime`). A
 * `legacy` guide (no tutorial: a sandbox yard, or the guided start switched
 * off) never starts the pass.
 */

export const ROOKIE_PASS_EVENT_ID = "rookie-pass";

/** The pass's length in UTC days. */
export const ROOKIE_PASS_DAYS = 10;

/** How many coupons it gives, one a day at most. */
export const ROOKIE_PASS_SETS = 7;

/** `bym.game_setting` key of the launch time (unix seconds). */
export const ROOKIE_LAUNCH_KEY = "rookie_pass_launch";

export type RookieReward = "coupon";

export const ROOKIE_PASS: PassConfig<RookieReward> = {
  eventId: ROOKIE_PASS_EVENT_ID,
  days: ROOKIE_PASS_DAYS,
  sets: ROOKIE_PASS_SETS,
  rewards: ["coupon"],
  launchKey: ROOKIE_LAUNCH_KEY,
};

/** What one claim gives: one free -1 h building speed-up. */
export const ROOKIE_REWARD: readonly EventReward[] = [{ kind: "speedup", item: "SP2", count: 1 }];

/** The slice of the main save the pass reads. */
export interface RookieSave extends OnboardingSave {
  /** Unix seconds the main yard was made. */
  createtime?: number | null;
}

/**
 * When the tutorial ended for a player the pass is for (unix seconds), or
 * null: an account from before `launch`, or a tutorial not ended (`pending`,
 * `active`) or never run (`legacy`).
 */
export const rookieEndedAt = (save: RookieSave | null | undefined, launch: number): number | null => {
  if (!save) return null;
  const made = Number(save.createtime);
  if (!Number.isFinite(made) || made < launch) return null;
  const { guide } = readOnboarding(save);
  if (guide.state !== "done" && guide.state !== "skipped") return null;
  return guide.endedAt ?? null;
};

/** The row's start for a tutorial ended at `endedAt`: 00:00 UTC of that day (day 1). */
export const rookieStartOf = (endedAt: number): number => passDayStart(endedAt);

/** What the client is told (`GET /bm/events` `rookiePass`, and a claim's report). */
export interface RookiePassStatus {
  /** 00:00 UTC of day 1 (unix seconds). */
  startsAt: number;
  /** 00:00 UTC after day 10. */
  endsAt: number;
  /** Days left counting today: 10 on day 1, 1 on day 10. */
  daysLeft: number;
  /** The pass's days (10). */
  days: number;
  /** Coupons in all (7). */
  sets: number;
  /** A coupon can be claimed now. */
  ready: boolean;
  /** Coupons left to claim of `sets`. */
  left: number;
  /** Today's coupon is claimed. */
  claimedToday: boolean;
  /** The next daily reset (unix seconds): when today's claim closes or the next opens. */
  nextDayAt: number;
  /** When each coupon was claimed (unix seconds). */
  claims: number[];
}

/**
 * The card's status, or null when there is none to show: no pass, the 10
 * days over, or all 7 claimed (owner: the card goes away then).
 */
export const rookieStatus = (state: PassState<RookieReward> | null, now: number): RookiePassStatus | null => {
  if (state === null) return null;
  const endsAt = passEnd(ROOKIE_PASS_DAYS, state.start);
  if (now < state.start || now >= endsAt) return null;
  const left = passLeft(ROOKIE_PASS, state, "coupon");
  if (left <= 0) return null;
  return {
    startsAt: passDayStart(state.start),
    endsAt,
    daysLeft: Math.max(1, Math.ceil((endsAt - now) / PASS_DAY)),
    days: ROOKIE_PASS_DAYS,
    sets: ROOKIE_PASS_SETS,
    ready: passReady(ROOKIE_PASS, state, "coupon", now),
    left,
    claimedToday: passUsedToday(state, "coupon", now),
    nextDayAt: nextUtcMidnight(now),
    claims: knownUses(state.uses.coupon),
  };
};

let current: PassStore<RookieReward> = sqlPassStore(ROOKIE_PASS);

/** The store the game uses; tests swap it ({@link useRookieStore}). */
export const rookieStore = (): PassStore<RookieReward> => current;

/** Swaps the store (tests); returns the one it replaced. */
export const useRookieStore = (store: PassStore<RookieReward>): PassStore<RookieReward> => {
  const previous = current;
  current = store;
  return previous;
};

/** A memory store for tests. */
export const memoryRookieStore = (launch: number | null = null) => memoryPassStore(ROOKIE_PASS, launch);

/**
 * The player's pass, writing its row the first time it is read after the
 * tutorial ended (day 1 being the day it ended). Null when the pass is not
 * for them. Throws on a database error; {@link readRookie} is the forgiving form.
 */
export const rookieState = async (
  em: EntityManager,
  userid: number,
  save: RookieSave | null | undefined,
  now: number
): Promise<PassState<RookieReward> | null> => {
  const store = rookieStore();
  const found = await store.read(em, userid);
  if (found) return found;
  const endedAt = rookieEndedAt(save, await store.launchTime(em, now));
  if (endedAt === null) return null;
  await store.start(em, userid, rookieStartOf(endedAt));
  return store.read(em, userid);
};

/** {@link rookieState}, or null when it cannot be read (logged): the page still opens. */
export const readRookie = async (
  em: EntityManager,
  userid: number,
  save: RookieSave | null | undefined,
  now: number
): Promise<PassState<RookieReward> | null> => {
  try {
    return await rookieState(em, userid, save, now);
  } catch (error) {
    logger.warn("Could not read the Rookie Pass for {userid}: {error}", { userid, error: String(error) });
    return null;
  }
};

/**
 * Fixes the launch time at server start, so every account made from then on
 * (and none before) gets the pass. Forgiving: the first read does the same.
 */
export const ensureRookieLaunch = async (em: EntityManager, now: number): Promise<void> => {
  try {
    await rookieStore().launchTime(em, now);
  } catch (error) {
    logger.warn("Could not fix the Rookie Pass launch time: {error}", { error: String(error) });
  }
};
