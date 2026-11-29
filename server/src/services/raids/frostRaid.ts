import { Env } from "../../enums/Env.js";

/**
 * Frostmaw's frost raids (beta 10, owner 29 Nov 2026, `docs/design/wild-raids.md`
 * "Frost raids"): for a short window over Christmas, some wild raids on yards
 * above level 40 are frost raids. One is the same wild raid, sized by the
 * player's threat as ever, but its army is the frost tribe's (every wave
 * `frost`, `frost.ts`) and Krampus leads it at level 6. It warns as a mystery
 * ("???", silhouettes) until the player has met Frostmaw once; after the
 * fight a reveal names him. Its prize is a wild raid's, its loss a wild
 * raid's, and it never moves the player's threat (`raidThreat.ts`).
 *
 * The planner (`raidPlan.ts`) stays pure: the ping (`raidFlow.ts`) decides
 * whether this raid may roll ({@link frostRollFor}) and passes that in.
 */

/**
 * The frost raid's tribe on the wire and in `recent` (the web's
 * `raidTribe("Frost")`). Not a `Tribe`: those four plan armies, camps and
 * Map Room 2 layouts; a frost raid's army is planned as one of them
 * (`RaidPlan.armyTribe`).
 */
export const FROST_TRIBE = "Frost";
export type FrostTribe = typeof FROST_TRIBE;

/** 19 Dec 2026 00:00 in Singapore (UTC+8), unix seconds: frost raids wake. */
export const FROST_RAIDS_START = Date.UTC(2026, 11, 18, 16, 0, 0) / 1000;
/** 2 Jan 2027 00:00 in Singapore, unix seconds: the first moment they sleep again. */
export const FROST_RAIDS_END = Date.UTC(2027, 0, 1, 16, 0, 0) / 1000;

/** Whether frost raids are awake at `now` (unix seconds): the window, its end excluded. */
export const frostRaidsAwake = (now: number): boolean => now >= FROST_RAIDS_START && now < FROST_RAIDS_END;

/** Of every hundred wild raids in the window on a yard that may have one, this many are frost raids. */
export const FROST_RAID_PERCENT = 5;

/** A yard must be above this level for a frost raid (owner: "above level 40"). */
export const FROST_RAID_LEVEL_ABOVE = 40;

/** Whether a yard at this player level may have a frost raid. */
export const frostLevelAllows = (level: number): boolean => level > FROST_RAID_LEVEL_ABOVE;

/** Krampus is champion type 6 (`wildChampions.ts`, G6). */
export const KRAMPUS_TYPE = 6;
/** The level Krampus leads every frost raid at. */
export const FROST_CHAMPION_LEVEL = 6;

/**
 * What the planner is told about frost for one raid: `roll` draws the 5%
 * from the raid's seed; `force` makes it a frost raid outright (the test
 * hook, {@link frostForceAllowed}). Absent: no frost raid, and no draw.
 */
export type FrostRoll = "roll" | "force";

/**
 * Whether this raid may be a frost raid: a yard above level 40, and the
 * window awake or the player's test flag set (`RaidSchedule.frostForce`).
 */
export const frostRollFor = (level: number, now: number, forced: boolean): FrostRoll | undefined => {
  if (!frostLevelAllows(level)) return undefined;
  if (forced) return "force";
  return frostRaidsAwake(now) ? "roll" : undefined;
};

/**
 * The test hook's switch: the admin route that forces a player's next raid
 * to be a frost raid (and clears their "met Frostmaw") answers only on a
 * local server or with `FROST_RAID_TEST=1` set on the server. Off on live.
 */
export const frostForceAllowed = (env: NodeJS.ProcessEnv = process.env): boolean =>
  env.ENV === Env.LOCAL || env.FROST_RAID_TEST === "1";
