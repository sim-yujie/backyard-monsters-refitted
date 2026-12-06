import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, setSystemTime, test } from "bun:test";
import { activeLandFeature } from "./landFeature.js";
import { LockMode, FlushMode } from "@mikro-orm/core";
import { WorldMapCell } from "../../../database/models/worldmapcell.model.js";
import { World } from "../../../database/models/world.model.js";
import { catchUpLockedOutpost } from "../../../controllers/yard/yardAction.js";
import type { User } from "../../../database/models/user.model.js";
import { getCurrentDateTime } from "../../../utils/getCurrentDateTime.js";
import { readAchievements } from "../../achievements/state.js";
import { type EntityManager, MikroORM } from "@mikro-orm/postgresql";

import ormConfig from "../../../mikro-orm.config.js";
import { Save } from "../../../database/models/save.model.js";
import { Migration20261211_AddOutpostIncomeData } from "../../../database/migrations/20261211_AddOutpostIncomeData.js";
import { realShapedOutpost, SAVED_AT, seeded, sliceLikeSql } from "../../../testing/outpostIncome.js";
import type { BuildingDataMap } from "../../../types/BuildingData.js";
import { INCOME_DATA_VERSION, outpostIncomes, outpostTimeline, autobankYard, payAutobank, sliceBuildings } from "./autobank.js";

/**
 * The outpost income slice on a real Postgres (server fix 4, beta 10): the
 * trigger from migration `20261211_AddOutpostIncomeData` keeps
 * `save.incomedata` on every kind of write, its function keeps exactly what
 * `sliceLikeSql` says (the rule the parity test in `outpostIncomeSlice.test.ts`
 * proves pays the same), the migration's backfill fills rows that have none,
 * and the payout over 80 real-shaped outposts reads slices only and answers
 * as the whole rows do.
 *
 * Opt-in: runs only when OUTPOST_INCOME_TEST_DB names a throwaway database
 * with the `bym` schema and migrations applied, and refuses the shared `bym`.
 * Its rows belong to user 994_601 (baseids `994601…`).
 */
const dbName = process.env.OUTPOST_INCOME_TEST_DB;

const OWNER = 994_601;
const MAIN_BASEID = "99460100";
const WORLD = "99460100-0000-4000-8000-000000000001";

/** Every column the payout and these tests set; the rest take their defaults. */
const insertSave = (
  em: EntityManager,
  row: { baseid: string; type: string; buildingdata?: unknown; buildinghealthdata?: unknown; savetime?: number | null; outposts?: unknown }
) =>
  em.execute<{ basesaveid: number }[]>(
    `INSERT INTO bym.save (userid, saveuserid, baseid, type, mapversion, points, basevalue, createtime, savetime, name,
                           credits, attacks, outposts, buildingdata, buildinghealthdata, takeover_date, created_at, lastupdate_at)
     VALUES (?, ?, ?, ?, 2, '0', '0', ?, ?, 'zz_income', 0, '[]', ?::jsonb, ?::jsonb, ?::jsonb, now(), now(), now())
     RETURNING basesaveid`,
    [
      OWNER,
      OWNER,
      row.baseid,
      row.type,
      SAVED_AT - 86_400,
      row.savetime ?? SAVED_AT,
      JSON.stringify(row.outposts ?? []),
      row.buildingdata == null ? null : JSON.stringify(row.buildingdata),
      row.buildinghealthdata == null ? null : JSON.stringify(row.buildinghealthdata),
    ]
  );

