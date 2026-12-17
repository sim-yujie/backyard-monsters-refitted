import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { MikroORM } from "@mikro-orm/postgresql";

import ormConfig from "../../mikro-orm.config.js";
import { sqlAttackable, sqlMr2Attackable, type QuestFactsSave } from "./facts.js";
import { sqlCanGiftToday } from "./friends.js";

/**
 * The SQL behind "only offer a daily quest that can be done today"
 * (`facts.ts`) against a real Postgres: a friend who can still take a gift
 * today, and a player's yard in Map Room 2 reach or on the Map Room 1 list.
 *
 * Opt-in like `record.db.test.ts`: runs only when FRIENDS_TEST_DB names a
 * throwaway database with the `bym` schema (CI's `bym_ci`), never `bym`.
 * Its players are `zz_qf_*`, user ids 997_201 to 997_204, on a world of its own.
 */
const dbName = process.env.FRIENDS_TEST_DB;

const ME = 997_201;
const FRIEND = 997_202;
const NEAR = 997_203;
const FAR = 997_204;
const EVERYONE = [ME, FRIEND, NEAR, FAR];
const LIST = EVERYONE.join(",");
const WORLD = "zz-quest-facts-world";

const DAY = 24 * 60 * 60;
/** Thursday 2026-12-17 05:00 UTC. */
const T0 = Math.floor(Date.UTC(2026, 11, 17, 5) / 1000);
const DAY_END = Math.floor(Date.UTC(2026, 11, 18) / 1000);
const LEVEL_5_POINTS = "20000";
const HALL = { id: 0, t: 14, x: 0, y: 0, l: 3 };
const MAP_ROOM = { id: 1, t: 11, x: 0, y: 0, l: 1 };

/** Every yard's Flinger at level 1: 4 cells from a main yard. */
const flingers = async (baseids: readonly string[]) => new Map(baseids.map((id) => [id, 1]));

