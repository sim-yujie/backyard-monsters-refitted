import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { MikroORM } from "@mikro-orm/postgresql";

import { Migration20270116_AddLoginTipToSave } from "../../database/migrations/20270116_AddLoginTipToSave.js";
import ormConfig from "../../mikro-orm.config.js";
import { markLoginTipShown, quietLoginTips, readLoginTip, TIP_EVERY_S } from "./loginTip.js";

/**
 * The login tip's one write against a real Postgres: the migration (run
 * twice), one row written once in half an hour however many devices say so at once, and
 * no other column or row touched.
 *
 * Opt-in: runs only when SAVE_TEST_DB names a throwaway database with every
 * migration applied (never `bym`). Players 994_911 and 994_912, made and
 * removed here.
 */
const dbName = process.env.SAVE_TEST_DB;
const PLAYER = 994_911;
const OTHER = 994_912;
const NOW = 1_800_000_000;

describe.skipIf(!dbName)("the login tip's memory on a real database", () => {
  let orm: MikroORM;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sql = <R = Record<string, any>>(query: string, params: unknown[] = []) => orm.em.fork().execute<R[]>(query, params);
  const cleanUp = async () => {
    await sql(`UPDATE bym."user" SET save_basesaveid = NULL WHERE userid IN (?, ?)`, [PLAYER, OTHER]);
    await sql(`DELETE FROM bym.save WHERE saveuserid IN (?, ?)`, [PLAYER, OTHER]);
    await sql(`DELETE FROM bym."user" WHERE userid IN (?, ?)`, [PLAYER, OTHER]);
  };
  const saveOf = async (userid: number, type = "main") =>
    (await sql(`SELECT logintip, credits, savetime FROM bym.save WHERE saveuserid = ? AND type = ?`, [userid, type]))[0]!;
  const show = (kind: "locker" | "academy", now: number) => markLoginTipShown(orm.em.fork(), PLAYER, kind, now);

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("SAVE_TEST_DB must be a throwaway database, not bym");
    orm = await MikroORM.init({ ...ormConfig, dbName, debug: false, pool: { min: 0, max: 4 } });
  });
  beforeEach(async () => {
    await cleanUp();
    for (const userid of [PLAYER, OTHER]) {
      await sql(
        `INSERT INTO bym."user" (userid, username, email, password, blocked_users) VALUES (?, ?, ?, 'x', '[]')`,
        [userid, `zz_tip_${userid}`, `zz_tip_${userid}@test.invalid`],
      );
      for (const type of ["main", "outpost"]) {
        await sql(
          `INSERT INTO bym.save (userid, saveuserid, baseid, type, mapversion, points, basevalue, createtime, savetime, name,
                                 credits, attacks, outposts, buildingdata, monsters, takeover_date, created_at, lastupdate_at)
           VALUES (?, ?, ?, ?, 2, '0', '0', 0, 77, 'zz_tip', 55, '[]', '[]', '{}', '{}', now(), now(), now())`,
          [userid, userid, `${userid}${type === "main" ? 1 : 2}`, type],
        );
      }
      await sql(`UPDATE bym."user" SET save_basesaveid = (SELECT basesaveid FROM bym.save WHERE saveuserid = ? AND type = 'main') WHERE userid = ?`, [userid, userid]);
    }
  });
  afterAll(async () => {
    if (!orm) return;
    await cleanUp();
    await orm.close(true);
  });

  test("the migration can run again", async () => {
    const migration = new Migration20270116_AddLoginTipToSave(orm.em.getDriver(), orm.config);
    await migration.up();
    for (const query of migration.getQueries()) await sql(String(query));
  });

  test("two devices at once: one write", async () => {
    const wrote = await Promise.all([show("locker", NOW), show("academy", NOW), show("locker", NOW)]);
    expect(wrote.filter(Boolean)).toHaveLength(1);
    const { logintip } = await saveOf(PLAYER);
    expect(readLoginTip(logintip).last).toBe(NOW);
    expect(Object.keys(readLoginTip(logintip).kinds)).toHaveLength(1);
  });

  test("the next tip joins the first and keeps the player's no for today; nothing else changes", async () => {
    expect(await show("locker", NOW)).toBe(true);
    await quietLoginTips(orm.em.fork(), PLAYER, NOW + 5);
    expect(await show("academy", NOW + TIP_EVERY_S - 1)).toBe(false);
    expect(await show("academy", NOW + TIP_EVERY_S)).toBe(true);
    const main = await saveOf(PLAYER);
    expect(readLoginTip(main.logintip)).toEqual({ last: NOW + TIP_EVERY_S, kinds: { locker: NOW, academy: NOW + TIP_EVERY_S }, quiet: NOW + 5 });
    expect([Number(main.credits), Number(main.savetime)]).toEqual([55, 77]);
    expect((await saveOf(PLAYER, "outpost")).logintip).toBeNull();
    expect((await saveOf(OTHER)).logintip).toBeNull();
  });
});
