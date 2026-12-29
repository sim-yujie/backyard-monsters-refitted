import { describe, expect, test } from "bun:test";

import { BaseType } from "../../enums/Base.js";
import { costOf, maxLevel } from "../../game-data/buildingCosts.js";
import { monsterEntry, trainingStep } from "../../game-data/monsterCatalogue.js";
import { catchUpYard } from "../yard/catchUp.js";
import { findStuck, jobsNow, planStuck, spanWords, type StuckYard } from "./stuck.js";

/** What counts as stuck, and above all what does not: a job that simply runs is never offered. */

const NOW = 1_790_000_000;
const TOWER = 21; // Sniper Tower
const full = costOf(TOWER, "main")!.costs[4]![4];

const yard = (building: object, more: Partial<StuckYard> = {}): StuckYard =>
  ({
    type: BaseType.MAIN,
    buildingdata: { "1": { id: 1, t: 14, l: 8, X: 0, Y: 0 }, "5": { id: 5, t: TOWER, l: 4, X: 100, Y: 0, ...building } },
    buildinghealthdata: {},
    lockerdata: { C1: { t: 2 } },
    academy: {},
    ...more,
  }) as unknown as StuckYard;

const ids = (one: StuckYard) => findStuck(one, NOW).map((problem) => `${problem.id} ${problem.fixes.join()}`);

describe("nothing is stuck", () => {
  test("in a job whose time is running, however long it still takes", () => {
    for (const cU of [1, 60, full, full + 60]) expect(ids(yard({ cU, cL: full }))).toEqual([]);
    expect(ids(yard({ cB: costOf(TOWER, "main")!.costs[0]![4], l: 1 }))).toEqual([]);
  });

  test("in a job that waits for a damaged building: the player presses Repair", () => {
    const damaged = yard({ cU: full, hp: 10 }, { buildinghealthdata: { "5": 10 } as never });
    expect(ids(damaged)).toEqual([]);
    expect(jobsNow(damaged)).toEqual({ running: 0, waiting: 1, busy: 1 });
    expect(jobsNow(yard({ cU: full }))).toEqual({ running: 1, waiting: 0, busy: 1 });
  });

  test("in a stale mark at full health, or a repair flag with nothing to repair: the catch-up clears both", () => {
    for (const building of [{ cU: 600, hp: 99_999_999 }, { cU: 600, rE: 1 }]) {
      const save = { ...yard(building), savetime: NOW, resources: {}, storedata: {}, monsters: {}, points: "0", basevalue: "0" } as never;
      catchUpYard(save, NOW);
      expect(ids(save)).toEqual([]);
    }
  });

  test("in a building the game's tables do not know", () => {
    expect(ids(yard({ t: 9999, cU: 5_000_000 }))).toEqual([]);
  });

  test("in an unlock and a training on time", () => {
    const [unlock, train] = [monsterEntry("C5")!.time, trainingStep("C1", 1)![1]];
    expect(ids(yard({}, { lockerdata: { C5: { t: 1, s: NOW, e: NOW + unlock } }, academy: { C1: { level: 1, time: NOW + train, duration: train } } }))).toEqual([]);
  });
});

