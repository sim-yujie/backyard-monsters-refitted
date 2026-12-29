/**
 * The limits on what the owner can give back to one player from the dashboard
 * (`services/repairs/`). One place for all of them; the server enforces them
 * and the page only shows them. "Per day" is any 24 hours, and counts every
 * Shiny gift too, also one given from the old dashboard.
 *
 * Where the numbers come from:
 * - Resources: the game's own most loot of one kind is 10,000,000
 *   (`outpostNotices.ts`); that is the day, and half of it one repair.
 *   Nothing ever goes above what the player's storage holds.
 * - Shiny: finishing the longest job there is (14 days) costs 983 Shiny. One
 *   repair covers about two and a half of those, a day about five.
 * - Monsters: housing space. A level 6 Housing holds 540, and a yard has at
 *   most four: one repair is two full ones, a day a whole full yard.
 */
export const REPAIR_LIMITS = {
  /** Of each resource. */
  resource: { once: 5_000_000, day: 10_000_000 },
  shiny: { once: 2_500, day: 5_000 },
  /** Housing space the monsters take. */
  monsterSpace: { once: 1_080, day: 2_160 },
} as const;

export const DAY_SECONDS = 86_400;

/** The longest reason (the owner's own record; the player never sees it). */
export const MAX_REPAIR_REASON = 200;
/** The longest note when a critical ticket is set to solved or not critical. */
export const MAX_CRITICAL_NOTE = 300;

/** A countdown may be this much longer than its step before it counts as stuck: a clock's jitter, never a real wait. */
export const COUNTDOWN_SLACK_SECONDS = 120;