describe.skipIf(!dbName)("the quest facts on a real database", () => {
  let orm: MikroORM;
  const em = () => orm.em.fork();
  const sql = <R = Record<string, any>>(query: string, params: unknown[] = []) => em().execute<R[]>(query, params);

  const befriend = (a: number, b: number, since: number) =>
    sql(`INSERT INTO bym.friend (userid, friend_userid, created_at) VALUES (?, ?, ?), (?, ?, ?) ON CONFLICT DO NOTHING`, [
      a,
      b,
      new Date(since * 1000),
      b,
      a,
      new Date(since * 1000),
    ]);
  const gift = (from: number, to: number, day: string) =>
    sql(
      `INSERT INTO bym.friend_gift (from_userid, to_userid, resource, amount, gift_day, expires_at) VALUES (?, ?, 'r1', 1, ?::date, now())`,
      [from, to, day]
    );
  /** Puts `userid`'s main yard on the test world at (x, y), protected until `protectedUntil`. */
  const place = async (userid: number, x: number, y: number, protectedUntil = 0) => {
    const baseid = `${userid}00`;
    await sql(
      `INSERT INTO bym.world_map_cell (baseid, map_version, uid, x, y, base_type, terrain_height, world_id) VALUES (?, 2, ?, ?, ?, 2, 0, ?)`,
      [baseid, userid, x, y, WORLD]
    );
    await sql(`UPDATE bym.save SET protected = ?, worldid = ?, mapversion = 2, homebase = ? WHERE userid = ? AND type = 'main'`, [
      protectedUntil,
      WORLD,
      JSON.stringify([String(x), String(y)]),
      userid,
    ]);
  };
  const me = (): QuestFactsSave => ({
    userid: ME,
    type: "main",
    baseid: `${ME}00`,
    mapversion: 2,
    worldid: WORLD,
    homebase: ["100", "100"],
    outposts: [],
    flinger: 1,
    buildingdata: { "0": HALL, "1": MAP_ROOM },
  });

  const reset = async () => {
    await sql(`DELETE FROM bym.friend WHERE userid IN (${LIST}) OR friend_userid IN (${LIST})`);
    await sql(`DELETE FROM bym.friend_gift WHERE from_userid IN (${LIST}) OR to_userid IN (${LIST})`);
    await sql(`DELETE FROM bym.world_map_cell WHERE world_id = ?`, [WORLD]);
    await sql(`DELETE FROM bym.maproom WHERE userid IN (${LIST})`);
    await sql(
      `UPDATE bym.save SET buildingdata = ?, points = ?, basevalue = '0', type = 'main', protected = 0, mapversion = 1, worldid = NULL WHERE userid IN (${LIST})`,
      [JSON.stringify({ "0": HALL, "1": MAP_ROOM }), LEVEL_5_POINTS]
    );
  };

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("FRIENDS_TEST_DB must be a throwaway database, not bym");
    orm = await MikroORM.init({ ...ormConfig, dbName, debug: false, pool: { min: 0, max: 4 } });
    await sql(
      `INSERT INTO bym.world (uuid, name, player_count, map_version, created_at, lastupdate_at) VALUES (?, 'zz', 0, 2, now(), now()) ON CONFLICT DO NOTHING`,
      [WORLD]
    );
    for (const userid of EVERYONE) {
      const name = `zz_qf_${userid}`;
      await sql(
        `INSERT INTO bym."user" (userid, username, email, password, blocked_users) VALUES (?, ?, ?, 'x', '[]') ON CONFLICT DO NOTHING`,
        [userid, name, `${name}@test.invalid`]
      );
      const [existing] = await sql(`SELECT basesaveid FROM bym.save WHERE userid = ? AND type = 'main'`, [userid]);
      const basesaveid =
        existing?.basesaveid ??
        (
          await sql(
            `INSERT INTO bym.save (userid, saveuserid, baseid, type, points, basevalue, createtime, name, credits, attacks,
                                   takeover_date, created_at, lastupdate_at)
             VALUES (?, ?, ?, 'main', ?, '0', ?, 'yard', 0, '[]', now(), now(), now()) RETURNING basesaveid`,
            [userid, userid, `${userid}00`, LEVEL_5_POINTS, T0 - 30 * DAY]
          )
        )[0]!.basesaveid;
      await sql(`UPDATE bym."user" SET save_basesaveid = ? WHERE userid = ?`, [basesaveid, userid]);
    }
  });

  beforeEach(reset);

  afterAll(async () => {
    if (!orm) return;
    await reset();
    await sql(`UPDATE bym."user" SET save_basesaveid = NULL WHERE userid IN (${LIST})`);
    await sql(`DELETE FROM bym.save WHERE userid IN (${LIST})`);
    await sql(`DELETE FROM bym."user" WHERE userid IN (${LIST})`);
    await sql(`DELETE FROM bym.world WHERE uuid = ?`, [WORLD]);
    await orm.close(true);
  });

  test("a gift: a friend long enough, level 5+, not yet sent one today", async () => {
    expect(await sqlCanGiftToday(em(), ME, T0)).toBe(false);
    await befriend(ME, FRIEND, T0 - 5 * DAY);
    expect(await sqlCanGiftToday(em(), ME, T0)).toBe(true);
    await gift(ME, FRIEND, "2026-12-16");
    expect(await sqlCanGiftToday(em(), ME, T0)).toBe(true);
    await gift(ME, FRIEND, "2026-12-17");
    expect(await sqlCanGiftToday(em(), ME, T0)).toBe(false);
    // A gift from the friend to the player changes nothing.
    await gift(FRIEND, ME, "2026-12-17");
    expect(await sqlCanGiftToday(em(), FRIEND, T0)).toBe(false);
    expect(await sqlCanGiftToday(em(), ME, T0 + DAY)).toBe(true);
  });

  test("Map Room 2: another player's yard in reach, its protection over before the day ends", async () => {
    await place(ME, 100, 100);
    expect(await sqlMr2Attackable(em(), me(), DAY_END, flingers)).toBe(false);
    await place(FAR, 120, 100);
    expect(await sqlMr2Attackable(em(), me(), DAY_END, flingers)).toBe(false);
    await place(NEAR, 103, 100, DAY_END + DAY);
    expect(await sqlMr2Attackable(em(), me(), DAY_END, flingers)).toBe(false);
    await sql(`UPDATE bym.save SET protected = ? WHERE userid = ?`, [DAY_END - 3600, NEAR]);
    expect(await sqlMr2Attackable(em(), me(), DAY_END, flingers)).toBe(true);
    expect(await sqlAttackable(em(), me(), T0, flingers)).toBe(true);
  });

  test("Map Room 1: a neighbour on the cached list", async () => {
    const save: QuestFactsSave = { ...me(), mapversion: 1, worldid: null, points: LEVEL_5_POINTS, basevalue: "0" };
    await sql(
      `INSERT INTO bym.maproom (userid, neighbors, created_at, lastupdate_at, neighbors_last_calculated) VALUES (?, ?, now(), now(), now())`,
      [ME, JSON.stringify([{ userid: FRIEND, baseid: `${FRIEND}00`, level: 5, username: "f", attacksTodayCount: 0, attacksTodayDate: 0 }])]
    );
    expect(await sqlAttackable(em(), save, T0)).toBe(true);
  });
});
