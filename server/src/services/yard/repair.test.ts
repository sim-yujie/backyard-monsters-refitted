import { describe, expect, test } from "bun:test";
import { maxHp } from "../../game-rules/combat/stats.js";
import type { BuildingDataMap, BuildingHealthData } from "../../types/BuildingData.js";
import {
  damagedBuildings,
  planRepair,
  planRepairInstant,
  repairRate,
  repairSecondsLeft,
} from "./repair.js";
import { repairAllPrice } from "./shiny.js";

const NOW = 1_800_000_000;

const yard = (
  buildingdata: BuildingDataMap,
  buildinghealthdata: BuildingHealthData = {}
): { buildingdata: BuildingDataMap; buildinghealthdata: BuildingHealthData } => ({
  buildingdata,
  buildinghealthdata,
});

/** The refusal's `reason`, or null when nothing was thrown. */
const reasonOf = (fn: () => unknown): unknown => {
  try {
    fn();
  } catch (err) {
    return (err as { data?: { reason?: string } }).data?.reason;
  }
  return null;
};

describe("repairRate", () => {
  test("ceil(max / min(3600, repairTime)), so no repair takes more than an hour", () => {
    // Twig Snapper level 1: 500 health, repairTime 30.
    expect(repairRate(1, 1, 500)).toBe(17);
    // Town Hall level 10: repairTime 345,600, clamped to an hour.
    const hall = maxHp(14, 10);
    expect(repairRate(14, 10, hall)).toBe(Math.ceil(hall / 3600));
  });

  test("a building still under construction reads repairTime[0]", () => {
    expect(repairRate(1, 0, 500)).toBe(17);
  });
});

describe("planRepair", () => {
  // A Town Hall, a damaged snapper, a snapper already repairing, a whole one.
  const save = yard(
    {
      "0": { id: 0, t: 14, x: 0, y: 0, l: 10 },
      "1": { id: 1, t: 1, x: 0, y: 0, hp: 100 },
      "2": { id: 2, t: 1, x: 0, y: 0, hp: 400, rE: 1 },
      "3": { id: 3, t: 1, x: 0, y: 0 },
    },
    { "1": 100, "2": 400 }
  );

  test("all starts every damaged building not already repairing", () => {
    const plan = planRepair(save, { all: true }, NOW);
    expect(plan.report.started).toEqual([1]);
    expect(plan.slices.buildingdata["1"]).toMatchObject({ rE: 1, hp: 100 });
    expect(plan.slices.buildingdata["2"]).toMatchObject({ rE: 1 });
    expect(plan.slices.buildingdata["3"]?.rE).toBeUndefined();
    // The slowest running repair: 400 health at 17 a second.
    expect(plan.report.doneBy).toBe(NOW + 24);
  });

  test("ids starts the named ones and says why the rest were not", () => {
    const plan = planRepair(save, { ids: [3, 2, 1] }, NOW);
    expect(plan.report.started).toEqual([1]);
    expect(plan.report.skipped).toEqual([
      { id: 3, reason: "notDamaged" },
      { id: 2, reason: "repairing" },
    ]);
  });

  test("refuses when nothing was started, and 400s an unknown id", () => {
    expect(reasonOf(() => planRepair(save, { ids: [2] }, NOW))).toBe("notDamaged");
    const whole = yard({ "3": { id: 3, t: 1, x: 0, y: 0 } });
    expect(reasonOf(() => planRepair(whole, { all: true }, NOW))).toBe("notDamaged");
    expect(reasonOf(() => planRepair(save, { ids: [42] }, NOW))).toBe("badRequest");
  });

  test("health at or above the level's maximum is not damage", () => {
    const whole = yard({ "1": { id: 1, t: 1, x: 0, y: 0, hp: 500 } }, { "1": 500 });
    expect(damagedBuildings(whole)).toEqual([]);
  });
});

