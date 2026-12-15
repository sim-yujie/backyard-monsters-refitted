import { describe, expect, test } from "bun:test";
import { armyShapedOutpost, mapSliceLikeSql, MAP_SAVED_AT } from "../../../testing/outpostMapData.js";
import { seeded } from "../../../testing/outpostIncome.js";
import type { BuildingDataMap } from "../../../types/BuildingData.js";
import { catchUpArmyRow } from "../../yard/armies.js";
import { outpostWorkerAt } from "./idleWorkers.js";
import { mapDataBuildings, MAP_DATA_VERSION } from "./ownOutpostsNow.js";

/**
 * The map slice's promise (patch 11.8, server lag fix 1): an own outpost's
 * army (`m`) and worker (`wi`, `wb`, `wf`) worked out from its slice
 * (`save.mapdata`, the rule `mapSliceLikeSql` writes in JS) are exactly what
 * the whole row gives, at any moment after its last write, for outposts
 * shaped to change on their own clock (hatcheries, queues, countdowns, buffs,
 * damage, odd encodings). `ownOutpostsNow.db.test.ts` holds the database's
 * function to the same rule.
 */
/** What a rule gives, or the error it throws: a layout the whole row cannot be caught up on must fail the same way on its slice. */
const outcome = <T>(rule: () => T): T | { threw: string } => {
  try {
    return rule();
  } catch (error) {
    return { threw: String(error) };
  }
};

describe("the map slice answers as the whole row", () => {
  test("army and worker, for 600 random outposts at 40 moments each", () => {
    const rand = seeded(1_108);
    const differ: unknown[] = [];
    let compared = 0;
    let armiesMoved = 0;
    let culled = 0;
    let busy = 0;
    let freed = 0;
    let threw = 0;
    for (let i = 0; i < 600; i++) {
      const { row, owner, marks } = armyShapedOutpost(rand);
      // The slice after the same JSON round trip the column puts it through.
      const stored = JSON.parse(JSON.stringify({ v: MAP_DATA_VERSION, b: mapSliceLikeSql(row.buildingdata) ?? null }));
      const slice = mapDataBuildings(stored);
      expect(slice).toBeDefined();
      const sliced = { ...row, buildingdata: slice!.buildingdata as BuildingDataMap | null };
      const moments = [
        ...marks.flatMap((mark) => [mark - 1, mark, mark + 1]),
        ...Array.from({ length: 10 }, () => rand.int(0, 45 * 86_400)),
      ].filter((offset) => offset >= 0);
      const picked = Array.from({ length: 40 }, () => rand.pick(moments));
      let wasBusy: boolean = false;
      for (const offset of picked.sort((a, b) => a - b)) {
        const now = row.savetime + offset;
        const whole = outcome(() => catchUpArmyRow(row, owner, now));
        const fromSlice = outcome(() => catchUpArmyRow(sliced, owner, now));
        const workerWhole = outcome(() => outpostWorkerAt(row, now));
        const workerSlice = outcome(() => outpostWorkerAt(sliced, now));
        compared++;
        const army = (answer: typeof whole) => ("threw" in answer ? answer : answer.monsters);
        if (!Bun.deepEquals(army(fromSlice), army(whole), true) || !Bun.deepEquals(workerSlice, workerWhole, true)) {
          differ.push({ i, offset, whole: army(whole), fromSlice: army(fromSlice), workerWhole, workerSlice });
        }
        if ("threw" in whole || "threw" in workerWhole) {
          threw++;
          continue;
        }
        if (whole.jobs.some((job) => job.kind === "hatch")) armiesMoved++;
        if (whole.jobs.some((job) => job.kind === "cull")) culled++;
        if (workerWhole.busy) busy++;
        if (wasBusy && !workerWhole.busy) freed++;
        wasBusy = workerWhole.busy;
      }
    }
    expect(differ.slice(0, 2)).toEqual([]);
    expect(compared).toBe(600 * 40);
    // The cases are not idle ones: armies hatch, culls run, workers are busy and come free.
    expect(armiesMoved).toBeGreaterThan(1_000);
    expect(culled).toBeGreaterThan(100);
    expect(busy).toBeGreaterThan(1_000);
    expect(freed).toBeGreaterThan(50);
    // Junk entries make today's catch-up throw; the slice keeps them, so it throws alike. Most rows read fine.
    expect(threw).toBeLessThan(compared / 5);
    // 24,000 comparisons: over bun's default 5 s on a busy PC, more on a CI runner.
  }, 60_000);

  test("a layout with buildings but none the army reads still culls, an empty one does not", () => {
    const walls = { "7": { t: 17, id: 7, l: 3 }, "8": { t: 17, id: 8, l: 3 } } as unknown as BuildingDataMap;
    const row = {
      type: "outpost",
      savetime: MAP_SAVED_AT,
      monsters: { housed: { C1: 10 }, saved: MAP_SAVED_AT },
      buildingdata: walls,
      buildinghealthdata: {},
    };
    const slice = mapSliceLikeSql(walls) as BuildingDataMap;
    expect(Object.keys(slice)).toHaveLength(1);
    const now = MAP_SAVED_AT + 60;
    expect(catchUpArmyRow({ ...row, buildingdata: slice }, null, now).monsters).toEqual(catchUpArmyRow(row, null, now).monsters);
    expect(catchUpArmyRow(row, null, now).monsters?.housed).toEqual({});
    const empty = { ...row, buildingdata: {} };
    expect(catchUpArmyRow({ ...empty, buildingdata: mapSliceLikeSql({}) as BuildingDataMap }, null, now).monsters?.housed).toEqual({ C1: 10 });
  });

  test("a slice of another format, or none, is not trusted", () => {
    expect(mapDataBuildings(null)).toBeUndefined();
    expect(mapDataBuildings({ v: 2, b: {} })).toBeUndefined();
    expect(mapDataBuildings({ v: MAP_DATA_VERSION })).toBeUndefined();
    expect(mapDataBuildings("x")).toBeUndefined();
    expect(mapDataBuildings({ v: MAP_DATA_VERSION, b: null })).toEqual({ buildingdata: null });
  });
});
