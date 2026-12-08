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

/** The step that brings Krampus and ends with the reveal: the last. */
export const FROST_KRAMPUS_STEP = FROST_CHAIN_STEPS;

/** Hours from one step to the next (owner, 8 Dec 2026: "23 h apart"), the run's pre-fill. */
export const FROST_CHAIN_GAP_HOURS = 23;

/**
 * Once a player's chain is done, of every hundred of their wild raids in the
 * run this many are Frostmaw's (owner, 8 Dec 2026: 50%), the run's pre-fill.
 */
export const FROST_AFTER_CHAIN_PERCENT = 50;

/** The level Krampus leads step 5 and every after-chain frost raid at. */
export const FROST_CHAMPION_LEVEL = 6;

/**
 * The step-5 trophy candidates (helper frost-chain-art, desk card
 * frost-trophy), this project's own decorations 237-240
 * (`revampDecorations.ts`), never sold. The owner picks one in game (a local
 * server's `?frosttrophy=` picker, `raid/dev/frostchain { trophy }`); the
 * others are then taken out.
 */
export const FROST_TROPHIES = { chain: 237, bell: 238, shrine: 239, horns: 240 } as const;

/**
 * The winter decoration beating step 5 (90%+) pays, once per player: Krampus
 * Horns until the owner picks (set this to the pick's type then).
 */
export const FROST_PRIZE_DECORATION: number = FROST_TROPHIES.horns;
