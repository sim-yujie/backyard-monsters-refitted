import { Env } from "../../enums/Env.js";
import { gameSchedule } from "../events/eventSchedule/scheduleCache.js";
import type { FrostWindow } from "../events/eventSchedule/scheduleGame.js";
import {
  FROST_AFTER_CHAIN_PERCENT,
  FROST_CHAIN_GAP_HOURS,
  FROST_CHAMPION_LEVEL,
} from "../../game-data/events/frostRaids.js";

/**
 * Frostmaw's frost raids (beta 10, owner 29 Nov 2026; the Christmas chain,
 * owner 8 Dec 2026, `docs/design/wild-raids.md` §12). A frost raid is a wild
 * raid whose army is the frost tribe's: only the eight monsters with a frost
 * look (`raidPlan.ts` `frostArmy`), every wave `frost` (`frost.ts`). It is
 * sized by a threat as ever, its prize and its loss are a wild raid's, and it
 * never moves the player's threat (`raidThreat.ts`).
 *
 * Frost raids come two ways, both only while the Frostmaw event runs:
 *
 * - The chain's steps 3-5 (`frostChain.ts`), opened by the yard's load: a
 *   mystery ("???", silhouettes); step 5 brings Krampus at level 6 and ends
 *   with the reveal.
 * - After a player's chain is done, {@link frostChanceAt}% of their wild
 *   raids, each led by Krampus at level 6, shown openly as Frostmaw's.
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

export { FROST_AFTER_CHAIN_PERCENT, FROST_CHAIN_GAP_HOURS, FROST_CHAMPION_LEVEL };

/**
 * The Frostmaw run on at `now` (unix seconds), its end excluded, from the
 * stored events schedule's `frostmaw` runs (`services/events/eventSchedule/`:
 * set on the owner's Events page; none until the owner schedules one), or null.
 */
export const frostWindowAt = (now: number, windows: readonly FrostWindow[] = gameSchedule().frost): FrostWindow | null =>
  windows.find((window) => now >= window.startsAt && now < window.endsAt) ?? null;

/** Whether the Frostmaw event runs at `now` (unix seconds). */
export const frostRaidsAwake = (now: number, windows?: readonly FrostWindow[]): boolean => frostWindowAt(now, windows) !== null;

/** After a player's chain, of every hundred of their wild raids at `now`, how many are Frostmaw's: the run's own chance. */
export const frostChanceAt = (now: number, windows?: readonly FrostWindow[]): number =>
  frostWindowAt(now, windows)?.chance ?? FROST_AFTER_CHAIN_PERCENT;

/** Krampus is champion type 6 (`wildChampions.ts`, G6). */
export const KRAMPUS_TYPE = 6;

/**
 * What the planner is told about frost for one raid: `roll` draws the
 * after-chain chance from the raid's seed; `force` makes it a frost raid
 * outright (the chain's steps, and the test hook, {@link frostForceAllowed}).
 * Absent: no frost raid, and no draw.
 */
export type FrostRoll = "roll" | "force";

/**
 * Whether this wild raid may be a frost raid: the player's chain is done
 * in the run on now ({@link frostWindowAt}), or the player's test flag is set
 * (`RaidSchedule.frostForce`).
 */
export const frostRollFor = (now: number, forced: boolean, chainDone: boolean, windows?: readonly FrostWindow[]): FrostRoll | undefined => {
  if (forced) return "force";
  return chainDone && frostRaidsAwake(now, windows) ? "roll" : undefined;
};

/**
 * The test hook's switch: the admin route that forces a player's next raid
 * to be a frost raid answers only on a local server or with
 * `FROST_RAID_TEST=1` set on the server. Off on live.
 */
export const frostForceAllowed = (env: NodeJS.ProcessEnv = process.env): boolean =>
  env.ENV === Env.LOCAL || env.FROST_RAID_TEST === "1";
