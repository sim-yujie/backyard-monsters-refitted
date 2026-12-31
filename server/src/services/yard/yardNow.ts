import { yardClockConfig } from "../../config/YardClockConfig.js";
import type { BuildingDataMap, BuildingHealthData } from "../../types/BuildingData.js";
import { getCurrentDateTime } from "../../utils/getCurrentDateTime.js";
import { attackHeldUntil, type RecordedAttackStart } from "../base/attackWindow.js";
import { readingMoment, yardAsOf, type YardAsOf } from "./clock/asOf.js";
import { endedInPlace, fromLegacy, isStill, toLegacy } from "./clock/legacy.js";
import { fromStored, trustedClock } from "./clock/stored.js";
import type { ClockYard, LegacyYard } from "./clock/types.js";

/**
 * How the game reads a stored yard it does not write (steps 3 and 4 of
 * `docs/design/yard-clock.md`): as of now, whoever wrote it last and
 * whenever that was. Nothing here changes the row or pays for what ended;
 * the owner's next catch-up does.
 */

/** A row, or the slice of one, with what the clock needs. The more is missing, the older the way it is read. */
export interface TimedRow extends LegacyYard {
  /** The stored clock (step 4). */
  yardclock?: unknown;
  /** With `attacks`: a yard under attack is read as of the attack's start. */
  attackid?: number | null;
  attacks?: readonly RecordedAttackStart[] | null;
}

/** The second the attack running on the row is over at the latest, or null; until then its timers stand still. */
export const heldUntil = (row: TimedRow, now: number): number | null =>
  attackStart(row, now) === null ? null : attackHeldUntil(row.attacks!.at(-1)!);

/** The start of the attack running on the row at `now`, or null. */
const attackStart = (row: TimedRow, now: number): number | null => {
  const last = row.attackid ? row.attacks?.at(-1) : undefined;
  return last && now < attackHeldUntil(last) ? Number(last.asof ?? last.starttime) : null;
};

/** The second a row is read at: now, or the start of the attack running on it. */
export const readingSecond = (row: TimedRow, now: number): number => readingMoment(now, attackStart(row, now));

/** The row's clock: the stored one when it is switched on and this code wrote it, else worked out from the old fields. */
export const clockYardOf = (row: TimedRow, now: number): ClockYard => {
  const stored = yardClockConfig.store ? trustedClock(row.yardclock) : null;
  return stored ? fromStored(row, stored) : fromLegacy(row, now);
};

/** The yard as of now ({@link readingSecond}), what has ended since it was written, and what ends next. */
export const yardNow = (row: TimedRow, now: number): YardAsOf => yardAsOf(clockYardOf(row, now), readingSecond(row, now));

/** Buildings and health in the old fields, and the `savetime` they count from. */
export interface SettledRow {
  buildingdata: BuildingDataMap;
  buildinghealthdata: BuildingHealthData;
  savetime: number;
}

/** The yard as of now in the old fields, for code that reads those: finished jobs done, repairs healed. */
export const settledRow = (row: TimedRow, now: number): SettledRow => {
  const at = readingSecond(row, now);
  if (isStill(row)) return { buildingdata: row.buildingdata ?? {}, buildinghealthdata: {}, savetime: at };
  return toLegacy(clockYardOf(row, now), at);
};

/** The yard for someone who only looks at it ({@link endedInPlace}): `savetime` stays the row's. */
export const visitedRow = (row: TimedRow, now: number): Omit<SettledRow, "savetime"> =>
  endedInPlace(row, clockYardOf(row, now), readingSecond(row, now));

/**
 * The buildings a small reader (a level, a price, a gate) goes by: as of now
 * while `YARD_CLOCK_VISITS` is on, else as last written.
 */
export const buildingsNow = <Row extends TimedRow>(row: Row, now: number = getCurrentDateTime()): Row["buildingdata"] =>
  yardClockConfig.visits && row.buildingdata ? settledRow(row, now).buildingdata : row.buildingdata;
