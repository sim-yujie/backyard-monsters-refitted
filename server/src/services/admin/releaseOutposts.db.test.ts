import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { MikroORM } from "@mikro-orm/postgresql";
import { randomUUID } from "node:crypto";

import ormConfig from "../../mikro-orm.config.js";
import { generateBaseId } from "../../utils/generateBaseId.js";
import { applyRelease, planRelease, ReleaseRefused, type ReleaseRedis } from "./releaseOutposts.js";

/**
 * Giving a banned player's Map Room 2 outposts back to the wild monsters
 * (`releaseOutposts.ts`) against a real Postgres and an in-memory Redis.
 *
 * B is banned and holds: the world's centre cell 0,0 (the world is named
 * after B), an outpost with a name, a pin and an invitation waiting, one
 * under attack, a cell with no save, a save with no cell, and a Map Room 3
 * outpost; B's outposts list also names a cell B does not hold. K is not
 * banned and holds one outpost, with an invitation waiting of its own.
 *
 * Opt-in, like the other dashboard database tests: runs only when
 * DASHBOARD_TEST_DB names a throwaway database with every migration applied
 * (never `bym`). Players are `zz_rel_*`, account numbers from 996101.
 */

const dbName = process.env.DASHBOARD_TEST_DB;

const B = 996101;
const K = 996102;
const ALL = [B, K];
const LIST = ALL.join(",");
const ALLIANCE = 996101;
const WORLD = "00000000-0000-4000-8000-0000000e1e45";
const NOW = new Date("2026-11-29T12:00:00Z");

const id = (x: number, y: number) => generateBaseId(WORLD, x, y);

/** The Redis commands the release sends, in memory. SCAN answers in one page. */
const fakeRedis = () => {
  const strings = new Map<string, string>();
  const hashes = new Map<string, Map<string, number>>();
  const published: { channel: string; message: string }[] = [];
  const glob = (pattern: string) => new RegExp(`^${pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}$`);
  const redis: ReleaseRedis = {
    send: async (command, args) => {
      switch (command) {
        case "SCAN":
          return ["0", [...strings.keys()].filter((key) => glob(args[2]!).test(key))];
        case "EXISTS":
          return strings.has(args[0]!) ? 1 : 0;
        case "DEL":
          return args.filter((key) => strings.delete(key)).length;
        case "HINCRBY": {
          const hash = hashes.get(args[0]!) ?? new Map<string, number>();
          hash.set(args[1]!, (hash.get(args[1]!) ?? 0) + Number(args[2]));
          hashes.set(args[0]!, hash);
          return hash.get(args[1]!);
        }
        case "XADD":
          return `${Date.now()}-0`;
        default:
          throw new Error(`fake redis: ${command} not supported`);
      }
    },
    publish: async (channel, message) => {
      published.push({ channel, message });
      return 0;
    },
  };
  return { redis, strings, hashes, published };
};

