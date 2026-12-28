import { yardClockConfig } from "../../config/YardClockConfig.js";
import { BaseType } from "../../enums/Base.js";
import { isMR3Structure } from "../maproom/v3/utils/isMR3Structure.js";
import type { BuildingDataMap, BuildingHealthData } from "../../types/BuildingData.js";
import { afterAttack } from "./clock/changes.js";
import { fullHealth } from "./clock/health.js";
import { clockStart, fromLegacy, toLegacy, withMoreTime } from "./clock/legacy.js";

/**
 * An attack's or a raid's mark on a yard's timers (`YARD_CLOCK_ATTACKS`,
 * `docs/design/yard-clock.md` §4), one rule for every kind of yard.
 */

/** A defender is caught up as its attack starts; a row written this long before still counts as that. */
const START_SPARE_SECONDS = 60;

/** The row as the battle found it, its timers untouched since the attack's start. */
export interface AttackedRow {
  type?: string;
  /** Without the traps that fired. */
  buildingdata?: BuildingDataMap | null;
  /** Health as it was before the battle. */
  buildinghealthdata?: BuildingHealthData | null;
  savetime?: number | null;
}

/**
 * Whether an attack on this row lands by the clock: a player's main yard or
 * outpost, while `YARD_CLOCK_ATTACKS` is on. Never a camp, whose `savetime`
 * is the moment its 12 hours to regrow count from, nor a Map Room 3 structure.
 */
export const landsOnClock = (row: { type?: string | null; wmid?: number | null }): boolean =>
  yardClockConfig.attacks &&
  (row.type === BaseType.MAIN || row.type === BaseType.OUTPOST) &&
  !isMR3Structure(Number(row.wmid));

/**
 * The second the battle was fought as of: the moment the row was caught up
 * for it, which is a second or two before the attack is recorded. A row that
 * was not caught up then is taken at the recorded start.
 */
export const foughtAsOf = (savetime: unknown, startedAt: number): number => {
  const saved = Number(savetime);
  return saved < startedAt && saved >= startedAt - START_SPARE_SECONDS ? saved : startedAt;
};

/**
 * The yard's columns after an attack: a building that was hit keeps the time
 * it had left when the attack started, one that was not hit loses nothing.
 *
 * Nothing is ever finished here, so there is nothing to pay: the columns are
 * as of the attack's start, and the owner's next catch-up runs on from there,
 * the harvest of those minutes included. Only a repair that was hit has to
 * start again from the battle's end; then they are as of that end, or of the
 * second before anything on the yard ended, if that is earlier.
 *
 * @param startedAt - The attack's recorded start.
 * @param fought - Seconds the battle ran.
 * @param health - `buildinghealthdata` as the battle left it.
 * @param now - The landing, which the result is never later than.
 */
export const yardAfterAttack = (
  row: AttackedRow,
  { startedAt, fought, health, now }: { startedAt: number; fought: number; health: BuildingHealthData; now: number }
): { buildingdata: BuildingDataMap; buildinghealthdata: BuildingHealthData; savetime: number } => {
  const start = Math.min(foughtAsOf(row.savetime, startedAt), now);
  const over = Math.min(now, start + Math.max(0, Math.ceil(fought)));
  const { yard, next } = afterAttack(fromLegacy(row, start), { start, over, health });
  const mending = Object.values(yard.buildings).some((building) => building?.repair && building.repair.s > start);
  if (!mending) return toLegacy(yard, start);
  return toLegacy(yard, next !== null && next <= over ? next - 1 : over);
};

/**
 * Before the catch-up a wild monster raid's landing runs: every building the
 * raid hit keeps, through that catch-up, the time its job had left when the
 * yard was frozen for the fight. The raid's own landing then writes its health.
 *
 * @param health - The health the raid left.
 */
export const holdHitJobs = (row: AttackedRow, health: BuildingHealthData, now: number): void => {
  if (!yardClockConfig.attacks || !row.buildingdata) return;
  const passed = now - clockStart(row, now);
  if (passed <= 0) return;
  row.buildingdata = withMoreTime(row, passed, (building, id) => {
    const after = health[id];
    return after !== undefined && after < fullHealth(row.type, building);
  });
};
