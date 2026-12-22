import type { EntityManager } from "@mikro-orm/core";
import type { EntityManager as SqlEntityManager } from "@mikro-orm/postgresql";
import { helpDayOf } from "../friends/helpFacts.js";

/**
 * Good Neighbour and Yard Saint (beta 13) count at most this many helps to
 * one friend in one UTC day, so two friends cannot trade tiny jobs all day.
 * It is what one Help all can give (`HELP_ALL_MAX_TARGETS`), so an ordinary
 * visit counts in full. The help itself is never refused. The migration
 * `20270120_CreateAchievementPast.ts` counted the past by the same rule.
 */
export const HELPS_COUNTED_PER_FRIEND_DAY = 10;

/** How many of `landed` new helps count, `before` having been given to this friend today. */
export const helpsCounted = (before: number, landed: number): number =>
  Math.max(0, Math.min(HELPS_COUNTED_PER_FRIEND_DAY, before + landed) - Math.min(HELPS_COUNTED_PER_FRIEND_DAY, before));

/** Helps `helper` has given `owner` this UTC day: the helper's rows of the day, by index. */
export const helpsToFriendToday = async (em: EntityManager, helper: number, owner: number, now: number): Promise<number> => {
  const [row] = await (em as SqlEntityManager).execute<{ n: number | string }[]>(
    `SELECT count(*)::int AS n FROM bym.friend_help WHERE helper_userid = ? AND help_day = ?::date AND owner_userid = ?`,
    [helper, helpDayOf(now), owner]
  );
  return Number(row?.n ?? 0);
};