describe("planRepairInstant", () => {
  test("heals everything damaged for FIX's price over every damaged building", () => {
    const hall = maxHp(14, 10);
    const save = yard(
      {
        "0": { id: 0, t: 14, x: 0, y: 0, l: 10, hp: 0 },
        "1": { id: 1, t: 1, x: 0, y: 0, hp: 100, rE: 1 },
        "3": { id: 3, t: 1, x: 0, y: 0 },
      },
      { "0": 0, "1": 100 }
    );
    const plan = planRepairInstant(save);

    const hallSeconds = repairSecondsLeft({ health: 0, max: hall, rate: Math.ceil(hall / 3600) });
    expect(hallSeconds).toBeGreaterThan(300);
    // The snapper's 23 s is under five minutes: neither charged nor counted.
    expect(plan.shiny).toBe(repairAllPrice([hallSeconds, 23]));
    expect(plan.shiny).toBe(repairAllPrice([hallSeconds]));
    expect(plan.shiny).toBeGreaterThan(10);
    expect(plan.report).toEqual({ repaired: [0, 1], credits: plan.shiny });
    expect(plan.slices.buildinghealthdata).toEqual({});
    for (const id of ["0", "1"]) {
      expect(plan.slices.buildingdata[id]?.hp).toBeUndefined();
      expect(plan.slices.buildingdata[id]?.rE).toBeUndefined();
    }
  });

  test("refuses when nothing is damaged", () => {
    const whole = yard({ "3": { id: 3, t: 1, x: 0, y: 0 } });
    expect(reasonOf(() => planRepairInstant(whole))).toBe("notDamaged");
  });
});

/**
 * The yard's own tables, with the same figures the web's `repair.test.ts`
 * ("repairs read the yard's own tables") holds the client to, so the two
 * cannot drift apart: an outpost core at 0 / 200,000 (bug reports 75/76,
 * 29 Nov 2026), outpost towers on their own ladders, the Inferno's ladder and
 * repair times.
 */
describe("the yard's own tables (web parity)", () => {
  const damaged = (type: string, buildingdata: BuildingDataMap, health: BuildingHealthData) =>
    damagedBuildings({ type, buildingdata, buildinghealthdata: health }).map(
      ({ id, health: hp, max, rate }) => ({ id, health: hp, max, rate })
    );

  test("an outpost core at 0 heals to 200,000 at 56 a second, within the hour", () => {
    const core = { "503": { X: 0, Y: -50, l: 1, t: 112, id: 503 } };
    expect(damaged("outpost", core, { "503": 0 })).toEqual([{ id: 503, health: 0, max: 200_000, rate: 56 }]);
    expect(repairSecondsLeft({ health: 0, max: 200_000, rate: 56 })).toBeLessThanOrEqual(3600);
    expect(damaged("main", core, { "503": 0 })).toEqual([]);
  });

  test("outpost towers heal to the outpost ladder", () => {
    const t118 = { "1": { X: 0, Y: 0, l: 6, t: 118, id: 1 } };
    expect(damaged("outpost", t118, { "1": 13_200 })).toEqual([]);
    expect(damaged("outpost", t118, { "1": 50_000 })).toEqual([]);
    expect(damaged("outpost", t118, { "1": 10_000 })).toEqual([{ id: 1, health: 10_000, max: 13_200, rate: 4 }]);
    expect(damaged("main", t118, { "1": 50_000 })).toEqual([{ id: 1, health: 50_000, max: 90_000, rate: 25 }]);

    const t22 = { "1": { X: 0, Y: 0, l: 4, t: 22, id: 1 } };
    expect(damaged("outpost", t22, { "1": 100_000 })).toEqual([{ id: 1, health: 100_000, max: 130_000, rate: 136 }]);
    expect(damaged("main", t22, { "1": 100_000 })).toEqual([]);
  });

  test("the Inferno reads its own ladder and repair times", () => {
    const t129 = { "1": { X: 0, Y: 0, l: 6, t: 129, id: 1 } };
    expect(damaged("inferno", t129, { "1": 40_000 })).toMatchObject([{ id: 1, max: 48_000 }]);
    expect(damaged("main", t129, { "1": 40_000 })).toEqual([]);
    const t133 = { "2": { X: 0, Y: 0, l: 1, t: 133, id: 2 } };
    expect(damaged("inferno", t133, { "2": 50 })).toEqual([{ id: 2, health: 50, max: 100, rate: 100 }]);
    expect(repairRate(133, 1, 100, "inferno")).toBe(100);
    expect(repairRate(133, 1, 100)).toBe(1);
  });
});
