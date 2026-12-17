import { afterAll, beforeAll, describe, expect, mock, test } from "bun:test";
import { MikroORM } from "@mikro-orm/postgresql";

import ormConfig from "../../../mikro-orm.config.js";
import { AttackLogs } from "../../../database/models/attacklogs.model.js";
import { WorldMapCell } from "../../../database/models/worldmapcell.model.js";
import { memoryRedis } from "../../../testing/memoryRedis.js";

/**
 * The fog of war's attacker bases (`ATTACKER_BASES_SQL`, 17 Dec 2026) on a
 * real Postgres: the one query reveals exactly the cells the two entity
 * reads it replaced did (every attack-log row against the player, then every
 * cell of those attackers on the world): each attacker once however often
 * they attacked, outposts too, not another world's cells, not the cells of
 * someone who attacked another player.
 *
 * Opt-in: runs only when LIVE_MAP_TEST_DB names a throwaway database with
 * every migration applied (never `bym`). Players 994_801..994_806; their rows
 * and the test world are deleted afterwards.
 */
const dbName = process.env.LIVE_MAP_TEST_DB;

const VICTIM = 994_801;
const ATTACKER = 994_802;
const BIG = 994_803;
const ELSEWHERE = 994_804;
const BYSTANDER = 994_805;
const QUIET = 994_806;
const PLAYERS = [VICTIM, ATTACKER, BIG, ELSEWHERE, BYSTANDER, QUIET];
const WORLD = "99480100-0000-4000-8000-000000000001";
const OTHER_WORLD = "99480100-0000-4000-8000-000000000002";

describe.skipIf(!dbName)("the fog of war's attacker bases on a real database", () => {
  let orm: MikroORM;
  let ATTACKER_BASES_SQL: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sql = <R = Record<string, any>>(query: string, params: unknown[] = []) => orm.em.fork().execute<R[]>(query, params);
  const clear = async () => {
    await sql(`DELETE FROM bym.attack_logs WHERE attacker_userid = ANY(?::int[]) OR defender_userid = ANY(?::int[])`, [
      `{${PLAYERS}}`,
      `{${PLAYERS}}`,
    ]);
    await sql(`DELETE FROM bym.world_map_cell WHERE world_id IN (?, ?)`, [WORLD, OTHER_WORLD]);
    await sql(`DELETE FROM bym.world WHERE uuid IN (?, ?)`, [WORLD, OTHER_WORLD]);
  };
  const attack = (attacker: number, defender: number) =>
    sql(
      `INSERT INTO bym.attack_logs (attacker_userid, attacker_username, defender_userid, defender_username, type, attacktime)
       VALUES (?, 'zz_a', ?, 'zz_d', 'attack', now())`,
      [attacker, defender],
    );
  const cell = (world: string, uid: number, x: number, y: number, baseType: number) =>
    sql(
      `INSERT INTO bym.world_map_cell (baseid, map_version, uid, x, y, base_type, terrain_height, world_id)
       VALUES (?, 2, ?, ?, ?, ?, 0, ?)`,
      [`99480${uid}${x}${y}`, uid, x, y, baseType, world],
    );

  /** The two entity reads `attackerBasesOn` made before. */
  const before = async (userid: number, worldid: string) => {
    const em = orm.em.fork();
    const logs = await em.find(AttackLogs, { defender_userid: userid }, { fields: ["attacker_userid"] });
    const attackerIds = [...new Set(logs.map(({ attacker_userid }) => attacker_userid))];
    if (!attackerIds.length) return [];
    const bases = await em.find(WorldMapCell, { world: worldid, uid: { $in: attackerIds } }, { fields: ["x", "y"] });
    return bases.map(({ x, y }) => ({ x, y }));
  };
  const now = async (userid: number, worldid: string) =>
    (await sql<{ x: number; y: number }>(ATTACKER_BASES_SQL, [worldid, userid])).map(({ x, y }) => ({ x: Number(x), y: Number(y) }));
  const sorted = (cells: { x: number; y: number }[]) => [...cells].sort((a, b) => a.x - b.x || a.y - b.y);

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("LIVE_MAP_TEST_DB must be a throwaway database, not bym");
    orm = await MikroORM.init({ ...ormConfig, dbName, debug: false, pool: { min: 0, max: 2 } });
    mock.module("../../../server.js", () => ({ postgres: { em: orm.em }, redis: memoryRedis(new Map()) }));
    ({ ATTACKER_BASES_SQL } = await import("./sightService.js"));
    await clear();
    for (const world of [WORLD, OTHER_WORLD])
      await sql(`INSERT INTO bym.world (uuid, name, player_count, map_version, created_at, lastupdate_at) VALUES (?, 'zz_fog', 2, 2, now(), now())`, [
        world,
      ]);
    for (let n = 0; n < 5; n++) await attack(ATTACKER, VICTIM); // the same attacker, often
    await attack(BIG, VICTIM);
    await attack(ELSEWHERE, VICTIM);
    await attack(BYSTANDER, QUIET); // attacked someone else
    await attack(VICTIM, QUIET); // the victim's own attack reveals nothing to them
    await cell(WORLD, ATTACKER, 10, 10, 2);
    await cell(WORLD, ATTACKER, 11, 10, 3);
    for (let k = 0; k < 120; k++) await cell(WORLD, BIG, 100 + (k % 20), 100 + Math.floor(k / 20), k === 0 ? 2 : 3);
    await cell(OTHER_WORLD, ELSEWHERE, 50, 50, 2); // a base on another world only
    await cell(WORLD, BYSTANDER, 70, 70, 2);
    await cell(WORLD, VICTIM, 80, 80, 2);
  });
  afterAll(async () => {
    if (!orm) return;
    await clear();
    await orm.close(true);
  });

  test("reveals the same cells as the two entity reads did", async () => {
    const want = sorted(await before(VICTIM, WORLD));
    expect(want).toHaveLength(2 + 120);
    expect(sorted(await now(VICTIM, WORLD))).toEqual(want);
    expect(sorted(await now(VICTIM, OTHER_WORLD))).toEqual(sorted(await before(VICTIM, OTHER_WORLD)));
    expect(await now(VICTIM, OTHER_WORLD)).toEqual([{ x: 50, y: 50 }]);
  });

  test("never attacked: nothing", async () => {
    expect(await now(BYSTANDER, WORLD)).toEqual([]);
    expect(await before(BYSTANDER, WORLD)).toEqual([]);
  });

  test("the other way round: the player QUIET was attacked by two, one of them the victim", async () => {
    expect(sorted(await now(QUIET, WORLD))).toEqual(sorted(await before(QUIET, WORLD)));
    expect(sorted(await now(QUIET, WORLD))).toEqual([
      { x: 70, y: 70 },
      { x: 80, y: 80 },
    ]);
  });
});
