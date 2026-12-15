import { afterAll, beforeAll, beforeEach, describe, expect, mock, test } from "bun:test";
import { MikroORM, type EntityManager } from "@mikro-orm/postgresql";

import ormConfig from "../../../mikro-orm.config.js";
import { memoryRedis } from "../../../testing/memoryRedis.js";
import { armyShapedOutpost, mapSliceKeptByRule, mapSliceLikeSql } from "../../../testing/outpostMapData.js";
import { seeded } from "../../../testing/outpostIncome.js";

/**
 * The outpost map slice on a real Postgres (patch 11.8, server lag fix 1):
 * the trigger from migration `20261225_AddOutpostMapData` keeps
 * `save.mapdata` on every kind of write, its function keeps what
 * `mapSliceLikeSql` says (the rule `mapOutpostsEquivalence.test.ts` proves
 * answers as the whole row), and `ownOutpostsNow` over 150 random outposts
 * gives what `monstersForMapMany` and `outpostWorkerSaves` give over their
 * whole rows, at many moments, with and without a slice to read.
 *
 * Opt-in: runs only when MAP_DATA_TEST_DB names a throwaway database with the
 * `bym` schema and migrations applied, and refuses the shared `bym`. Its rows
 * belong to user 994_811 (baseids `994811…`).
 */
const dbName = process.env.MAP_DATA_TEST_DB;

const redis = memoryRedis();
const postgres = { em: null as unknown };
mock.module("../../../server.js", () => ({ postgres, redis }));

const { ownOutpostsNow } = await import("./ownOutpostsNow.js");
const { outpostWorkerSaves } = await import("./idleWorkers.js");
const { monstersForMapMany } = await import("../../yard/armies.js");
const { Save } = await import("../../../database/models/save.model.js");

const OWNER = 994_811;

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const MAIN_BASEID = "99481100";

const insertSave = (
  em: EntityManager,
  row: {
    baseid: string;
    type: string;
    buildingdata?: unknown;
    buildinghealthdata?: unknown;
    savetime?: number;
    monsters?: unknown;
    storedata?: unknown;
    academy?: unknown;
    resources?: unknown;
    mapversion?: number;
    points?: string;
  },
) =>
  em.execute<{ basesaveid: number }[]>(
    `INSERT INTO bym.save (userid, saveuserid, baseid, type, mapversion, points, basevalue, createtime, savetime, name,
                           credits, attacks, outposts, buildingdata, buildinghealthdata, monsters, storedata, academy, resources,
                           takeover_date, created_at, lastupdate_at)
     VALUES (?, ?, ?, ?, ?, ?, '0', ?, ?, 'zz_mapdata', 0, '[]', '[]', ?::jsonb, ?::jsonb, ?::jsonb, ?::jsonb, ?::jsonb, ?::jsonb,
             now(), now(), now())
     RETURNING basesaveid`,
    [
      OWNER,
      OWNER,
      row.baseid,
      row.type,
      row.mapversion ?? 2,
      row.points ?? "0",
      (row.savetime ?? 1_790_000_000) - 86_400,
      row.savetime ?? 1_790_000_000,
      row.buildingdata == null ? null : JSON.stringify(row.buildingdata),
      row.buildinghealthdata == null ? null : JSON.stringify(row.buildinghealthdata),
      JSON.stringify(row.monsters ?? {}),
      JSON.stringify(row.storedata ?? {}),
      JSON.stringify(row.academy ?? {}),
      JSON.stringify(row.resources ?? {}),
    ],
  );

