import { incomeProjectionStandIn } from "../../../testing/incomeProjection.js";
import { beforeEach, describe, expect, test } from "bun:test";
import type { EntityManager } from "@mikro-orm/core";

import { WorldMapCell } from "../../../database/models/worldmapcell.model.js";
import { LandFeature } from "../../../game-rules/combat/index.js";
import { momentsOf, realShapedOutpost, seeded, sliceLikeSql } from "../../../testing/outpostIncome.js";
import {
  INCOME_DATA_VERSION,
  outpostIncomes,
  outpostTimeline,
  sliceBuildings,
  type OutpostIncomeSave,
} from "./autobank.js";

/**
 * The outpost income slice (`save.incomedata`, server fix 4, beta 10): the
 * payout reads each outpost's harvesters from a slice the database keeps
 * instead of the whole `buildingdata`, and must pay exactly what it paid
 * before. The database side (the trigger, the function against the rule
 * written here) is `outpostIncomeSlice.db.test.ts`.
 */

const LANDS = Object.values(LandFeature);
const HEIGHTS = [100, 125, 131, 250, 60];

describe("the slice pays what the whole row pays", () => {
  test("over 200 real-shaped outposts, at every countdown, repair and health moment", () => {
    const rand = seeded(20261129);
    let compared = 0;
    let moving = 0;
    const differ: unknown[] = [];
    for (let i = 0; i < 200; i++) {
      const outpost = realShapedOutpost(rand);
      const slice: OutpostIncomeSave = {
        buildingdata: sliceLikeSql(outpost.buildingdata) as OutpostIncomeSave["buildingdata"],
        buildinghealthdata: outpost.buildinghealthdata,
        savetime: outpost.savetime,
      };
      const height = rand.pick(HEIGHTS);
      const land = rand.pick(LANDS);
      for (const now of momentsOf(outpost)) {
        const whole = outpostTimeline(outpost, height, land, now);
        const sliced = outpostTimeline(slice, height, land, now);
        if (!Bun.deepEquals(sliced, whole, true) && differ.length < 5) differ.push({ i, now, sliced, whole });
        compared += 1;
        if (whole.changes.length > 0) moving += 1;
      }
    }
    expect(differ).toEqual([]);
    // The cases really move: builds finish, repairs land, inside the windows.
    expect(compared).toBeGreaterThan(10_000);
    expect(moving).toBeGreaterThan(1_000);
  }, 120_000);

  test("the slice is a tenth of the row or less on a real-shaped outpost", () => {
    const rand = seeded(7);
    let whole = 0;
    let sliced = 0;
    for (let i = 0; i < 50; i++) {
      const { buildingdata } = realShapedOutpost(rand);
      whole += JSON.stringify(buildingdata ?? null).length;
      sliced += JSON.stringify(sliceLikeSql(buildingdata) ?? null).length;
    }
    expect(sliced / whole).toBeLessThan(0.2);
  });
});

describe("sliceBuildings", () => {
  test("trusts only the version it knows", () => {
    const b = { "1": { x: 0, y: 0, t: 1, id: 1, l: 3 } };
    expect(sliceBuildings({ v: INCOME_DATA_VERSION, b })).toEqual(b);
    expect(sliceBuildings({ v: INCOME_DATA_VERSION + 1, b })).toBeUndefined();
    expect(sliceBuildings({ b })).toBeUndefined();
    expect(sliceBuildings({ v: String(INCOME_DATA_VERSION), b })).toBeUndefined();
  });

  test("null buildings are a real answer; no slice, or a broken one, is not", () => {
    expect(sliceBuildings({ v: INCOME_DATA_VERSION, b: null })).toBeNull();
    expect(sliceBuildings({ v: INCOME_DATA_VERSION })).toBeUndefined();
    expect(sliceBuildings(null)).toBeUndefined();
    expect(sliceBuildings(undefined)).toBeUndefined();
    expect(sliceBuildings("{}")).toBeUndefined();
    expect(sliceBuildings([INCOME_DATA_VERSION, {}])).toBeUndefined();
  });
});

/* -------------------------------------------------------------------------- */
/* Which rows are read whole, over a stand-in database                         */
/* -------------------------------------------------------------------------- */

type Row = Record<string, unknown>;

const OWNER = 2505;
const NOW = 1_790_100_000;

/** A harvester row as the live ones look. */
const harvester = (id: number, t: number, l: number, extra: Row = {}): Row => ({ X: 0, Y: 0, t, l, id, ...extra });

/** A wall, which the slice leaves out. */
const wall = (id: number): Row => ({ X: 10, Y: 10, t: 17, l: 5, id });

const layout = (first: number): Row => ({
  [first]: harvester(first, 1, 8),
  [first + 1]: harvester(first + 1, 2, 8, { cU: 1_200 }),
  [first + 2]: harvester(first + 2, 3, 5, { cB: 300 }),
  [first + 3]: harvester(first + 3, 4, 9, { hp: 10, rE: 1 }),
  [first + 4]: wall(first + 4),
  [first + 5]: wall(first + 5),
});

const outpostRow = (basesaveid: number, buildingdata: Row): Row => ({
  basesaveid,
  baseid: String(basesaveid),
  saveuserid: OWNER,
  type: "outpost",
  mapversion: 2,
  buildingdata,
  buildinghealthdata: { [String(basesaveid * 10 + 3)]: 10 },
  savetime: NOW - 900,
  incomedata: { v: INCOME_DATA_VERSION, b: sliceLikeSql(buildingdata) },
});

/**
 * Enough of the ORM for the read: `find` hands back only the fields asked
 * for (an unloaded field is undefined, as on a partial MikroORM entity), and
 * the same object for a row it already holds, merging what it reads into it
 * without touching a field that object has changed (MikroORM's `mergeData`).
 */
