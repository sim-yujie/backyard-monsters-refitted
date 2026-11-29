import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { type EntityManager, MikroORM } from "@mikro-orm/postgresql";

import ormConfig from "../../../mikro-orm.config.js";
import { Save } from "../../../database/models/save.model.js";
import { Migration20261211_AddOutpostIncomeData } from "../../../database/migrations/20261211_AddOutpostIncomeData.js";
import { realShapedOutpost, SAVED_AT, seeded, sliceLikeSql } from "../../../testing/outpostIncome.js";
import type { BuildingDataMap } from "../../../types/BuildingData.js";
import { INCOME_DATA_VERSION, outpostIncomes, outpostTimeline } from "./autobank.js";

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
  const clear = () => sql(`DELETE FROM bym.save WHERE saveuserid = ?`, [OWNER]);

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("OUTPOST_INCOME_TEST_DB must be a throwaway database, not bym");
    orm = await MikroORM.init({ ...ormConfig, dbName, debug: false, pool: { min: 0, max: 2 } });
  });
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
          if (property === "find") {
            return (entity: unknown, where: unknown, options?: { fields?: unknown }) => {
              if (entity === Save) fields.push(options?.fields);
              return target.find(entity as never, where as never, options as never);
            };
          }
          const value = Reflect.get(target, property);
          return typeof value === "function" ? value.bind(target) : value;
        },
      });
      const answer = await outpostIncomes(recording as EntityManager, main, now);

      expect(fields).toHaveLength(1);
      expect(fields[0]).not.toContain("buildingdata");
      const rates: typeof answer.rates = {};
      const changes: unknown[] = [];
      for (const row of whole) {
        // No cells here: every outpost reads as height 100 on open land.
        const timeline = outpostTimeline(row, 100, 0, now);
        rates[row.baseid] = timeline.rate;
        changes.push(...timeline.changes);
      }
      const order = (list: unknown[]) => [...list].map((item) => JSON.stringify(item)).sort();
      expect(answer.rates).toEqual(rates);
      expect(order(answer.changes)).toEqual(order(changes));
    }
  });
});
