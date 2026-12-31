import { afterEach, describe, expect, test } from "bun:test";
import { setClockSwitches } from "../../../testing/clockSwitches.js";
import type { BuildingData, BuildingHealthData } from "../../../types/BuildingData.js";
import { hasObservatory } from "../../alliance/joinGate.js";
import { finishEndedTimers } from "../../base/advanceBuildingTimers.js";
import { outpostWorkerAt } from "../../maproom/v2/idleWorkers.js";
import { catchUpArmyRow } from "../armies.js";
import { catchUpYard, type CatchUpSave } from "../catchUp.js";
import { flingerLevelAt, secondsUntilFlingerLevelChanges } from "../derivedLevels.js";
import { housingCapacityNow } from "../housing.js";
import { buildingsNow, visitedRow } from "../yardNow.js";
import { yardAsOf } from "./asOf.js";
import { fromLegacy } from "./legacy.js";

/**
 * The readers that forget what has ended since a row was written, each with
 * its switch off (the fault, still there) and on (`docs/design/yard-clock.md`
 * §6, W2 and W4-W9). The faults go with the switches.
 */

const T0 = 1_800_000_000;
const HOUR = 3_600;
const NOW = T0 + 10 * HOUR;

let restore = () => {};
afterEach(() => restore());
/** Exactly these switches on, until the test ends or the next call. */
const switches = (...on: Parameters<typeof setClockSwitches>) => {
  restore();
  restore = setClockSwitches(...on);
};

/** An outpost last written at T0, holding one building. */
const outpost = (building: Partial<BuildingData>, health: BuildingHealthData = {}) => ({
  type: "outpost",
  savetime: T0,
  buildingdata: { "7": { id: 7, x: 0, y: 0, l: 1, ...building } as BuildingData },
  buildinghealthdata: health,
  storedata: {},
  resources: {},
  points: "0",
});

const right = (row: ReturnType<typeof outpost>) => yardAsOf(fromLegacy(row, NOW), NOW).yard.buildings["7"]!;

describe("readers that forget the repairs", () => {
  /** Damaged, its repair started at T0, with an hour of its job to go: over by NOW. */
  const mending = (t: number) => outpost({ t, cU: HOUR, hp: 1, rE: 1 }, { "7": 1 });

  test("W4: the map's busy worker never ends", () => {
    const row = mending(20);
    expect(right(row).job).toBeUndefined();
    switches();
    expect(outpostWorkerAt(row, NOW)).toEqual({ busy: true, finishAt: null });
    switches("map");
    expect(outpostWorkerAt(row, NOW).busy).toBe(false);
    // While the repair runs, the map knows when the job behind it will end.
    const soon = outpostWorkerAt(row, T0 + 1) as { busy: boolean; finishAt: number };
    expect(soon.busy).toBe(true);
    expect(soon.finishAt).toBeGreaterThan(T0 + HOUR);
    expect(outpostWorkerAt(row, soon.finishAt).busy).toBe(false);
  });

  test("W5: the fog and the attack range keep the Flinger's old level", () => {
    const row = mending(5);
    expect(right(row).l).toBe(2);
    switches();
    expect(flingerLevelAt(row, NOW)).toBe(1);
    switches("map");
    expect(flingerLevelAt(row, NOW)).toBe(2);
    const wait = secondsUntilFlingerLevelChanges(row, T0, 1, NOW)!;
    expect(wait).toBeGreaterThan(HOUR);
    expect(flingerLevelAt(row, T0 + wait - 1)).toBe(1);
    expect(flingerLevelAt(row, T0 + wait)).toBe(2);
  });

  test("W6, right since patch 13.9: Housing counts as it will once the yard is opened", () => {
    const row = mending(15);
    expect(right(row).l).toBe(2);
    const repaired = structuredClone(row) as CatchUpSave;
    catchUpYard(repaired, NOW);
    switches();
    const room = housingCapacityNow(repaired, false, NOW);
    expect(room).toBeGreaterThan(0);
    expect(housingCapacityNow(row, false, NOW)).toBe(room);
    switches("map");
    expect(housingCapacityNow(row, false, NOW)).toBe(room);
  });

  test("W7, right since patch 13.9: a repaired Hatchery hatches for the map, an attack and a transfer too, and nothing written is lost", () => {
    const queued = () => ({
      ...outpost({ t: 13, hp: 1, rE: 1 }, { "7": 1 }),
      monsters: { housed: {}, h: [["C1", 5]], hid: [7], hstage: [0], hcc: [], saved: T0 } as Record<string, unknown>,
    });
    const row = queued();
    row.buildingdata = { ...row.buildingdata, "8": { id: 8, t: 15, x: 0, y: 0, l: 5 } } as never;
    const housedOf = (monsters: unknown) => (monsters as { housed: Record<string, number> }).housed.C1 ?? 0;
    const opened = structuredClone(row) as unknown as CatchUpSave;
    catchUpYard(opened, NOW);
    expect(housedOf(opened.monsters)).toBeGreaterThan(0);

    /** The army written at NOW, as an attack or a transfer does, and then the owner's own load a second later. */
    const writtenThenOpened = () => {
      const written = structuredClone(row);
      written.monsters = catchUpArmyRow(written as never, null, NOW).monsters as never;
      const read = housedOf(written.monsters);
      catchUpYard(written as unknown as CatchUpSave, NOW + 1);
      return [read, housedOf(written.monsters)];
    };
    switches();
    expect(writtenThenOpened()).toEqual([housedOf(opened.monsters), housedOf(opened.monsters)]);
    switches("map");
    expect(writtenThenOpened()).toEqual([housedOf(opened.monsters), housedOf(opened.monsters)]);
  });

  test("W8: a visitor sees the tower damaged and unfinished", () => {
    const row = mending(20);
    expect(finishEndedTimers(row.buildingdata, row.buildinghealthdata, NOW - T0)["7"]).toMatchObject({ l: 1, cU: HOUR, hp: 1 });
    const seen = visitedRow(row, NOW);
    expect(seen.buildingdata["7"]).toEqual({ id: 7, x: 0, y: 0, l: 2, t: 20 } as never);
    expect(seen.buildinghealthdata).toEqual({});
  });
});

test("W2: an upgrade the old attack start finishes on an outpost pays no points", () => {
  const opened = outpost({ t: 20, cU: HOUR });
  catchUpYard(opened as unknown as CatchUpSave, NOW);
  expect(Number(opened.points)).toBeGreaterThan(0);

  // What `catchUpArmiesForAttack` writes with the switch off, and the owner's next load after it.
  // With it on the whole catch-up runs instead (`armies.test.ts`).
  const attacked = outpost({ t: 20, cU: HOUR });
  attacked.buildingdata = finishEndedTimers(attacked.buildingdata, attacked.buildinghealthdata, NOW - T0) as never;
  catchUpYard(attacked as unknown as CatchUpSave, NOW);
  expect(attacked.buildingdata["7"].l).toBe(2);
  expect(attacked.points).toBe("0");
});

test("W9: an Observatory finished since the last write does not count for joining an alliance", () => {
  const row = { ...outpost({ t: 150, cB: HOUR }), type: "main" };
  expect(right(row).job).toBeUndefined();
  switches();
  expect(hasObservatory(buildingsNow(row, NOW) as never)).toBe(false);
  switches("visits");
  expect(hasObservatory(buildingsNow(row, NOW) as never)).toBe(true);
  expect(hasObservatory(buildingsNow(row, T0 + HOUR - 1) as never)).toBe(false);
});