const stand = () => {
  const rows = new Map<number, Row>();
  const cells: Row[] = [];
  const held = new Map<number, Row>();
  const reads: { baseids: unknown[]; fields: readonly string[] }[] = [];
  const em = {
    ...incomeProjectionStandIn((entity, where, options) => em.find(entity as never, where, options as never), (_entity, id) => held.get(id)),
    async find(entity: unknown, where: Row, options?: { fields?: readonly string[] }) {
      if (entity === WorldMapCell) {
        const wanted = (where.baseid as { $in: string[] }).$in;
        return cells.filter((cell) => wanted.includes(cell.baseid as string));
      }
      const wanted = (where.baseid as { $in: string[] }).$in;
      reads.push({ baseids: [...wanted], fields: options?.fields ?? [] });
      return [...rows.values()]
        .filter((row) => wanted.includes(row.baseid as string) && row.saveuserid === where.saveuserid && row.type === where.type)
        .map((row) => {
          const entity: Row = {};
          for (const field of options?.fields ?? Object.keys(row)) entity[field] = structuredClone(row[field]);
          return entity;
        });
    },
  } as unknown as EntityManager;
  return { rows, cells, held, reads, em };
};

/** The payout's answer worked out from whole rows, as before the slice. */
const wholeAnswer = (rows: Row[], heights: Map<string, number>) => {
  const rates: Record<string, unknown> = {};
  const changes: unknown[] = [];
  for (const row of rows) {
    const timeline = outpostTimeline(row as OutpostIncomeSave, heights.get(row.baseid as string) ?? 100, 0, NOW);
    rates[row.baseid as string] = timeline.rate;
    changes.push(...timeline.changes);
  }
  return { rates, changes };
};

const sortChanges = <T extends { rates: unknown; changes: unknown[] }>(answer: T) => ({
  rates: answer.rates,
  changes: [...answer.changes].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
});

describe("outpostIncomes reads slices, and whole rows only where it must", () => {
  let db: ReturnType<typeof stand>;
  const main = (baseids: number[]) => ({
    saveuserid: OWNER,
    outposts: baseids.map((id, i) => [200 + i, 200, String(id)] as [number, number, string]),
  });
  const heights = new Map([
    ["901", 125],
    ["902", 250],
    ["903", 131],
  ]);

  beforeEach(() => {
    db = stand();
    db.rows.set(901, outpostRow(901, layout(9010)));
    db.rows.set(902, outpostRow(902, layout(9020)));
    db.rows.set(903, outpostRow(903, layout(9030)));
    for (const [baseid, terrainHeight] of heights) db.cells.push({ baseid, terrainHeight, x: 0, y: 0 });
  });

  test("every row has a slice: one read, without buildingdata, and the same answer", async () => {
    const answer = await outpostIncomes(db.em, main([901, 902, 903]) as never, NOW);
    expect(db.reads).toHaveLength(1);
    expect(db.reads[0]!.fields).not.toContain("buildingdata");
    expect(db.reads[0]!.fields).toContain("incomedata");
    expect(sortChanges(answer)).toEqual(sortChanges(wholeAnswer([...db.rows.values()], heights)));
    // The slice is never put on the entity, which would write it over the layout.
    for (const entity of db.held.values()) expect(entity.buildingdata).toBeUndefined();
  });

  test("a row with no slice, or one of another version, is read whole; only that row", async () => {
    db.rows.get(902)!.incomedata = null;
    db.rows.get(903)!.incomedata = { v: INCOME_DATA_VERSION + 1, b: {} };
    const answer = await outpostIncomes(db.em, main([901, 902, 903]) as never, NOW);
    expect(db.reads).toHaveLength(2);
    expect(db.reads[1]!.fields).toContain("buildingdata");
    expect([...db.reads[1]!.baseids].sort()).toEqual(["902", "903"]);
    expect(sortChanges(answer)).toEqual(sortChanges(wholeAnswer([...db.rows.values()], heights)));
    expect(db.held.size).toBe(0);
  });

  test("a row already held with its buildingdata answers from it, changes not yet written included", async () => {
    // Loaded earlier in the request and changed: the harvester upgrade is done.
    const changed = structuredClone(db.rows.get(902)!);
    (changed.buildingdata as Row)["9021"] = harvester(9021, 2, 9);
    db.held.set(902, changed);
    const answer = await outpostIncomes(db.em, main([901, 902, 903]) as never, NOW);
    expect(db.reads).toHaveLength(1);
    const expected = wholeAnswer([db.rows.get(901)!, changed, db.rows.get(903)!], heights);
    expect(sortChanges(answer)).toEqual(sortChanges(expected));
  });

  test("the row in hand is used as it stands and not read", async () => {
    const inHand = structuredClone(db.rows.get(901)!);
    (inHand.buildingdata as Row)["9010"] = harvester(9010, 1, 10);
    const answer = await outpostIncomes(db.em, main([901, 902]) as never, NOW, inHand as never);
    expect(db.reads).toHaveLength(1);
    expect(db.reads[0]!.baseids).toEqual(["902"]);
    expect(sortChanges(answer)).toEqual(sortChanges(wholeAnswer([inHand, db.rows.get(902)!], heights)));
  });

  test("a slice of null buildings pays nothing, as the null row did", async () => {
    db.rows.get(901)!.buildingdata = null;
    db.rows.get(901)!.incomedata = { v: INCOME_DATA_VERSION, b: null };
    const answer = await outpostIncomes(db.em, main([901]) as never, NOW);
    expect(db.reads).toHaveLength(1);
    expect(answer.rates["901"]).toEqual({ r1: 0, r2: 0, r3: 0, r4: 0 });
  });
});