describe.skipIf(!dbName)("the outpost map slice on a real database", () => {
  let orm: MikroORM;
  const em = () => orm.em.fork();
  const sql = <R = Record<string, any>>(query: string, params: unknown[] = []) => em().execute<R[]>(query, params);
  const sliceOf = async (basesaveid: number) =>
    (await sql<{ mapdata: unknown }>(`SELECT mapdata FROM bym.save WHERE basesaveid = ?`, [basesaveid]))[0]!.mapdata;
  const expected = (buildingdata: unknown) => ({ v: 1, b: mapSliceLikeSql(buildingdata) ?? null });
  const clear = () => sql(`DELETE FROM bym.save WHERE saveuserid = ?`, [OWNER]);

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("MAP_DATA_TEST_DB must be a throwaway database, not bym");
    orm = await MikroORM.init({ ...ormConfig, dbName, debug: false, pool: { min: 0, max: 2 } });
  });
  beforeEach(clear);
  afterAll(async () => {
    if (!orm) return;
    await clear();
    await orm.close(true);
  });

  test("the function keeps what the slice rule keeps, and never raises", async () => {
    const rand = seeded(811);
    const cases: unknown[] = [null, {}, [], "text", 5, true, '{"1":{"t":13}}', [{ t: 13 }], { a: { t: 1e300 }, b: { t: "1e999" } }];
    for (let i = 0; i < 300; i++) cases.push(armyShapedOutpost(rand).row.buildingdata);
    const rows = await sql<{ ord: string; data: unknown }>(
      `SELECT ord, bym.outpost_map_data(CASE WHEN jsonb_typeof(x) = 'null' THEN NULL ELSE x END) AS data
       FROM jsonb_array_elements(?::jsonb) WITH ORDINALITY AS t(x, ord) ORDER BY ord`,
      [JSON.stringify(cases)],
    );
    expect(rows).toHaveLength(cases.length);
    const differ = rows.flatMap((row, i) => {
      // Compared after the same JSON round trip the column puts it through.
      const layout = JSON.parse(JSON.stringify(cases[i] ?? null));
      const want = expected(layout);
      if (Bun.deepEquals(row.data, want, true)) return [];
      // Only where the rule kept nothing and fell back to one entry: the database's first in its own
      // key order, any one of the layout's. Any other slice must match exactly.
      const fellBack = isObject(layout) && Object.keys(layout).length > 0 && Object.keys(mapSliceKeptByRule(layout)).length === 0;
      const got = row.data as { v: number; b: Record<string, unknown> };
      const kept = isObject(got?.b) ? Object.entries(got.b) : [];
      const one = fellBack && got?.v === 1 && kept.length === 1 && Object.hasOwn(layout, kept[0]![0]) && Bun.deepEquals(layout[kept[0]![0]], kept[0]![1], true);
      return one ? [] : [{ i, got: row.data, want }];
    });
    expect(differ.slice(0, 3)).toEqual([]);
  });

  test("the trigger keeps the slice on every kind of write", async () => {
    const layout = {
      "1": { X: 0, Y: 0, t: 13, l: 3, id: 1 },
      "2": { X: 0, Y: 0, t: 17, l: 5, id: 2 },
      "3": { X: 0, Y: 0, t: 21, l: 2, id: 3, cU: 400 },
    };
    const [{ basesaveid: outpost }] = (await insertSave(em(), { baseid: "994811001", type: "outpost", buildingdata: layout })) as [
      { basesaveid: number },
    ];
    const [{ basesaveid: main }] = (await insertSave(em(), { baseid: MAIN_BASEID, type: "main", buildingdata: layout })) as [
      { basesaveid: number },
    ];
    // An insert: the outpost has its slice (the hatchery and the wall with a countdown), the main yard none.
    expect(await sliceOf(outpost)).toEqual({ v: 1, b: { "1": layout["1"], "3": layout["3"] } });
    expect(await sliceOf(main)).toBeNull();

    // An ORM flush that changes the layout.
    const fork = em();
    const entity = await fork.findOneOrFail(Save, { basesaveid: outpost });
    entity.buildingdata = { ...layout, "4": { X: 0, Y: 0, t: 15, l: 1, id: 4 } } as never;
    await fork.flush();
    expect(await sliceOf(outpost)).toEqual(expected({ ...layout, "4": { X: 0, Y: 0, t: 15, l: 1, id: 4 } }));

    // `nativeUpdate`, and hand-run SQL.
    await em().nativeUpdate(Save, { basesaveid: outpost }, { buildingdata: { "9": { t: 16, id: 9 } } as never });
    expect(await sliceOf(outpost)).toEqual({ v: 1, b: { "9": { t: 16, id: 9 } } });
    await sql(`UPDATE bym.save SET buildingdata = '{"5": {"t": 17, "cF": 20}}'::jsonb WHERE basesaveid = ?`, [outpost]);
    expect(await sliceOf(outpost)).toEqual({ v: 1, b: { "5": { t: 17, cF: 20 } } });

    // A write of other columns leaves it; a hand-set slice is put right.
    await sql(`UPDATE bym.save SET savetime = savetime + 5, monsters = '{"housed": {}}'::jsonb WHERE basesaveid = ?`, [outpost]);
    expect(await sliceOf(outpost)).toEqual({ v: 1, b: { "5": { t: 17, cF: 20 } } });
    await sql(`UPDATE bym.save SET mapdata = '{"v": 1, "b": {}}'::jsonb WHERE basesaveid = ?`, [outpost]);
    expect(await sliceOf(outpost)).toEqual({ v: 1, b: { "5": { t: 17, cF: 20 } } });

    // A type change: an outpost that becomes another kind of yard loses it, and back.
    await sql(`UPDATE bym.save SET type = 'tribe' WHERE basesaveid = ?`, [outpost]);
    expect(await sliceOf(outpost)).toBeNull();
    await sql(`UPDATE bym.save SET type = 'outpost' WHERE basesaveid = ?`, [outpost]);
    expect(await sliceOf(outpost)).toEqual({ v: 1, b: { "5": { t: 17, cF: 20 } } });

    // The migration's backfill statement fills a row that has none.
    await sql(`ALTER TABLE bym.save DISABLE TRIGGER save_sync_mapdata`);
    try {
      await sql(`UPDATE bym.save SET mapdata = NULL WHERE basesaveid = ?`, [outpost]);
    } finally {
      await sql(`ALTER TABLE bym.save ENABLE TRIGGER save_sync_mapdata`);
    }
    expect(await sliceOf(outpost)).toBeNull();
    await sql(`UPDATE bym.save SET mapdata = NULL WHERE type = 'outpost' AND mapdata IS NULL AND saveuserid = ?`, [OWNER]);
    expect(await sliceOf(outpost)).toEqual({ v: 1, b: { "5": { t: 17, cF: 20 } } });
  });

  test("the map's outposts read from slices answer as the whole rows, at many moments", async () => {
    const rand = seeded(1_811);
    const [{ basesaveid: main }] = (await insertSave(em(), {
      baseid: MAIN_BASEID,
      type: "main",
      buildingdata: {},
      academy: { C1: { level: 3 }, C4: { level: 2 } },
      storedata: { HOD: { q: 1, e: 1_790_050_000 } },
    })) as [{ basesaveid: number }];
    const ids: number[] = [];
    const savetimes: number[] = [];
    // Layouts with an entry that is not a building make today's catch-up throw (the slice keeps
    // them, so it throws alike: `mapOutpostsEquivalence.test.ts`); here every row reads.
    const reads = (layout: unknown) => !isObject(layout) || Object.values(layout).every(isObject);
    for (let i = 0; i < 150; ) {
      const { row } = armyShapedOutpost(rand);
      if (!reads(row.buildingdata)) continue;
      const [{ basesaveid }] = (await insertSave(em(), {
        baseid: `994811${String(100 + ids.length)}`,
        type: "outpost",
        buildingdata: row.buildingdata,
        buildinghealthdata: row.buildinghealthdata,
        savetime: row.savetime,
        monsters: row.monsters,
        storedata: row.storedata,
        academy: row.academy,
        resources: row.resources,
        mapversion: row.mapversion,
        points: row.points,
      })) as [{ basesaveid: number }];
      ids.push(basesaveid);
      savetimes.push(row.savetime);
      i++;
    }
    // Every outpost got its slice on insert.
    const missing = await sql<{ n: number }>(`SELECT count(*)::int AS n FROM bym.save WHERE saveuserid = ? AND type = 'outpost' AND mapdata IS NULL`, [OWNER]);
    expect(missing[0]!.n).toBe(0);

    const owner = async () => (await em().findOne(Save, { basesaveid: main }, { fields: ["academy", "storedata"] })) as never;
    const compare = async (now: number) => {
      postgres.em = em();
      const answer = await ownOutpostsNow([...ids, 99_999_999], owner, now);
      postgres.em = em();
      const monsters = await monstersForMapMany(ids, owner, now);
      const workers = await outpostWorkerSaves(em(), ids, now);
      expect(answer.monsters.size).toBe(ids.length);
      const differ = ids.filter((id) => !Bun.deepEquals(answer.monsters.get(id), monsters.get(id), true));
      expect(differ.slice(0, 3)).toEqual([]);
      expect([...answer.idle].sort()).toEqual([...workers.idle].sort());
      expect([...answer.busy].sort()).toEqual([...workers.busy].sort());
    };
    const base = Math.min(...savetimes);
    for (const offset of [0, 60, 3_600, 7_200, 86_400, 3 * 86_400, 9 * 86_400, 45 * 86_400]) await compare(base + offset + rand.int(0, 59));

    // Rows with no slice, or one of another format, are read whole.
    await sql(`ALTER TABLE bym.save DISABLE TRIGGER save_sync_mapdata`);
    try {
      await sql(`UPDATE bym.save SET mapdata = NULL WHERE basesaveid = ANY(?::int[])`, [`{${ids.slice(0, 50).join(",")}}`]);
      await sql(`UPDATE bym.save SET mapdata = '{"v": 0, "b": {}}'::jsonb WHERE basesaveid = ANY(?::int[])`, [`{${ids.slice(50, 65).join(",")}}`]);
      // No `b`, a `v` that is a string, not an object: not trusted either.
      await sql(`UPDATE bym.save SET mapdata = '{"v": 1}'::jsonb WHERE basesaveid = ANY(?::int[])`, [`{${ids.slice(65, 72).join(",")}}`]);
      await sql(`UPDATE bym.save SET mapdata = '{"v": "1", "b": {}}'::jsonb WHERE basesaveid = ANY(?::int[])`, [`{${ids.slice(72, 77).join(",")}}`]);
      await sql(`UPDATE bym.save SET mapdata = '[1]'::jsonb WHERE basesaveid = ANY(?::int[])`, [`{${ids.slice(77, 80).join(",")}}`]);
    } finally {
      await sql(`ALTER TABLE bym.save ENABLE TRIGGER save_sync_mapdata`);
    }
    for (const offset of [600, 2 * 86_400]) await compare(base + offset);
  });
});
