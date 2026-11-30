import { Env } from "../../enums/Env.js";
import { gameSchedule } from "../events/eventSchedule/scheduleCache.js";
import type { FrostWindow } from "../events/eventSchedule/scheduleGame.js";
import {
  FROST_CHAMPION_LEVEL,
  FROST_RAID_LEVEL_ABOVE,
  FROST_RAID_PERCENT,
  FROST_RAIDS_END,
  FROST_RAIDS_START,
} from "../../game-data/events/frostRaids.js";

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

export { FROST_RAIDS_START, FROST_RAIDS_END, FROST_RAID_PERCENT, FROST_RAID_LEVEL_ABOVE, FROST_CHAMPION_LEVEL };

/**
 * The frost raids' window on at `now` (unix seconds), its end excluded, from
 * the stored events schedule's `frostmaw` runs (`services/events/eventSchedule/`,
 * since 30 Nov 2026: set on the owner's Events page, yearly; first set to
 * {@link FROST_RAIDS_START} to {@link FROST_RAIDS_END}), or null.
 */
export const frostWindowAt = (now: number, windows: readonly FrostWindow[] = gameSchedule().frost): FrostWindow | null =>
  windows.find((window) => now >= window.startsAt && now < window.endsAt) ?? null;

/** Whether frost raids are awake at `now` (unix seconds). */
export const frostRaidsAwake = (now: number, windows?: readonly FrostWindow[]): boolean => frostWindowAt(now, windows) !== null;

/** Of every hundred wild raids that may be one at `now`, how many are frost raids: the run's own chance. */
export const frostChanceAt = (now: number, windows?: readonly FrostWindow[]): number =>
  frostWindowAt(now, windows)?.chance ?? FROST_RAID_PERCENT;


/** Whether a yard at this player level may have a frost raid. */
export const frostLevelAllows = (level: number): boolean => level > FROST_RAID_LEVEL_ABOVE;

/** Krampus is champion type 6 (`wildChampions.ts`, G6). */
export const KRAMPUS_TYPE = 6;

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
