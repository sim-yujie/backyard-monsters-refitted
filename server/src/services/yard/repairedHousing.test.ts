import { describe, expect, test } from "bun:test";
import type { BuildingData, BuildingDataMap, BuildingHealthData } from "../../types/BuildingData.js";
import { maxHp } from "../../game-rules/combat/stats.js";
import { catchUpArmyRow } from "./armies.js";
import { catchUpYard, type CatchUpSave } from "./catchUp.js";
import { housingCapacityNow } from "./housing.js";
import { repairRate } from "./repair.js";

/**
 * Bug report 139 (patch 13.9): an outpost wrecked in an attack, its repairs
 * long over but nobody having opened it, read "No room" on the map. The
 * stored row still has every Housing at 0 health, so whoever measures it has
 * to replay the repairs as the owner's next load will.
 */

const T0 = 1_800_000_000;
const HOUR = 3_600;
const DAY = 24 * HOUR;

type Row = CatchUpSave & { monsters: { housed: Record<string, number>; [key: string]: unknown } };

/** An outpost as an attack at T0 left it: `buildings`, at the health given. */
const wrecked = (
  buildings: Record<string, Partial<BuildingData>>,
  health: BuildingHealthData,
  monsters: object = {}
): Row =>
  ({
    type: "outpost",
    savetime: T0,
    buildingdata: Object.fromEntries(
      Object.entries(buildings).map(([id, one]) => [id, { id: Number(id), X: 0, Y: 0, l: 1, ...one }])
    ) as unknown as BuildingDataMap,
    buildinghealthdata: health,
    storedata: {},
    resources: {},
    points: "0",
    monsters: { housed: {}, saved: T0, ...monsters },
  }) as unknown as Row;

/** One level-6 Housing (540 room) at 0 health, its repair running since T0. */
const housing = (over: Partial<BuildingData> = {}) => wrecked({ "1": { t: 15, l: 6, hp: 0, rE: 1, ...over } }, { "1": 0 });

const opened = (row: Row, now: number): Row => {
  const copy = structuredClone(row);
  catchUpYard(copy, now);
  return copy;
};

/** Monsters put in at `now`, written as a transfer writes them: caught up, then the roster set. */
const movedIn = (row: Row, housed: Record<string, number>, now: number): Row => {
  const { monsters } = catchUpArmyRow(row as never, null, now);
  return { ...structuredClone(row), monsters: { ...monsters, housed } } as Row;
};

describe("Housing whose repair ended while the yard was closed", () => {
  test("has its room, the same as once the owner opens the yard", () => {
    const row = housing();
    expect(housingCapacityNow(row, false, T0 + 3 * DAY)).toBe(540);
    expect(housingCapacityNow(opened(row, T0 + 3 * DAY), false, T0 + 3 * DAY)).toBe(540);
    expect(catchUpArmyRow(row as never, null, T0 + 3 * DAY).monsters?.space).toBe(540);
  });

  test("a repair still running counts from the health it has reached: above 10", () => {
    const row = housing();
    const rate = repairRate(15, 6, maxHp(15, 6, "outpost"), "main");
    const above = Math.floor(10 / rate) + 1;
    expect(housingCapacityNow(row, false, T0)).toBe(0);
    expect(housingCapacityNow(row, false, T0 + above - 1)).toBe(0);
    expect(housingCapacityNow(row, false, T0 + above)).toBe(540);
  });

  test("damage nobody is repairing stays: a fallen Housing has no room", () => {
    const row = housing({ rE: undefined });
    expect(housingCapacityNow(row, false, T0 + 3 * DAY)).toBe(0);
  });

  test("an upgrade paused behind the repair counts at the old level until it is done", () => {
    const row = housing({ l: 5, cU: 2 * HOUR });
    expect(housingCapacityNow(row, false, T0 + 2 * HOUR)).toBe(450);
    expect(housingCapacityNow(row, false, T0 + 4 * HOUR)).toBe(540);
  });

  test("the stored row is not changed", () => {
    const row = housing();
    const before = structuredClone(row);
    housingCapacityNow(row, false, T0 + DAY);
    catchUpArmyRow(row as never, null, T0 + DAY);
    expect(row).toEqual(before);
  });
});

describe("monsters moved into such an outpost", () => {
  // 540 room exactly: 54 Pokeys at Academy level 1.
  const full = { C1: 54 };
  const now = T0 + 3 * DAY;

  test("are still there on the map, for the next move and once the owner opens it", () => {
    const row = movedIn(housing(), full, now);
    for (const later of [now, now + 1, now + HOUR, now + 40 * DAY]) {
      expect(catchUpArmyRow(row as never, null, later).monsters?.housed).toEqual(full);
      expect(opened(row, later).monsters.housed).toEqual(full);
    }
  });

  test("are not culled while the repair is still running", () => {
    const row = movedIn(housing(), full, T0 + 60);
    expect(catchUpArmyRow(row as never, null, T0 + 61).monsters?.housed).toEqual(full);
    expect(opened(row, T0 + 61).monsters.housed).toEqual(full);
  });

  test("do not cost the outpost what its repaired Hatchery has hatched", () => {
    const row = wrecked(
      { "1": { t: 15, l: 6, hp: 0, rE: 1 }, "2": { t: 13, l: 3, hp: 0, rE: 1 } },
      { "1": 0, "2": 0 },
      { h: [["", 0, [["C1", 5, 1]]]], hid: [2], hstage: [0], hcc: [] }
    );
    const hatched = opened(row, now).monsters.housed;
    expect(hatched.C1).toBe(5);
    // A move writes the caught-up army first: what it holds then is all the owner will ever see of it.
    expect(catchUpArmyRow(row as never, null, now).monsters?.housed).toEqual(hatched);
  });
});