describe.skipIf(!dbName)("the outpost income slice on a real database", () => {
  let orm: MikroORM;
  const em = () => orm.em.fork();
  const sql = <R = Record<string, any>>(query: string, params: unknown[] = []) => em().execute<R[]>(query, params);
  const sliceOf = async (basesaveid: number) =>
    (await sql<{ incomedata: unknown }>(`SELECT incomedata FROM bym.save WHERE basesaveid = ?`, [basesaveid]))[0]!.incomedata;
  const expected = (buildingdata: unknown) => ({ v: INCOME_DATA_VERSION, b: sliceLikeSql(buildingdata) ?? null });
  const clear = async () => {
    await sql(`DELETE FROM bym.notification WHERE userid = ?`, [OWNER]);
    await sql(`DELETE FROM bym.save WHERE saveuserid = ?`, [OWNER]);
    await sql(`DELETE FROM bym.world_map_cell WHERE world_id = ?`, [WORLD]);
    await sql(`DELETE FROM bym.world WHERE uuid = ?`, [WORLD]);
  };

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("OUTPOST_INCOME_TEST_DB must be a throwaway database, not bym");
    orm = await MikroORM.init({ ...ormConfig, dbName, debug: false, pool: { min: 0, max: 2 } });
  });
  /**
   * The clock is frozen for every test here. Several tests do the same work
   * twice (a plain path and the managed reader) and compare the whole stored
   * row, and `Save.syncEmpirePoints` stamps `empirepointsat` from
   * `Date.now()`: when the two runs landed either side of a second boundary
   * the rows differed by one second and CI failed (run 47619880964, 6 Dec
   * 2026). Frozen at the real current second, so the database's own `now()`
   * and the server's clock still tell the same time.
   */
  beforeEach(() => setSystemTime(new Date(Math.floor(Date.now() / 1000) * 1000)));
  afterEach(() => setSystemTime());
  beforeEach(clear);
  afterAll(async () => {
    if (!orm) return;
    await clear();
    await orm.close(true);
  });

  test("the function keeps exactly what the slice rule keeps, and never raises", async () => {
    const rand = seeded(42);
    const cases: unknown[] = [null, {}, [], "text", 5, true, '{"1":{"t":1}}', [{ t: 1 }, { t: 9 }]];
    for (let i = 0; i < 300; i++) cases.push(realShapedOutpost(rand).buildingdata);
    cases.push({
      a: { t: 1e300 },
      b: { t: 4.5 },
      d: { t: 0.5 },
      e: { t: 4.50001 },
      f: { t: "1e999" },
      g: { t: { nested: 1 } },
    });
    const rows = await sql<{ ord: string; data: unknown }>(
      `SELECT ord, bym.outpost_income_data(CASE WHEN jsonb_typeof(x) = 'null' THEN NULL ELSE x END) AS data
       FROM jsonb_array_elements(?::jsonb) WITH ORDINALITY AS t(x, ord) ORDER BY ord`,
      [JSON.stringify(cases)]
    );
    expect(rows).toHaveLength(cases.length);
    const differ = rows.flatMap((row, i) => {
      // Compared after the same JSON round trip the column puts it through.
      const want = expected(JSON.parse(JSON.stringify(cases[i] ?? null)));
      return Bun.deepEquals(row.data, want, true) ? [] : [{ i, got: row.data, want }];
    });
    expect(differ.slice(0, 3)).toEqual([]);
  });

  test("the trigger keeps the slice on every kind of write", async () => {
    // Live rows keep the position as `X`/`Y`, not the type's `x`/`y`.
    const layout = {
      "1": { X: 0, Y: 0, t: 1, l: 3, id: 1 },
      "2": { X: 0, Y: 0, t: 17, l: 5, id: 2 },
      "3": { X: 0, Y: 0, t: 4, l: 2, id: 3, cU: 400 },
    } as unknown as BuildingDataMap;
    const [{ basesaveid: outpost }] = (await insertSave(em(), { baseid: "994601001", type: "outpost", buildingdata: layout })) as [
      { basesaveid: number },
    ];
    const [{ basesaveid: main }] = (await insertSave(em(), { baseid: MAIN_BASEID, type: "main", buildingdata: layout })) as [
      { basesaveid: number },
    ];
    // An insert: the outpost has its slice, the main yard none.
    expect(await sliceOf(outpost)).toEqual(expected(layout));
    expect(await sliceOf(main)).toBeNull();

    // An ORM flush that changes the layout.
    const fork = em();
    const save = await fork.findOneOrFail(Save, { basesaveid: outpost });
    save.buildingdata = { ...save.buildingdata, "4": { X: 1, Y: 1, t: 2, l: 7, id: 4 } } as unknown as BuildingDataMap;
    await fork.flush();
    expect(await sliceOf(outpost)).toEqual(expected(save.buildingdata));
    expect((await sliceOf(outpost)) as { b: object }).toMatchObject({ b: { "4": { t: 2 } } });

    // One flush writing the main yard and the outpost together, as an outpost
    // action does (the ORM may batch the two rows into one statement).
    const both = em();
    const bothOutpost = await both.findOneOrFail(Save, { basesaveid: outpost });
    const bothMain = await both.findOneOrFail(Save, { basesaveid: main });
    bothOutpost.buildingdata = { ...bothOutpost.buildingdata, "5": { X: 2, Y: 2, t: 3, l: 4, id: 5 } } as unknown as BuildingDataMap;
    bothMain.buildingdata = { ...bothMain.buildingdata, "6": { X: 3, Y: 3, t: 1, l: 2, id: 6 } } as unknown as BuildingDataMap;
    await both.flush();
    expect(await sliceOf(outpost)).toEqual(expected(bothOutpost.buildingdata));
    expect((await sliceOf(outpost)) as { b: object }).toMatchObject({ b: { "5": { t: 3 } } });
    expect(await sliceOf(main)).toBeNull();
    save.buildingdata = bothOutpost.buildingdata;

    // An ORM flush that leaves the layout alone keeps it.
    const other = em();
    const again = await other.findOneOrFail(Save, { basesaveid: outpost });
    again.savetime = SAVED_AT + 5;
    await other.flush();
    expect(await sliceOf(outpost)).toEqual(expected(save.buildingdata));

    // nativeUpdate, which no entity hook sees.
    const native = { "9": { X: 0, Y: 0, t: 3, l: 9, id: 9 }, "10": { X: 0, Y: 0, t: 24, l: 1, id: 10 } };
    await em().nativeUpdate(Save, { basesaveid: outpost }, { buildingdata: native });
    expect(await sliceOf(outpost)).toEqual(expected(native));

    // Hand-run SQL, and a write of the slice itself, which is worked out again.
    await sql(`UPDATE bym.save SET buildingdata = jsonb_set(buildingdata, '{11}', '{"t":1,"id":11,"l":1}') WHERE basesaveid = ?`, [outpost]);
    await sql(`UPDATE bym.save SET incomedata = '{"v":1,"b":{}}' WHERE basesaveid = ?`, [outpost]);
    const handRun = { ...native, "11": { t: 1, id: 11, l: 1 } };
    expect(await sliceOf(outpost)).toEqual(expected(handRun));

    // A yard that stops being an outpost loses it; a tribe taken over gets one.
    await sql(`UPDATE bym.save SET type = 'tribe' WHERE basesaveid = ?`, [outpost]);
    expect(await sliceOf(outpost)).toBeNull();
    const taken = em();
    const tribe = await taken.findOneOrFail(Save, { basesaveid: outpost });
    tribe.type = "outpost";
    await taken.flush();
    expect(await sliceOf(outpost)).toEqual(expected(handRun));

    // A layout stored double-encoded, as a string, is kept as it stands.
    await sql(`UPDATE bym.save SET buildingdata = to_jsonb(?::text) WHERE basesaveid = ?`, [JSON.stringify(layout), outpost]);
    expect(await sliceOf(outpost)).toEqual({ v: INCOME_DATA_VERSION, b: JSON.stringify(layout) });
  });

  test("the migration runs again without harm and fills the outposts with no slice", async () => {
    const layout = { "1": { X: 0, Y: 0, t: 2, l: 4, id: 1 }, "2": { X: 0, Y: 0, t: 17, l: 5, id: 2 } };
    const [{ basesaveid }] = (await insertSave(em(), { baseid: "994601002", type: "outpost", buildingdata: layout })) as [
      { basesaveid: number },
    ];
    // A row from before the column: the trigger is off while it is emptied.
    await em().transactional(async (tx) => {
      await tx.execute(`ALTER TABLE bym.save DISABLE TRIGGER save_sync_incomedata`);
      await tx.execute(`UPDATE bym.save SET incomedata = NULL WHERE basesaveid = ?`, [basesaveid]);
      await tx.execute(`ALTER TABLE bym.save ENABLE TRIGGER save_sync_incomedata`);
    });
    expect(await sliceOf(basesaveid)).toBeNull();

    const migration = new Migration20261211_AddOutpostIncomeData(orm.em.getDriver(), orm.config);
    await migration.up();
    await em().transactional(async (tx) => {
      for (const query of migration.getQueries()) await tx.execute(query as string);
    });
    expect(await sliceOf(basesaveid)).toEqual(expected(layout));
  });

  test("the payout over 80 real-shaped outposts reads only slices and pays what the whole rows pay", async () => {
    const rand = seeded(80);
    const baseids: string[] = [];
    for (let i = 0; i < 80; i++) {
      const outpost = realShapedOutpost(rand);
      const baseid = `9946010${String(100 + i)}`;
      baseids.push(baseid);
      await insertSave(em(), { baseid, type: "outpost", ...outpost });
    }
    const seedCells = em();
    const world = new World();
    world.uuid = WORLD;
    seedCells.persist(world);
    for (const [i, baseid] of baseids.entries()) {
      const cell = new WorldMapCell(world, i, 0, 100);
      Object.assign(cell, { baseid, uid: OWNER, base_type: 3, map_version: 2 });
      seedCells.persist(cell);
    }
    await seedCells.flush();
    const outposts = baseids.map((baseid, i) => [100 + i, 100, baseid]);
    await insertSave(em(), { baseid: MAIN_BASEID, type: "main", buildingdata: {}, outposts });
    const main = await em().findOneOrFail(Save, { saveuserid: OWNER, type: "main" });

    // The whole rows, read as the payout read them before the slice.
    const whole = await em().find(
      Save,
      { saveuserid: OWNER, type: "outpost" },
      { fields: ["baseid", "buildingdata", "buildinghealthdata", "savetime"] as never }
    );
    expect(whole).toHaveLength(80);

    for (const now of [SAVED_AT - 100_000, SAVED_AT, SAVED_AT + 3_600, SAVED_AT + 100_000, SAVED_AT + 3 * 86_400]) {
      const fields: unknown[] = [];
      const fork = em();
      const recording = new Proxy(fork, {
        get(target, property) {
          if (property === "createQueryBuilder") {
            return (entity: typeof Save) => {
              const qb = target.createQueryBuilder(entity);
              const select = qb.select.bind(qb);
              qb.select = ((columns: never) => {
                if (entity === Save) fields.push(columns);
                return select(columns);
              }) as typeof qb.select;
              return qb;
            };
          }
          const value = Reflect.get(target, property);
          return typeof value === "function" ? value.bind(target) : value;
        },
      });
      const answer = await outpostIncomes(recording as EntityManager, main, now);

      expect(fork.getUnitOfWork().getIdentityMap().values()).toHaveLength(0);
      expect(fields).toHaveLength(1);
      expect(fields[0]).not.toContain("buildingdata");
      const rates: typeof answer.rates = {};
      const changes: unknown[] = [];
      for (const row of whole) {
        // The same 80 cells, read without hydrating them in the payout EM.
        const i = baseids.indexOf(row.baseid);
        const timeline = outpostTimeline(row, 100, activeLandFeature(WORLD, i, 0, 100), now);
        rates[row.baseid] = timeline.rate;
        changes.push(...timeline.changes);
      }
      const order = (list: unknown[]) => [...list].map((item) => JSON.stringify(item)).sort();
      expect(answer.rates).toEqual(rates);
      expect(order(answer.changes)).toEqual(order(changes));
    }
  });

  const fixture = async () => {
    const baseids = ["994601801", "994601802", "994601803"];
    for (const baseid of baseids) await insertSave(em(), {
      baseid, type: "outpost", buildingdata: { "1": { id: 1, t: 1, l: 3, X: 0, Y: 0 } }, buildinghealthdata: {},
    });
    await insertSave(em(), { baseid: MAIN_BASEID, type: "main", buildingdata: {}, outposts: baseids.map((id, i) => [i, 0, id]) });
    await sql(`UPDATE bym.save SET resources = '{"r1":0,"r2":0,"r3":0,"r4":0}',
      buildingresources = ?::jsonb, storedata = '{}', worldid = ?, achievements = ?::jsonb WHERE saveuserid = ?`,
    [JSON.stringify({ t: SAVED_AT }), WORLD, JSON.stringify({ v: 1, s: {}, c: {}, backfilledAt: 1 }), OWNER]);
    const fork = em();
    const world = new World();
    world.uuid = WORLD;
    fork.persist(world);
    for (const [i, baseid] of baseids.entries()) {
      const cell = new WorldMapCell(world, i, 0, [100, 125, 250][i]);
      Object.assign(cell, { baseid, uid: OWNER, base_type: 3, map_version: 2 });
      fork.persist(cell);
    }
    await fork.flush();
    return baseids;
  };

  // Frozen pre-projection reader: managed slice rows, managed full fallback,
  // and managed cells. Used as an independent payout/stored-state oracle.
  const legacy = async (tx: EntityManager, main: Save, now: number) => {
    const rows = await tx.find(Save, { baseid: { $in: main.outposts.map((p) => String(p[2])) }, saveuserid: OWNER, type: "outpost" },
      { fields: ["baseid", "mapversion", "incomedata", "buildinghealthdata", "savetime"] });
    const cells = await tx.find(WorldMapCell, { baseid: { $in: rows.map((r) => r.baseid) }, map_version: 2 });
    const rates: Record<string, ReturnType<typeof outpostTimeline>["rate"]> = {};
    const changes: ReturnType<typeof outpostTimeline>["changes"] = [];
    for (const row of rows) {
      if (row.mapversion === 3) continue;
      const buildings = (row as Save).buildingdata === undefined ? sliceBuildings(row.incomedata) : undefined;
      const income = buildings === undefined
        ? await tx.findOneOrFail(Save, row.basesaveid, { fields: ["buildingdata", "buildinghealthdata", "savetime"] })
        : { buildingdata: buildings, buildinghealthdata: row.buildinghealthdata, savetime: row.savetime };
      const cell = cells.find((c) => c.baseid === row.baseid);
      const timeline = outpostTimeline(income, cell?.terrainHeight ?? 100,
        cell ? activeLandFeature(cell.world.uuid, cell.x, cell.y, cell.terrainHeight) : 0, now);
      rates[row.baseid] = timeline.rate;
      changes.push(...timeline.changes);
    }
    return payAutobank(main, rates, now, [], changes);
  };
  // Compare every persisted column except the wall-clock update timestamp.
  const stored = async (tx = em()): Promise<Record<string, any>[]> => {
    const rows = await tx.execute<{ state: Record<string, any> }[]>(
      `SELECT to_jsonb(s) - 'lastupdate_at' AS state FROM bym.save s WHERE saveuserid = ? ORDER BY baseid`, [OWNER]);
    return rows.map(({ state }) => state);
  };

  test("valid, missing and invalid slices: payout and all stored state equal the managed reader", async () => {
    const ids = await fixture();
    await em().transactional(async (tx) => {
      await tx.execute(`ALTER TABLE bym.save DISABLE TRIGGER save_sync_incomedata`);
      await tx.execute(`UPDATE bym.save SET incomedata = NULL WHERE baseid = ?`, [ids[1]]);
      await tx.execute(`UPDATE bym.save SET incomedata = '{"v":999,"b":{}}' WHERE baseid = ?`, [ids[2]]);
      await tx.execute(`ALTER TABLE bym.save ENABLE TRIGGER save_sync_incomedata`);
    });
    let expected: Record<string, any>[] = [];
    let report: Awaited<ReturnType<typeof autobankYard>> = null;
    const rollback = new Error("oracle rollback");
    await expect(em().transactional(async (tx) => {
      const main = await tx.findOneOrFail(Save, { baseid: MAIN_BASEID });
      report = await legacy(tx, main, SAVED_AT + 3600);
      await tx.flush();
      expected = await stored(tx);
      throw rollback;
    })).rejects.toBe(rollback);
    await em().transactional(async (tx) => {
      const main = await tx.findOneOrFail(Save, { baseid: MAIN_BASEID });
      const size = tx.getUnitOfWork().getIdentityMap().values().length;
      expect(await autobankYard(tx, main, SAVED_AT + 3600)).toEqual(report);
      expect(tx.getUnitOfWork().getIdentityMap().values()).toHaveLength(size);
    });
    expect(await stored()).toEqual(expected);
  });

  test("cell projection keeps world coordinates for enabled land features without tracking cells", async () => {
    const ids = await fixture();
    const previous = process.env.MR2_LAND_FEATURES;
    process.env.MR2_LAND_FEATURES = "on";
    try {
      const fork = em();
      const main = await fork.findOneOrFail(Save, { baseid: MAIN_BASEID });
      const answer = await outpostIncomes(fork, main, SAVED_AT);
      for (const [i, id] of ids.entries()) {
        const row = await em().findOneOrFail(Save, { baseid: id });
        const height = [100, 125, 250][i]!;
        expect(answer.rates[id]).toEqual(outpostTimeline(row, height, activeLandFeature(WORLD, i, 0, height), SAVED_AT).rate);
      }
      expect(fork.getUnitOfWork().getIdentityMap().values()).toEqual([main]);
    } finally {
      if (previous === undefined) delete process.env.MR2_LAND_FEATURES;
      else process.env.MR2_LAND_FEATURES = previous;
    }
  });

  test("pending full/partial managed overrides and cells stay tracked; a later attack-target write persists", async () => {
    const ids = await fixture();
    await em().transactional(async (tx) => {
      tx.setFlushMode(FlushMode.COMMIT);
      const main = await tx.findOneOrFail(Save, { baseid: MAIN_BASEID });
      const target = await tx.findOneOrFail(Save, { baseid: ids[0] });
      target.buildingdata!["1"]!.l = 8;
      const partial = await tx.findOneOrFail(Save, { baseid: ids[1] }, { fields: ["buildinghealthdata"] });
      (partial as Save).buildinghealthdata = { "1": 0 };
      const cell = await tx.findOneOrFail(WorldMapCell, { baseid: ids[0] });
      cell.terrainHeight = 250;
      const before = tx.getUnitOfWork().getIdentityMap().values();
      const result = await outpostIncomes(tx, main, SAVED_AT);
      expect(result.rates[ids[0]!]).toEqual(outpostTimeline(target, 250, activeLandFeature(WORLD, 0, 0, 250), SAVED_AT).rate);
      expect(result.rates[ids[1]!]!.r1).toBe(0);
      expect(tx.getUnitOfWork().getIdentityMap().values()).toEqual(before);
      expect(await tx.findOneOrFail(Save, { baseid: ids[0] })).toBe(target);
      target.attackid = 12345;
      const later = await tx.findOneOrFail(Save, { baseid: ids[2] });
      later.attackid = 67890;
    });
    const rows = await stored();
    expect(rows.find((r) => r.baseid === ids[0])!.attackid).toBe(12345);
    expect(rows.find((r) => r.baseid === ids[0])!.buildingdata["1"].l).toBe(8);
    expect(rows.find((r) => r.baseid === ids[2])!.attackid).toBe(67890);
  });

  test("AUTO flushes queued deletes before projection; rollback leaves payout and targets unchanged", async () => {
    const ids = await fixture();
    const before = await stored();
    const rollback = new Error("rollback");
    await expect(em().transactional(async (tx) => {
      const main = await tx.findOneOrFail(Save, { baseid: MAIN_BASEID });
      const target = await tx.findOneOrFail(Save, { baseid: ids[0] });
      tx.remove(target);
      const answer = await outpostIncomes(tx, main, SAVED_AT + 60);
      expect(answer.rates[ids[0]!]).toBeUndefined();
      await autobankYard(tx, main, SAVED_AT + 3600);
      await tx.flush();
      throw rollback;
    })).rejects.toBe(rollback);
    expect(await stored()).toEqual(before);
  });

  test("concurrent owner actions serialize on the main lock and pay once", async () => {
    await fixture();
    let release!: () => void;
    let locked!: () => void;
    const held = new Promise<void>((r) => { locked = r; });
    const gate = new Promise<void>((r) => { release = r; });
    const run = (first: boolean) => em().transactional(async (tx) => {
      const main = await tx.findOneOrFail(Save, { baseid: MAIN_BASEID }, { lockMode: LockMode.PESSIMISTIC_WRITE, refresh: true });
      if (first) { locked(); await gate; }
      return autobankYard(tx, main, SAVED_AT + 60);
    });
    const first = run(true);
    await held;
    const second = run(false);
    release();
    const reports = await Promise.all([first, second]);
    expect(reports[0]!.paid.r1).toBeGreaterThan(0);
    expect(reports[1]!.paid.r1).toBe(0);
    expect((await stored()).find((r) => r.baseid === MAIN_BASEID)!.resources.r1).toBe(reports[0]!.paid.r1);
  });

  test("plain inputs see transaction-local writes, including a new untracked outpost", async () => {
    await fixture();
    const rollback = new Error("rollback new outpost");
    await expect(em().transactional(async (tx) => {
      const main = await tx.findOneOrFail(Save, { baseid: MAIN_BASEID });
      const baseid = "994601899";
      await insertSave(tx, { baseid, type: "outpost", buildingdata: { "1": { id: 1, t: 2, l: 5, X: 0, Y: 0 } } });
      main.outposts.push([9, 9, baseid]);
      const size = tx.getUnitOfWork().getIdentityMap().values().length;
      const answer = await outpostIncomes(tx, main, SAVED_AT);
      expect(answer.rates[baseid]!.r2).toBeGreaterThan(0);
      expect(tx.getUnitOfWork().getIdentityMap().values()).toHaveLength(size);
      throw rollback;
    })).rejects.toBe(rollback);
    expect(await em().findOne(Save, { baseid: "994601899" })).toBeNull();
  });

  test("own outpost catch-up persists its completion and the main achievement", async () => {
    const ids = await fixture();
    const now = getCurrentDateTime();
    await sql(`UPDATE bym.save SET savetime = ?, buildingdata = ?::jsonb WHERE baseid = ?`,
      [now - 100, JSON.stringify({ "1": { id: 1, t: 17, l: 1, X: 0, Y: 0, cB: 10 } }), ids[0]]);
    const fork = em();
    const main = await fork.findOneOrFail(Save, { baseid: MAIN_BASEID });
    const target = await fork.findOneOrFail(Save, { baseid: ids[0] });
    const answer = await catchUpLockedOutpost(fork, { userid: OWNER, save: main } as User, target);
    expect(answer.completed.length).toBeGreaterThan(0);
    const fresh = em();
    const saved = await fresh.findOneOrFail(Save, { baseid: ids[0] });
    expect(saved.buildingdata!["1"]!.cB ?? 0).toBe(0);
    expect(saved.savetime).toBeGreaterThanOrEqual(now);
    const owner = await fresh.findOneOrFail(Save, { baseid: MAIN_BASEID });
    expect(readAchievements(owner).s.blocksbuilt).toBeGreaterThan(0);
  });

});
