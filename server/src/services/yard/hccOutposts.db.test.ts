import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { MikroORM } from "@mikro-orm/postgresql";

import ormConfig from "../../mikro-orm.config.js";
import { hccBuildingIds, hccListRows, planHccOutposts } from "./hccOutposts.js";

/**
 * The HCC yard list's cut-down read (`HCC_LIST_SQL`, 17 Dec 2026) on a real
 * Postgres: over outposts of every shape (an HCC at each level, one still
 * building, `t` saved as text, no HCC, a `buildingdata` that is an array or
 * null, queues in `hcc` and `h`, a `monsters` that is null or an array), the
 * list and the "still building" ids from the cut-down rows are the ones the
 * whole rows give, and only the player's own outposts come back.
 *
 * Opt-in: runs only when SAVE_TEST_DB names a throwaway database with every
 * migration applied (never `bym`). Rows belong to user 994_701 (baseids
 * `994701…`) and are deleted afterwards.
 */
const dbName = process.env.SAVE_TEST_DB;

const OWNER = 994_701;
const OTHER = 994_702;
const WORLD = "99470100-0000-4000-8000-000000000001";

const hcc = (extra: Record<string, unknown>) => ({ id: 6, t: 16, X: 300, Y: 0, ...extra });
const other = (id: number, t: number | string) => ({ id, t, X: id * 10, Y: 0, l: 2, hp: 100 });
const queues = { hcc: [["C1", 12, 1], ["C2", 3, 1]], h: [["C1", 0, [["C3", 4]], 1], ["", 0, [], 1]], housed: { C1: 40 }, hid: [1, 2] };

/** Each outpost's buildingdata and monsters. */
const SHAPES: { buildingdata: unknown; monsters: unknown }[] = [
  { buildingdata: { "1": other(1, 13), "6": hcc({ l: 3 }), "7": other(7, 15) }, monsters: queues },
  { buildingdata: { "6": hcc({ l: 2 }), "9": other(9, 160) }, monsters: { housed: { C1: 3 } } },
  { buildingdata: { "6": hcc({ cB: 300, cL: 3600 }) }, monsters: queues },
  { buildingdata: { "6": { ...hcc({ l: 1 }), t: "16" }, "12": other(12, "16x") }, monsters: { hcc: [["C1", 5]] } },
  { buildingdata: { "6": hcc({ l: 1 }), "8": hcc({ l: 3 }) }, monsters: null },
  { buildingdata: { "1": other(1, 13), "2": other(2, 1) }, monsters: queues },
  { buildingdata: [hcc({ l: 3 }), other(2, 1)], monsters: [1, 2] },
  { buildingdata: null, monsters: { h: "text" } },
  { buildingdata: {}, monsters: {} },
  { buildingdata: { "6": hcc({ l: 3, cB: 0 }), "x": 5, "y": null }, monsters: { h: [["C2", 0, [], 1]] } },
];

describe.skipIf(!dbName)("the HCC yard list's cut-down read on a real database", () => {
  let orm: MikroORM;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sql = <R = Record<string, any>>(query: string, params: unknown[] = []) => orm.em.fork().execute<R[]>(query, params);
  const clear = () => sql(`DELETE FROM bym.save WHERE saveuserid IN (?, ?)`, [OWNER, OTHER]);
  const insert = (userid: number, baseid: string, shape: { buildingdata: unknown; monsters: unknown }) =>
    sql(
      `INSERT INTO bym.save (userid, saveuserid, baseid, type, mapversion, points, basevalue, createtime, savetime, name,
                             credits, attacks, outposts, buildingdata, monsters, worldid, takeover_date, created_at, lastupdate_at)
       VALUES (?, ?, ?, 'outpost', 2, '0', '0', 0, 0, 'zz_hcclist', 0, '[]', '[]', ?::jsonb, ?::jsonb, ?, now(), now(), now())`,
      [
        userid,
        userid,
        baseid,
        shape.buildingdata === null ? null : JSON.stringify(shape.buildingdata),
        shape.monsters === null ? null : JSON.stringify(shape.monsters),
        WORLD,
      ],
    );

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("SAVE_TEST_DB must be a throwaway database, not bym");
    orm = await MikroORM.init({ ...ormConfig, dbName, debug: false, pool: { min: 0, max: 2 } });
    await clear();
  });
  afterAll(async () => {
    if (!orm) return;
    await clear();
    await orm.close(true);
  });

  test("lists and catches up the same outposts as the whole rows, and reads only the player's own", async () => {
    const ids = SHAPES.map((_, i) => `9947010${i}`);
    for (const [i, shape] of SHAPES.entries()) await insert(OWNER, ids[i]!, shape);
    await insert(OTHER, "99470299", SHAPES[0]!);
    const main = {
      buildingdata: { "6": { ...hcc({ l: 3 }), x: 300, y: 0 } },
      outposts: [...ids, "99470299"].map((id, i): [number, number, string] => [i, 0, id]),
    };

    const cut = await hccListRows(orm.em.fork(), OWNER, [...ids, "99470299"]);
    const whole = await sql(
      `SELECT baseid, worldid, buildingdata, monsters FROM bym.save WHERE baseid IN (SELECT jsonb_array_elements_text(?::jsonb)) AND userid = ? AND type = 'outpost'`,
      [JSON.stringify([...ids, "99470299"]), OWNER],
    );
    expect(cut.map((row) => row.baseid).sort()).toEqual(ids.sort());
    expect(planHccOutposts(main, cut)).toEqual(planHccOutposts(main, whole));
    expect(hccBuildingIds(cut).sort()).toEqual(hccBuildingIds(whole).sort());
    // The list is not empty-handed: levels, a queue and one still building all show.
    const report = planHccOutposts(main, cut).yards;
    expect(report.map((yard) => yard.hcc)).toContain(3);
    expect(report.some((yard) => yard.queued > 0)).toBe(true);
    expect(hccBuildingIds(cut)).toEqual([ids[2]!]);
    // Only the HCC entries came back.
    expect(Object.keys(cut.find((row) => row.baseid === ids[0])!.buildingdata ?? {})).toEqual(["6"]);
  });

  test("no outposts asks nothing", async () => {
    expect(await hccListRows(orm.em.fork(), OWNER, [])).toEqual([]);
  });
});