describe("stuck, and what each fix does", () => {
  test("a damage mark that cannot be read: goes on with its own time, or is finished", () => {
    for (const [hp, health] of [["broken", {}], ["", { "5": "x" }], [undefined, { "5": null }]] as const) {
      const one = yard({ cU: 600, cL: full, hp }, { buildinghealthdata: health as never });
      expect(ids(one)).toEqual(["building:5:damageMark restart,finish"]);
      const plan = planStuck(one, "building:5:damageMark", "restart", NOW)!;
      expect(plan.slices.buildingdata!["5"]).toEqual({ id: 5, t: TOWER, l: 4, X: 100, Y: 0, cU: 600, cL: full } as never);
      expect(plan.slices.buildinghealthdata).toEqual({});
      expect(plan.finished).toBeNull();

      const done = planStuck(one, "building:5:damageMark", "finish", NOW)!;
      expect(done.slices.buildingdata!["5"]).toEqual({ id: 5, t: TOWER, l: 5, X: 100, Y: 0 } as never);
      expect(done.finished).toMatchObject({ kind: "upgrade", id: 5, detail: { from: 4, level: 5 } });
      expect(done.finished!.detail.points).toBeGreaterThan(0);
      expect(done.changes).toContainEqual({ label: "Busy workers", before: "1", after: "0" });
    }
  });

  test("the same mark with no job: only the mark goes", () => {
    const one = yard({ hp: "broken" });
    expect(ids(one)).toEqual(["building:5:damageMark restart"]);
    expect(planStuck(one, "building:5:damageMark", "restart", NOW)!.slices.buildingdata!["5"]).toEqual({ id: 5, t: TOWER, l: 4, X: 100, Y: 0 } as never);
  });

  test("more time than the whole job takes: back to the normal time, never finished free", () => {
    const one = yard({ cU: full * 40, cL: full * 40 });
    expect(ids(one)).toEqual(["building:5:tooLong restart"]);
    expect(planStuck(one, "building:5:tooLong", "restart", NOW)!.slices.buildingdata!["5"]).toMatchObject({ l: 4, cU: full, cL: full });
    expect(planStuck(one, "building:5:tooLong", "finish", NOW)).toBeNull();
    // Unreadable as well as too long: first the mark, and still not finished free.
    expect(ids(yard({ cU: full * 40, hp: "x" }))).toEqual(["building:5:damageMark restart"]);
  });

  test("a level that does not exist: the job goes and its worker is free, the level stays", () => {
    const top = maxLevel(TOWER, "main");
    const one = yard({ l: top, cU: 5000, cL: 5000, hl: 1 });
    expect(ids(one)).toEqual(["building:5:noStep free"]);
    const plan = planStuck(one, "building:5:noStep", "free", NOW)!;
    expect(plan.slices.buildingdata!["5"]).toEqual({ id: 5, t: TOWER, l: top, X: 100, Y: 0 } as never);
    expect(plan.changes).toContainEqual({ label: "Busy workers", before: "1", after: "0" });
  });

  test("the Map Room is never finished from here", () => {
    expect(ids(yard({ t: 11, l: 1, cU: 60, hp: "x" }))).toEqual(["building:5:damageMark restart"]);
  });

  test("an unlock with no readable end, or one years away, starts again at its normal time", () => {
    const time = monsterEntry("C5")!.time;
    for (const e of ["soon", null, undefined, NOW + 90_000_000]) {
      const one = yard({}, { lockerdata: { C1: { t: 2 }, C5: { t: 1, s: NOW - 50, e } } as never });
      expect(ids(one)).toEqual(["unlock:C5:tooLong restart"]);
      expect(planStuck(one, "unlock:C5:tooLong", "restart", NOW)!.slices).toEqual({ lockerdata: { C1: { t: 2 }, C5: { t: 1, s: NOW, e: NOW + time } } });
    }
  });

  test("a training years away starts again; one past the last level goes", () => {
    const step = trainingStep("C1", 1)!;
    const far = yard({ t: 26, l: 2, upg: "C1" }, { academy: { C1: { level: 1, time: NOW + 90_000_000, duration: 5 } } });
    expect(planStuck(far, "training:C1:tooLong", "restart", NOW)!.slices).toEqual({ academy: { C1: { level: 1, time: NOW + step[1], duration: step[1] } } });
    const over = yard({ t: 26, l: 2, upg: "C1" }, { academy: { C1: { level: 6, time: NOW + 100, duration: 100 } } });
    const plan = planStuck(over, "training:C1:noStep", "free", NOW)!;
    expect(plan.slices.academy).toEqual({ C1: { level: 6 } });
    expect(plan.slices.buildingdata!["5"]).not.toHaveProperty("upg");
  });

  test("an outpost is read by its own tables, and has no Locker or Academy of its own", () => {
    const top = maxLevel(TOWER, "outpost");
    const outpost = yard({ l: 1, cU: costOf(TOWER, "outpost")!.costs[1]![4] }, { type: BaseType.OUTPOST, lockerdata: { C5: { t: 1, e: null } } as never });
    expect(ids(outpost)).toEqual([]);
    expect(ids(yard({ l: top, cU: 60 }, { type: BaseType.OUTPOST }))).toEqual(["building:5:noStep free"]);
  });
});

test("a span in words", () => {
  expect([0, 59, 60, 3660, 86_400, 90_000].map(spanWords)).toEqual(["under a minute", "under a minute", "1m", "1h 1m", "1d", "1d 1h"]);
});
