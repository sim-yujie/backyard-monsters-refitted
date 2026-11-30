/**
 * Frostmaw's frost raids' numbers (beta 10, owner 29 Nov 2026,
 * `services/raids/frostRaid.ts`). Kept here, with no imports, so the event
 * catalogue (`eventCatalogue.ts`) can read them.
 *
 * The window and the chance are the PRE-FILL of the stored events schedule
 * (`services/events/eventSchedule/`) and its fallback: the game reads the
 * frost raids' window and chance from the schedule's `frostmaw` runs.
 */

/** 19 Dec 2026 00:00 in Singapore (UTC+8), unix seconds: frost raids wake. */
export const FROST_RAIDS_START = Date.UTC(2026, 11, 18, 16, 0, 0) / 1000;
/** 2 Jan 2027 00:00 in Singapore, unix seconds: the first moment they sleep again. */
export const FROST_RAIDS_END = Date.UTC(2027, 0, 1, 16, 0, 0) / 1000;

/** Of every hundred wild raids in the window on a yard that may have one, this many are frost raids. */
export const FROST_RAID_PERCENT = 5;

/** A yard must be above this level for a frost raid (owner: "above level 40"). */
export const FROST_RAID_LEVEL_ABOVE = 40;

/** The level Krampus leads every frost raid at. */
export const FROST_CHAMPION_LEVEL = 6;
