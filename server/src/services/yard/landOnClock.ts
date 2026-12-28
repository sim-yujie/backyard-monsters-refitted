import { yardClockConfig } from "../../config/YardClockConfig.js";
import { BaseType } from "../../enums/Base.js";
import { isMR3Structure } from "../maproom/v3/utils/isMR3Structure.js";
import type { BuildingDataMap, BuildingHealthData } from "../../types/BuildingData.js";
import { afterAttack } from "./clock/changes.js";
import { fullHealth } from "./clock/health.js";
import { fromLegacy, toLegacy, withMoreTime } from "./clock/legacy.js";

/**
 * An attack's or a raid's mark on a yard's timers (`YARD_CLOCK_ATTACKS`,
 * `docs/design/yard-clock.md` §4), one rule for every kind of yard.
 */

/** The row the attack lands on, its timers as they stand now. */
export interface AttackedRow {
  type?: string;
  /** Without the traps that fired. */
  buildingdata?: BuildingDataMap | null;
  /** Health as it was before the battle. */
  buildinghealthdata?: BuildingHealthData | null;
  savetime?: number | null;
}

/**
 * Whether an attack that starts now on this row goes by the clock: a player's
 * main yard or outpost, while `YARD_CLOCK_ATTACKS` is on. Never a camp, whose
 * `savetime` is the moment its 12 hours to regrow count from, nor a Map Room 3
 * structure. How it lands is asked of the row ({@link settledFor}).
 */
export const landsOnClock = (row: { type?: string | null; wmid?: number | null }): boolean =>
  yardClockConfig.attacks &&
  (row.type === BaseType.MAIN || row.type === BaseType.OUTPOST) &&
  !isMR3Structure(Number(row.wmid));

/**
 * The second the yard was brought up to for the attack now on it
 * (`settleAndClaim.ts`), or null when that attack started the old way and
 * lands the old way. The row says so itself: the switch may have been turned
 * since.
 */
export const settledFor = (row: { attacks?: readonly { asof?: number }[] | null }): number | null => {
  const asof = Number(row.attacks?.at(-1)?.asof);
  return Number.isFinite(asof) && asof > 0 ? asof : null;
};

/**
 * The yard's columns after an attack: a building that was hit keeps the time
 * it had left when the attack started, one that was not hit loses nothing.
 *
 * Nothing is ever finished here, so there is nothing to pay: the columns stay
 * as of `asof`, the second the yard was settled at when the attack took it,
 * and the owner's next catch-up runs on from there, the harvest of those
 * minutes included, paying each job at the second it ends. A repair that was
 * hit starts again from the battle's end and carries that second itself
 * (`healsFrom`).
 *
 * The caller has checked that the row still is of that second: the attack
 * holds the yard until it lands (`attackHold.ts`).
 *
 * @param asof - The second the yard was settled at for the attack ({@link settledFor}).
 * @param fought - Seconds the battle ran.
 * @param health - `buildinghealthdata` as the battle left it.
 * @param now - The landing, which the battle ended no later than.
 */
export const yardAfterAttack = (
  row: AttackedRow,
  { asof, fought, health, now }: { asof: number; fought: number; health: BuildingHealthData; now: number }
): { buildingdata: BuildingDataMap; buildinghealthdata: BuildingHealthData; savetime: number } => {
  const over = Math.max(asof, Math.min(now, asof + Math.max(0, Math.ceil(fought))));
  return toLegacy(afterAttack(fromLegacy({ ...row, savetime: asof }, now), { start: asof, over, health }).yard, asof);
};

/**
 * Before the catch-up a wild monster raid's landing runs: every building the
 * raid hit keeps, through that catch-up, the time its job had left when the
 * yard was frozen for the fight. The raid's own landing then writes its health.
 *
 * @param health - The health the raid left.
 * @param asof - The second the yard was frozen at (`OpenRaid.asof`); without
 *   one the raid began the old way and lands the old way.
 */
export const holdHitJobs = (row: AttackedRow, health: BuildingHealthData, asof: number | undefined, now: number): void => {
  if (!asof || !row.buildingdata) return;
  const passed = now - asof;
  if (passed <= 0) return;
  row.buildingdata = withMoreTime(row, passed, (building, id) => {
    const after = health[id];
    return after !== undefined && after < fullHealth(row.type, building);
  });
};
