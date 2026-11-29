import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { MikroORM } from "@mikro-orm/postgresql";

import ormConfig from "../../mikro-orm.config.js";
import { EnumYardType } from "../../enums/EnumYardType.js";
import { MR2_LEADERBOARD_SQL, MR3_LEADERBOARD_SQL, mr3LeaderboardParams } from "./mapRoomBoards.js";

/**
 * The Map Room 2 and 3 outpost boards (`mapRoomBoards.ts`) leave banned
 * players out (owner, 29 Nov 2026), against a real Postgres.
 *
 * Opt-in, like `empireBoard.db.test.ts`: runs only when BOTS_TEST_DB names a
 * throwaway database with the `bym` schema, never `bym`. Players are
 * `zz_mrb_*`, account numbers from 996201, in a world of their own.
 */
const dbName = process.env.BOTS_TEST_DB;

const FAIR = 996201;
const BANNED = 996202;
const ALL = [FAIR, BANNED].join(",");
const WORLD = "00000000-0000-4000-8000-0000000e1e46";

describe.skipIf(!dbName)("the Map Room outpost boards leave banned players out", () => {
  let orm: MikroORM;
  const sql = <R = Record<string, any>>(query: string, params: unknown[] = []) => orm.em.fork().execute<R[]>(query, params);

  const reset = async () => {
    await sql(`DELETE FROM bym.world_map_cell WHERE world_id = ?`, [WORLD]);
    await sql(`DELETE FROM bym.save WHERE userid IN (${ALL})`);
    await sql(`DELETE FROM bym."user" WHERE userid IN (${ALL})`);
    await sql(`DELETE FROM bym.world WHERE uuid = ?`, [WORLD]);
  };

  /** `count` Map Room 2 outposts and as many Map Room 3 strongholds for a player. */
  const holdings = async (userid: number, count: number) => {
    for (let i = 0; i < count; i++) {
      await sql(
        `INSERT INTO bym.save (userid, saveuserid, baseid, type, points, basevalue, createtime, name, credits, attacks,
                               takeover_date, created_at, lastupdate_at, worldid, mapversion, mr2upgraded)
         VALUES (?, ?, ?, 'outpost', 0, '0', 0, 'o', 0, '[]', now(), now(), now(), ?, 2, true)`,
        [userid, userid, `${userid}${i}`, WORLD]
      );
      await sql(
        `INSERT INTO bym.world_map_cell (baseid, map_version, uid, x, y, base_type, terrain_height, world_id)
         VALUES (?, 3, ?, ?, ?, ?, 100, ?)`,
        [`${userid}${i}`, userid, userid - 996200, i, EnumYardType.STRONGHOLD, WORLD]
      );
    }
  };

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("BOTS_TEST_DB must be a throwaway database, not bym");
    orm = await MikroORM.init({ ...ormConfig, dbName, debug: false, pool: { min: 0, max: 2 } });
    await reset();
    await sql(
      `INSERT INTO bym.world (uuid, name, player_count, map_version, created_at, lastupdate_at) VALUES (?, 'zz_mrb', 2, 3, now(), now())`,
      [WORLD]
    );
    for (const userid of [FAIR, BANNED]) {
      await sql(`INSERT INTO bym."user" (userid, username, email, password, blocked_users) VALUES (?, ?, ?, 'x', '[]')`, [
        userid,
        `zz_mrb_${userid}`,
        `zz_mrb_${userid}@test.invalid`,
      ]);
    }
    await holdings(FAIR, 2);
    // More than the fair player, so they would top both boards.
    await holdings(BANNED, 5);
    await sql(`UPDATE bym."user" SET banned = true WHERE userid = ?`, [BANNED]);
  });

  afterAll(async () => {
    await reset();
    await orm.close();
  });

  test("Map Room 2: only the player who is not banned is ranked", async () => {
    const rows = await sql<{ username: string; outpost_count: string }>(MR2_LEADERBOARD_SQL, [WORLD]);
    expect(rows.map((row) => [row.username, Number(row.outpost_count)])).toEqual([[`zz_mrb_${FAIR}`, 2]]);
  });

  test("Map Room 3: only the player who is not banned is ranked", async () => {
    const rows = await sql<{ username: string; stronghold_count: string }>(MR3_LEADERBOARD_SQL, mr3LeaderboardParams(WORLD));
    expect(rows.map((row) => [row.username, Number(row.stronghold_count)])).toEqual([[`zz_mrb_${FAIR}`, 2]]);
  });

  test("an unbanned player is ranked again", async () => {
    await sql(`UPDATE bym."user" SET banned = false WHERE userid = ?`, [BANNED]);
    const rows = await sql<{ username: string }>(MR2_LEADERBOARD_SQL, [WORLD]);
    expect(rows.map((row) => row.username)).toEqual([`zz_mrb_${BANNED}`, `zz_mrb_${FAIR}`]);
    await sql(`UPDATE bym."user" SET banned = true WHERE userid = ?`, [BANNED]);
  });
});
