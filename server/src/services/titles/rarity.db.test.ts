import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { MikroORM } from "@mikro-orm/postgresql";

import ormConfig from "../../mikro-orm.config.js";
import { countTitleHolders, recountTitleRarity, setTitleHolders, titleHolders } from "./rarity.js";

/**
 * Title rarity's counts against a real Postgres: a holder is a player with
 * the title stored or proved by the game's data, counted once. The database
 * may hold other players, so each test reads the change its own players make.
 *
 * Opt-in: runs only when DASHBOARD_TEST_DB names a throwaway database with
 * every migration applied (never `bym`). Players are `raritytest_*`, account
 * numbers from 996321. Everything is deleted afterwards.
 */

const dbName = process.env.DASHBOARD_TEST_DB;

const STORED = 996321;
const PROVED = 996322;
const BOTH = 996323;
const ALL = [STORED, PROVED, BOTH];
const LIST = ALL.join(",");

describe.skipIf(!dbName)("title rarity counts on a real database", () => {
  let orm: MikroORM;
  const em = () => orm.em.fork();
  const sql = <R = Record<string, any>>(query: string, params: unknown[] = []) => em().execute<R[]>(query, params);

  const clean = async () => {
    for (const table of ["player_title", "inferno_progress", "event_clear"]) await sql(`DELETE FROM bym.${table} WHERE userid IN (${LIST})`);
    await sql(`UPDATE bym.save SET achievements = NULL WHERE userid IN (${LIST})`);
  };

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("DASHBOARD_TEST_DB must be a throwaway database, not bym");
    orm = await MikroORM.init({ ...ormConfig, dbName, debug: false, pool: { min: 0, max: 4 } });
    for (const userid of ALL) {
      const name = `raritytest_${userid}`;
      await sql(
        `INSERT INTO bym."user" (userid, username, email, password, blocked_users) VALUES (?, ?, ?, 'x', '[]') ON CONFLICT DO NOTHING`,
        [userid, name, `${name}@test.invalid`],
      );
      const [existing] = await sql(`SELECT basesaveid FROM bym.save WHERE userid = ? AND type = 'main'`, [userid]);
      const [row] = existing
        ? [existing]
        : await sql(
            `INSERT INTO bym.save (userid, saveuserid, baseid, type, points, basevalue, createtime, name, credits, attacks,
                                   takeover_date, created_at, lastupdate_at)
             VALUES (?, ?, ?, 'main', '0', '0', 0, 'yard', 0, '[]', now(), now(), now()) RETURNING basesaveid`,
            [userid, userid, `${userid}00`],
          );
      await sql(`UPDATE bym."user" SET save_basesaveid = ? WHERE userid = ?`, [row!.basesaveid, userid]);
    }
  });

  beforeEach(async () => {
    await clean();
    setTitleHolders();
  });

  afterAll(async () => {
    if (!orm) return;
    await clean();
    setTitleHolders();
    await sql(`UPDATE bym."user" SET save_basesaveid = NULL WHERE userid IN (${LIST})`);
    await sql(`DELETE FROM bym.save WHERE userid IN (${LIST})`);
    await sql(`DELETE FROM bym."user" WHERE userid IN (${LIST})`);
    await orm.close();
  });

  test("stored or proved holders count, each player once", async () => {
    const before = await countTitleHolders(em());
    // Fireproof: stored only, proved only, and both.
    await sql(`INSERT INTO bym.player_title (userid, title_id) VALUES (?, 'deep-diver'), (?, 'deep-diver')`, [STORED, BOTH]);
    await sql(`INSERT INTO bym.inferno_progress (userid, descent_passed_at) VALUES (?, now()), (?, now())`, [PROVED, BOTH]);
    // Champ Maker (achievement 4) from the main yard's record; Wave Breaker from an event clear.
    await sql(`UPDATE bym.save SET achievements = ?::jsonb WHERE userid = ? AND type = 'main'`, [
      JSON.stringify({ v: 1, s: {}, c: { "4": { at: 1, shiny: 15 } } }),
      PROVED,
    ]);
    await sql(`INSERT INTO bym.event_clear (userid, run_id, event_key, cleared_at) VALUES (?, 'wmi1-1', 'wmi1', 1)`, [STORED]);

    const after = await countTitleHolders(em());
    const delta = (id: string) => after.get(id)! - before.get(id)!;
    expect(delta("deep-diver")).toBe(3);
    expect(delta("monster-mentor")).toBe(1);
    expect(delta("wave-breaker")).toBe(1);
    expect(delta("beastmaster")).toBe(0);
    expect(after.size).toBe(38);
  });

  test("with INFERNO_NEXT off the Pit's title is not counted", async () => {
    await sql(`INSERT INTO bym.inferno_progress (userid, pit_destroyed) VALUES (?, '[1,1,1,1,1,1,1,1,1,1]')`, [PROVED]);
    expect((await countTitleHolders(em())).get("pit-boss")).toBeGreaterThanOrEqual(1);
    const before = process.env.INFERNO_NEXT;
    process.env.INFERNO_NEXT = "off";
    try {
      const off = await countTitleHolders(em());
      expect(off.has("pit-boss")).toBe(false);
      expect(off.size).toBe(37);
    } finally {
      process.env.INFERNO_NEXT = before;
    }
  });

  test("a recount keeps the counts and when they were taken", async () => {
    const at = new Date("2026-12-20T00:00:00Z");
    await recountTitleRarity(em(), at);
    const { holders, countedAt } = titleHolders();
    expect(countedAt).toEqual(at);
    expect(holders.size).toBe(38);
  });
});
