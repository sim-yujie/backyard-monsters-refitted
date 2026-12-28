import { maxHp } from "../../../game-rules/combat/stats.js";
import type { BuildingData } from "../../../types/BuildingData.js";
import { yardKindOf } from "../../yardplanner/costs.js";
import { healthLevelOf, repairRate } from "../repair.js";
import type { ClockBuilding, ClockRepair } from "./types.js";

/** Full health, by the ladder the battle and the repairs use; 0 for a type with none. */
export const fullHealth = (yardType: string | undefined, building: { readonly t: number }): number =>
  maxHp(Number(building.t), healthLevelOf(building as BuildingData), yardKindOf({ type: yardType })) || 0;

const rateOf = (yardType: string | undefined, building: { readonly t: number }): number =>
  repairRate(
    Number(building.t),
    healthLevelOf(building as BuildingData),
    fullHealth(yardType, building),
    yardKindOf({ type: yardType })
  );

/** A repair from health `h` at second `s`: whole points a second, done at the second it reaches full. */
export const repairFrom = (
  yardType: string | undefined,
  building: { readonly t: number },
  h: number,
  s: number
): ClockRepair => ({
  h,
  s,
  e: s + Math.max(0, Math.ceil((fullHealth(yardType, building) - h) / rateOf(yardType, building))),
});

/**
 * The second a stored repair flag heals from. `rE` is 1 for a repair that
 * heals from the row's own second, as ever; a building hit in a battle while
 * it was healing starts again from the battle's end, which is later than the
 * second its row is of, and then `rE` is that second itself.
 *
 * @param from - The second the row is of.
 */
export const healsFrom = (flag: unknown, from: number): number => {
  const second = Math.floor(Number(flag));
  return second > from && second <= from + LONGEST_BATTLE_SECONDS ? second : from;
};

/** More than any attack lasts, its landing's wait included: a flag further ahead than this is no second at all. */
const LONGEST_BATTLE_SECONDS = 60 * 60;

/** Health at second `at`, or undefined at full health. */
export const healthAt = (yardType: string | undefined, building: ClockBuilding, at: number): number | undefined => {
  const { repair } = building;
  if (!repair) return building.hp;
  if (at >= repair.e) return undefined;
  return repair.h + rateOf(yardType, building) * Math.max(0, at - repair.s);
};
