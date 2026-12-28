/**
 * Frostmaw's numbers (beta 10, owner 29 Nov 2026; the Christmas chain, owner
 * 8 Dec 2026, `services/raids/frostChain.ts`). Kept here, with no imports, so
 * the event catalogue (`eventCatalogue.ts`) can read them.
 *
 * The event has no dates in code (owner, 8 Dec 2026: off until the owner
 * schedules it on the Events page). The after-chain chance and the gap
 * between steps are the PRE-FILL of a new run on that page and the fallback
 * when a run does not say: the game reads them from the schedule's
 * `frostmaw` runs.
 */

/**
 * 19 Dec 2026 00:00 in Singapore (UTC+8), unix seconds: beta 10's frost
 * raids' first window, as the stored schedule was first seeded with it. Only
 * the migration that takes that untouched seed out again reads it
 * (`20261220_CreateFrostmawChain.ts`).
 */
export const FROST_RAIDS_START = Date.UTC(2026, 11, 18, 16, 0, 0) / 1000;
/** 2 Jan 2027 00:00 in Singapore, unix seconds: that window's end. */
export const FROST_RAIDS_END = Date.UTC(2027, 0, 1, 16, 0, 0) / 1000;

/** The chain's steps: storm, watcher, then three frost raids, the last led by Krampus. */
export const FROST_CHAIN_STEPS = 5;

/**
 * The player level a chain must start at (owner, 20 Dec 2026, desk
 * frostlvl1: "Cap Frostmaw to level 30 and above"): a player whose chain has
 * not started in the run gets none below it (no storm, no watcher, no frost
 * raids, no Krampus, and no pause on their wild raids); one already partway
 * carries on at any level. The level is the profile's (`playerLevelOf`).
 */
export const FROST_MIN_LEVEL = 30;

/** The step that brings Krampus and ends with the reveal: the last. */
export const FROST_KRAMPUS_STEP = FROST_CHAIN_STEPS;

/** Hours from one step to the next (owner, 8 Dec 2026: "23 h apart"), the run's pre-fill. */
export const FROST_CHAIN_GAP_HOURS = 23;

/**
 * The chain stops this many days before the run ends (owner, 28 Dec 2026):
 * five steps with four waits between them take about four days, and whoever
 * gets through them later has no time left for the Wasteland.
 */
export const FROST_CHAIN_LAST_DAYS = 4;

/**
 * Once a player's chain is done, of every hundred of their wild raids in the
 * run this many are Frostmaw's (owner, 8 Dec 2026: 50%), the run's pre-fill.
 */
export const FROST_AFTER_CHAIN_PERCENT = 50;

/** The level Krampus leads step 5 and every after-chain frost raid at. */
export const FROST_CHAMPION_LEVEL = 6;

/**
 * The winter trophy, once per player, for beating step 5 or a later frost
 * raid (90%+) or clearing the Ice Throne (owner, 22 Dec 2026): the
 * Krampus Skull Shrine (owner's pick, 8 Dec 2026, desk card frost-trophy),
 * this project's own decoration 237 (`revampDecorations.ts`), never sold.
 */
export const FROST_PRIZE_DECORATION = 237;
