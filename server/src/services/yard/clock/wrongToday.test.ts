import { describe, expect, test } from "bun:test";
import type { BuildingData, BuildingHealthData } from "../../../types/BuildingData.js";
import { hasObservatory } from "../../alliance/joinGate.js";
import { finishEndedTimers } from "../../base/advanceBuildingTimers.js";
import { outpostWorkerAt } from "../../maproom/v2/idleWorkers.js";
import { catchUpArmyRow } from "../armies.js";
import { catchUpYard, type CatchUpSave } from "../catchUp.js";
import { flingerLevelAt } from "../derivedLevels.js";
import { housingCapacityNow } from "../housing.js";
import { yardAsOf } from "./asOf.js";
import { fromLegacy } from "./legacy.js";

/**
 * Readers that are wrong today, each beside the right answer
 * (`docs/design/yard-clock.md` §6, W2 and W4-W9). These pin the fault: the
 * step that moves a reader onto the clock turns its test round.
 */

const T0 = 1_800_000_000;
const HOUR = 3_600;
const NOW = T0 + 10 * HOUR;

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
    expect(outpostWorkerAt(row, NOW)).toEqual({ busy: true, finishAt: null });
  });

  test("W5: the fog and the attack range keep the Flinger's old level", () => {
    const row = mending(5);
    expect(right(row).l).toBe(2);
    expect(flingerLevelAt(row, NOW)).toBe(1);
  });

  test("W6, right since patch 13.9: Housing counts as it will once the yard is opened", () => {
    const row = mending(15);
    expect(right(row).l).toBe(2);
    const repaired = structuredClone(row) as CatchUpSave;
    catchUpYard(repaired, NOW);
    expect(housingCapacityNow(repaired, false, NOW)).toBeGreaterThan(0);
    expect(housingCapacityNow(row, false, NOW)).toBe(housingCapacityNow(repaired, false, NOW));
  });

  test("W7, right since patch 13.9: a repaired Hatchery hatches for the map, an attack and a transfer too", () => {
    const queued = () => ({
      ...outpost({ t: 13, hp: 1, rE: 1 }, { "7": 1 }),
      monsters: { housed: {}, h: [["C1", 5]], hid: [7], hstage: [0], hcc: [], saved: T0 } as Record<string, unknown>,
    });
    const row = queued();
    row.buildingdata = { ...row.buildingdata, "8": { id: 8, t: 15, x: 0, y: 0, l: 5 } } as never;
    const opened = structuredClone(row) as unknown as CatchUpSave;
    catchUpYard(opened, NOW);
    const read = catchUpArmyRow(row as never, null, NOW).monsters;
    expect((opened.monsters as { housed: Record<string, number> }).housed.C1).toBeGreaterThan(0);
    expect((read as { housed: Record<string, number> }).housed).toEqual((opened.monsters as { housed: Record<string, number> }).housed);
  });

  test("W8: a visitor sees the tower damaged and unfinished", () => {
    const row = mending(20);
    expect(finishEndedTimers(row.buildingdata, row.buildinghealthdata, NOW - T0)["7"]).toMatchObject({ l: 1, cU: HOUR, hp: 1 });
    expect(right(row)).toMatchObject({ l: 2 });
    expect(right(row).hp).toBeUndefined();
  });
});

test("W2: an upgrade an attack's start finishes on an outpost pays no points", () => {
  const opened = outpost({ t: 20, cU: HOUR });
  catchUpYard(opened as unknown as CatchUpSave, NOW);
  expect(Number(opened.points)).toBeGreaterThan(0);

  // What `catchUpArmiesForAttack` writes, and the owner's next load after it.
  const attacked = outpost({ t: 20, cU: HOUR });
  attacked.buildingdata = finishEndedTimers(attacked.buildingdata, attacked.buildinghealthdata, NOW - T0) as never;
  catchUpYard(attacked as unknown as CatchUpSave, NOW);
  expect(attacked.buildingdata["7"].l).toBe(2);
  expect(attacked.points).toBe("0");
});

test("W9: an Observatory finished since the last write does not count for joining an alliance", () => {
  const row = outpost({ t: 150, cB: HOUR });
  expect(right({ ...row, type: "main" }).job).toBeUndefined();
  expect(hasObservatory(row.buildingdata as never)).toBe(false);
});