describe.skipIf(!dbName)("releasing a banned player's outposts (releaseOutposts.ts)", () => {
  let orm: MikroORM;
  let store: ReturnType<typeof fakeRedis>;
  const saveIds: Record<string, number> = {};

  const sql = <R = Record<string, any>>(query: string, params: unknown[] = []) => orm.em.fork().execute<R[]>(query, params);
  const one = async <R = Record<string, any>>(query: string, params: unknown[] = []) => (await sql<R>(query, params))[0];
  const n = async (query: string, params: unknown[] = []) =>
    Number((await one<{ n: number }>(`SELECT count(*)::int AS n FROM ${query}`, params))!.n);

  const reset = async () => {
    await sql(`DELETE FROM bym.message WHERE userid IN (${LIST}) OR targetid IN (${LIST})`);
    await sql(`DELETE FROM bym.outpost_label WHERE userid IN (${LIST})`);
    await sql(`DELETE FROM bym.world_map_cell WHERE uid IN (${LIST}) OR world_id = ?`, [WORLD]);
    await sql(`UPDATE bym."user" SET save_basesaveid = NULL, alliance_id = NULL WHERE userid IN (${LIST})`);
    await sql(`DELETE FROM bym.alliance WHERE id = ?`, [ALLIANCE]);
    await sql(`DELETE FROM bym.save WHERE userid IN (${LIST}) OR saveuserid IN (${LIST})`);
    await sql(`DELETE FROM bym."user" WHERE userid IN (${LIST})`);
    await sql(`DELETE FROM bym.world WHERE uuid = ?`, [WORLD]);
  };

  const mainSave = async (userid: number) => {
    const row = await one<{ basesaveid: number }>(
      `INSERT INTO bym.save (userid, saveuserid, baseid, type, points, basevalue, createtime, name, credits, attacks,
                             takeover_date, created_at, lastupdate_at, worldid, mapversion, mr2upgraded, outposts, buildingresources, resources)
       VALUES (?, ?, ?, 'main', 1234, '99', 0, 'main', 5, '[]', now(), now(), now(), ?, 2, true, '[]', '{}', '{"r1": 77}') RETURNING basesaveid`,
      [userid, userid, String(userid), WORLD]
    );
    await sql(`UPDATE bym."user" SET save_basesaveid = ? WHERE userid = ?`, [row!.basesaveid, userid]);
  };

  const cell = (uid: number, x: number, y: number, baseType: number, baseid: string, mapVersion = 2) =>
    one<{ cellid: number }>(
      `INSERT INTO bym.world_map_cell (baseid, map_version, uid, x, y, base_type, terrain_height, world_id)
       VALUES (?, ?, ?, ?, ?, ?, 100, ?) RETURNING cellid`,
      [baseid, mapVersion, uid, x, y, baseType, WORLD]
    );

  /** An outpost save, with its cell when `withCell`. */
  const outpost = async (key: string, uid: number, x: number, y: number, { withCell = true, mapversion = 2 } = {}) => {
    const baseid = id(x, y);
    const row = await one<{ basesaveid: number }>(
      `INSERT INTO bym.save (userid, saveuserid, baseid, type, points, basevalue, createtime, name, credits, attacks,
                             takeover_date, created_at, lastupdate_at, worldid, mapversion, mr2upgraded)
       VALUES (?, ?, ?, 'outpost', 0, '0', 0, 'o', 0, '[]', now(), now(), now(), ?, ?, true) RETURNING basesaveid`,
      [uid, uid, baseid, WORLD, mapversion]
    );
    saveIds[key] = Number(row!.basesaveid);
    if (withCell) {
      const made = await cell(uid, x, y, mapversion === 2 ? 3 : 4, baseid, mapversion);
      await sql(`UPDATE bym.save SET cell_cellid = ? WHERE basesaveid = ?`, [made!.cellid, row!.basesaveid]);
    }
    return baseid;
  };

  const invite = (from: number, to: number, baseid: string) =>
    sql(
      `INSERT INTO bym.message (id, threadid, updatetime, userid, targetid, messagetype, user_unread, target_unread, message, subject, baseid, migratestate, created_at)
       VALUES (?, 996100, 0, ?, ?, 'migraterequest', 0, 1, 'come', 'invite', ?, 'requested', now())`,
      [randomUUID(), from, to, baseid]
    );

  const world = async () => {
    for (const userid of ALL) {
      await sql(`INSERT INTO bym."user" (userid, username, email, password, blocked_users) VALUES (?, ?, ?, 'x', '[]')`, [
        userid,
        `zz_rel_${userid}`,
        `zz_rel_${userid}@test.invalid`,
      ]);
    }
    await sql(
      `INSERT INTO bym.world (uuid, name, player_count, map_version, created_at, lastupdate_at) VALUES (?, ?, 2, 2, now(), now())`,
      [WORLD, `zz_rel_${B} Server`]
    );
    await sql(
      `INSERT INTO bym.alliance (id, name, leader_userid, leader_name, world_id, created_at) VALUES (?, 'zz_rel', ?, ?, ?, now())`,
      [ALLIANCE, K, `zz_rel_${K}`, WORLD]
    );
    await sql(`UPDATE bym."user" SET alliance_id = ?, alliance_role = 'member', banned = true WHERE userid = ?`, [ALLIANCE, B]);
    await mainSave(B);
    await mainSave(K);
    await cell(B, 5, 5, 2, String(B));
    await cell(K, 20, 20, 2, String(K));

    const centre = await outpost("centre", B, 0, 0);
    const named = await outpost("named", B, 6, 5);
    const busy = await outpost("busy", B, 7, 5);
    await cell(B, 8, 5, 3, id(8, 5));
    await outpost("noCell", B, 9, 5, { withCell: false });
    await outpost("mr3", B, 10, 5, { mapversion: 3 });
    const kept = await outpost("k", K, 21, 20);

    const list = [[0, 0, centre], [6, 5, named], [7, 5, busy], [8, 5, id(8, 5)], [1, 1, "999"]];
    const resources = { t: 123, [`b${centre}`]: { r1: 1 }, [`b${named}`]: { r1: 2 }, [`b${busy}`]: { r1: 3 } };
    await sql(`UPDATE bym.save SET outposts = ?::jsonb, buildingresources = ?::jsonb WHERE userid = ? AND type = 'main'`, [
      JSON.stringify(list),
      JSON.stringify(resources),
      B,
    ]);
    await sql(`UPDATE bym.save SET outposts = ?::jsonb, buildingresources = ?::jsonb WHERE userid = ? AND type = 'main'`, [
      JSON.stringify([[21, 20, kept]]),
      JSON.stringify({ t: 5, [`b${kept}`]: { r1: 9 } }),
      K,
    ]);
    await sql(`INSERT INTO bym.outpost_label (userid, baseid, name, pin_order, updated_at) VALUES (?, ?, 'mine', 1, now())`, [B, named]);
    await invite(B, K, named);
    await invite(K, B, kept);

    store.strings.set(`attack-session:${saveIds.busy}`, "{}");
    store.strings.set(`attack-checkpoint:${saveIds.named}`, "{}");
    store.strings.set(`sight:${B}`, "{}");
    store.strings.set(`sight:ally:${ALLIANCE}`, "{}");
    store.strings.set(`sight:ally:${ALLIANCE}:old`, "revoked");
    store.strings.set(`sight:ally:${ALLIANCE}:build`, "cancel");
    store.strings.set(`sight:ally:${ALLIANCE}:gen`, "generation");
    store.strings.set(`sight:ally:${ALLIANCE}:lock`, "keep");
    store.strings.set("leaderboards_x_v2_nodiscord", "[]");
    store.strings.set(`sight:${K}`, "{}");
    return { centre, named, busy, kept };
  };

  /** Everything the release must leave alone. */
  const untouched = async () => ({
    k: await sql(`SELECT * FROM bym.save WHERE userid = ? ORDER BY basesaveid`, [K]),
    kCells: await sql(`SELECT * FROM bym.world_map_cell WHERE uid = ? ORDER BY cellid`, [K]),
    bHome: await sql(`SELECT * FROM bym.world_map_cell WHERE uid = ? AND base_type = 2`, [B]),
    bMain: await one(
      `SELECT userid, points, basevalue, credits, resources, worldid, mapversion FROM bym.save WHERE userid = ? AND type = 'main'`,
      [B]
    ),
    bUser: await one(`SELECT userid, username, banned, alliance_id, save_basesaveid FROM bym."user" WHERE userid = ?`, [B]),
  });

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("DASHBOARD_TEST_DB must be a throwaway database, not bym");
    orm = await MikroORM.init({ ...ormConfig, dbName, debug: false, pool: { min: 0, max: 4 } });
  });

  beforeEach(async () => {
    await reset();
    store = fakeRedis();
  });

  afterAll(async () => {
    await reset();
    await orm.close();
  });

  test("refuses a player who is not banned, one whose ban has run out, and one who does not exist", async () => {
    await world();
    await expect(planRelease(orm.em, store.redis, K, NOW)).rejects.toThrow(ReleaseRefused);
    await expect(applyRelease(orm.em, store.redis, K, NOW)).rejects.toThrow("is not banned");
    await sql(`UPDATE bym."user" SET ban_until = ? WHERE userid = ?`, [new Date("2026-11-28T00:00:00Z"), B]);
    await expect(applyRelease(orm.em, store.redis, B, NOW)).rejects.toThrow("ban ended");
    await expect(planRelease(orm.em, store.redis, 996199, NOW)).rejects.toThrow("No account");
    // Nothing moved.
    expect(await n(`bym.save WHERE userid = ? AND type = 'outpost'`, [B])).toBe(5);

    // A ban for some days still running counts.
    await sql(`UPDATE bym."user" SET ban_until = ? WHERE userid = ?`, [new Date("2026-12-30T00:00:00Z"), B]);
    expect((await planRelease(orm.em, store.redis, B, NOW)).account.banUntil).toEqual(new Date("2026-12-30T00:00:00Z"));
  });

  test("the dry run lists what would go and touches nothing", async () => {
    const ids = await world();
    const before = await untouched();
    const plan = await planRelease(orm.em, store.redis, B, NOW);

    expect(plan.released.map((ref) => ref.baseid).sort()).toEqual([ids.centre, ids.named, id(8, 5), id(9, 5)].sort());
    expect(plan.skipped.map((ref) => ref.basesaveid).sort()).toEqual([saveIds.busy, saveIds.mr3].sort());
    expect(plan.rows).toMatchObject({
      "invitations to move onto them (made void)": 1,
      "outpost names and pins (deleted)": 1,
      "outpost saves (deleted)": 3,
      "Map Room 2 outpost cells (deleted, wild camps again)": 3,
      "main yard outposts list and income entries (updated)": 1,
      'worlds named after them (called "New World" again)': 1,
    });
    expect(plan.notes.join("\n")).toContain("1,1 (base 999)");
    expect(plan.redisKeys.sort()).toEqual(
      [`attack-checkpoint:${saveIds.named}`, `sight:${B}`, `sight:ally:${ALLIANCE}`, `sight:ally:${ALLIANCE}:old`, `sight:ally:${ALLIANCE}:build`, `sight:ally:${ALLIANCE}:gen`, "leaderboards_x_v2_nodiscord"].sort()
    );

    expect(await n(`bym.save WHERE userid = ? AND type = 'outpost'`, [B])).toBe(5);
    expect(await n(`bym.world_map_cell WHERE uid = ? AND base_type = 3`, [B])).toBe(4);
    expect(await n(`bym.outpost_label WHERE userid = ?`, [B])).toBe(1);
    expect(await untouched()).toEqual(before);
    expect(store.strings.size).toBe(10);
    expect(store.hashes.size).toBe(0);
  });

  test("apply frees the Map Room 2 outposts as untouched land and leaves everything else as it was", async () => {
    const ids = await world();
    const before = await untouched();
    const done = await applyRelease(orm.em, store.redis, B, NOW);
    expect(done.released).toHaveLength(4);

    // No save and no cell is left at a released spot: the map generates a fresh camp there.
    for (const baseid of [ids.centre, ids.named, id(8, 5), id(9, 5)]) {
      expect(await n(`bym.save WHERE baseid = ?`, [baseid])).toBe(0);
      expect(await n(`bym.world_map_cell WHERE baseid = ?`, [baseid])).toBe(0);
    }
    // The outpost under attack and the Map Room 3 one stay theirs.
    expect(await n(`bym.save WHERE basesaveid IN (?, ?) AND userid = ?`, [saveIds.busy, saveIds.mr3, B])).toBe(2);
    expect(await n(`bym.world_map_cell WHERE uid = ? AND base_type = 3`, [B])).toBe(1);

    const main = await one<{ outposts: unknown; buildingresources: unknown }>(
      `SELECT outposts, buildingresources FROM bym.save WHERE userid = ? AND type = 'main'`,
      [B]
    );
    expect(main!.outposts).toEqual([[7, 5, ids.busy]]);
    expect(main!.buildingresources).toEqual({ t: 123, [`b${ids.busy}`]: { r1: 3 } });

    expect(await n(`bym.outpost_label WHERE userid = ?`, [B])).toBe(0);
    expect((await one<{ s: string }>(`SELECT migratestate AS s FROM bym.message WHERE baseid = ?`, [ids.named]))!.s).toBe("void");
    expect((await one<{ s: string }>(`SELECT migratestate AS s FROM bym.message WHERE baseid = ?`, [ids.kept]))!.s).toBe("requested");
    expect((await one<{ name: string }>(`SELECT name FROM bym.world WHERE uuid = ?`, [WORLD]))!.name).toBe("New World");

    // K, B's home cell, B's main yard (but its outposts) and B's account: as they were.
    expect(await untouched()).toEqual(before);

    // Redis: B's caches and the released saves' keys go; the busy outpost's attack and K's sight stay.
    expect([...store.strings.keys()].sort()).toEqual([`attack-session:${saveIds.busy}`, `sight:${K}`, `sight:ally:${ALLIANCE}:lock`].sort());
    // The live map: the zones around the released cells moved on, and open maps were told.
    expect(store.hashes.get(`livemap:zv:${WORLD}`)?.size).toBeGreaterThan(0);
    expect(store.published.some(({ message }) => message.includes(WORLD))).toBe(true);
  });

  test("an outpost whose attacker may still take it over, or with an attack in its row, is skipped too", async () => {
    await world();
    store.strings.set(`takeover-grant:${saveIds.named}`, "{}");
    await sql(`UPDATE bym.save SET attackid = 7, attacks = ?::jsonb WHERE basesaveid = ?`, [
      JSON.stringify([{ starttime: Math.floor(Date.now() / 1000) - 10 }]),
      saveIds.centre,
    ]);
    const done = await applyRelease(orm.em, store.redis, B, NOW);
    const reasons = Object.fromEntries(done.skipped.map((ref) => [ref.basesaveid, ref.reason]));
    expect(reasons[saveIds.named!]).toContain("take it over");
    expect(reasons[saveIds.centre!]).toBe("under attack now");
    expect(await n(`bym.save WHERE basesaveid IN (?, ?)`, [saveIds.named, saveIds.centre])).toBe(2);
    // Its cell stays, so the world keeps the name until the centre is freed.
    expect((await one<{ name: string }>(`SELECT name FROM bym.world WHERE uuid = ?`, [WORLD]))!.name).toBe(`zz_rel_${B} Server`);
  });

  test("running it again releases nothing twice; once the attack is over it frees that outpost too", async () => {
    const ids = await world();
    await applyRelease(orm.em, store.redis, B, NOW);
    const again = await applyRelease(orm.em, store.redis, B, NOW);
    expect(again.released).toHaveLength(0);
    expect(Object.values(again.rows).every((rows) => rows === 0)).toBe(true);

    store.strings.delete(`attack-session:${saveIds.busy}`);
    const later = await applyRelease(orm.em, store.redis, B, NOW);
    expect(later.released.map((ref) => ref.baseid)).toEqual([ids.busy]);
    expect(await n(`bym.world_map_cell WHERE uid = ? AND base_type = 3`, [B])).toBe(0);
    const main = await one<{ outposts: unknown; buildingresources: unknown }>(
      `SELECT outposts, buildingresources FROM bym.save WHERE userid = ? AND type = 'main'`,
      [B]
    );
    expect(main!.outposts).toEqual([]);
    expect(main!.buildingresources).toEqual({ t: 123 });
    // Only the Map Room 3 outpost, which this leaves alone, is still theirs.
    expect(await n(`bym.save WHERE userid = ? AND type = 'outpost'`, [B])).toBe(1);
  });
});
