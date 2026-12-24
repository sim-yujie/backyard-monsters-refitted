import { afterAll, beforeAll, beforeEach, describe, expect, mock, test } from "bun:test";
import { MikroORM } from "@mikro-orm/postgresql";

import ormConfig from "../../mikro-orm.config.js";
import { memoryRedis } from "../../testing/memoryRedis.js";

/**
 * The Christmas presents' list against a real Postgres (beta 13,
 * `docs/design/christmas-present.md`): saved once whatever starts at once,
 * every player from Town Hall 4 up without bots and banned players, each with
 * the tribe they attacked most.
 *
 * Opt-in: runs only when GIFT_TEST_DB names a throwaway database with every
 * migration applied and no other Town Hall 4 player, and refuses the shared
 * `bym`. Its players are `zz_gift_*`, user ids 995_000 and up.
 */
const dbName = process.env.GIFT_TEST_DB;

const postgres = { em: null as unknown };
mock.module("../../server.js", () => ({ postgres, redis: memoryRedis() }));

const { GIFT_SECONDS, readGiftList, readSenders, saveGiftList } = await import("./christmasGiftList.js");

const FIRST = 995_000;
const COUNT = 105;
const BANNED = FIRST;
const BOT = FIRST + 1;
/** Town Hall 3 as the list is saved; everyone else is at 4 or more. */
const SMALL = FIRST + 104;
const NOW = 1_800_000_000;
const ids = Array.from({ length: COUNT }, (_, index) => FIRST + index);

describe.skipIf(!dbName)("the Christmas presents' list on a real database", () => {
  let orm: MikroORM;
  const em = () => orm.em.fork();
  const sql = <R = Record<string, unknown>>(query: string, params: unknown[] = []) => em().execute<R[]>(query, params);

  const clearList = async () => {
    await sql(`DELETE FROM bym.christmas_gift`);
    await sql(`DELETE FROM bym.christmas_gift_list`);
  };
  const clear = async () => {
    await clearList();
    await sql(`DELETE FROM bym.monster_usage WHERE attacker_userid >= ? AND attacker_userid < ?`, [FIRST, FIRST + COUNT]);
    await sql(`DELETE FROM bym.bot WHERE userid = ?`, [BOT]);
    await sql(`UPDATE bym."user" SET save_basesaveid = NULL WHERE userid >= ? AND userid < ?`, [FIRST, FIRST + COUNT]);
    await sql(`DELETE FROM bym.save WHERE userid >= ? AND userid < ?`, [FIRST, FIRST + COUNT]);
    await sql(`DELETE FROM bym."user" WHERE userid >= ? AND userid < ?`, [FIRST, FIRST + COUNT]);
  };

  let attackId = 0;
  const attacked = async (userid: number, tribe: string, times: number, landedAt: number) => {
    for (let time = 0; time < times; time++) {
      await sql(
        `INSERT INTO bym.monster_usage (landed_at, day, attacker_userid, attack_started, attack_id, mode, arena, tribe)
         VALUES (to_timestamp(?), current_date, ?, ?, ?, 'camp', 'mr1', ?)`,
        [landedAt + time, userid, landedAt, ++attackId, tribe]
      );
    }
  };

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("GIFT_TEST_DB must not be the shared bym database");
    orm = await MikroORM.init({ ...ormConfig, dbName, debug: false });
    postgres.em = orm.em;
    await clear();
    for (const [index, userid] of ids.entries()) {
      await sql(
        `INSERT INTO bym."user" (userid, username, email, password, blocked_users, banned) VALUES (?, ?, ?, 'x', '[]', ?)`,
        [userid, `zz_gift_${userid}`, `zz_gift_${userid}@test.invalid`, userid === BANNED]
      );
      const [row] = await sql<{ basesaveid: number }>(
        `INSERT INTO bym.save (userid, saveuserid, baseid, type, points, basevalue, createtime, name, credits, attacks,
                               takeover_date, created_at, lastupdate_at, mapversion, empirepoints, empirepointsat, thlevel)
         VALUES (?, ?, ?, 'main', 0, '0', 0, 'main', 0, '[]', now(), now(), now(), 1, ?, 0, ?) RETURNING basesaveid`,
        [userid, userid, String(userid), 9_000_000_000_000 - index, userid === SMALL ? 3 : 4 + (index % 7)]
      );
      await sql(`UPDATE bym."user" SET save_basesaveid = ? WHERE userid = ?`, [row!.basesaveid, userid]);
    }
    await sql(`INSERT INTO bym.bot (userid, seed, persona, level, level_since) VALUES (?, 1, 'zz', 1, now())`, [BOT]);
  }, 60_000);

  beforeEach(clearList);

  afterAll(async () => {
    if (!orm) return;
    await clear();
    await orm.close();
  });

  test("two servers starting at once save one list: everyone from Town Hall 4 up, no bot, nobody banned", async () => {
    const saved = await Promise.all([saveGiftList(em(), NOW), saveGiftList(em(), NOW + 1), saveGiftList(em(), NOW + 2)]);
    expect(saved.filter((count) => count !== null)).toEqual([102]);

    const rows = await sql<{ userid: number; rank: number }>(`SELECT userid, rank FROM bym.christmas_gift ORDER BY rank`);
    expect(rows.map((row) => row.userid)).toEqual(ids.slice(2, 104));
    expect(rows.map((row) => row.rank)).toEqual(Array.from({ length: 102 }, (_, index) => index + 1));
  });

  test("a later start keeps the first list, also for a player who reaches Town Hall 4 since", async () => {
    await saveGiftList(em(), NOW);
    await sql(`UPDATE bym.save SET thlevel = 4 WHERE userid = ?`, [SMALL]);
    expect(await saveGiftList(em(), NOW + 86_400)).toBeNull();
    const list = (await readGiftList(em()))!;
    expect(list).toMatchObject({ savedAt: NOW, expiresAt: NOW + GIFT_SECONDS });
    expect(list.senders.size).toBe(102);
    expect(list.senders.has(SMALL)).toBe(false);
    await sql(`UPDATE bym.save SET thlevel = 3 WHERE userid = ?`, [SMALL]);
  });

  test("the sender: most attacked; the last one on a tie; practice and Descent left out; Kozu for none", async () => {
    const [most, tie, left, none] = [FIRST + 2, FIRST + 3, FIRST + 4, FIRST + 5] as const;
    await attacked(most, "moloch", 3, NOW - 900);
    await attacked(most, "legionnaire", 1, NOW - 100);
    await attacked(tie, "abunakki", 2, NOW - 500);
    await attacked(tie, "dreadnaut", 2, NOW - 400);
    await attacked(left, "practice", 4, NOW - 500);
    await attacked(left, "descent", 4, NOW - 500);
    await attacked(left, "legionnaire", 1, NOW - 900);

    expect(await readSenders(em(), [most, tie, left, none])).toEqual(
      new Map([[most, "moloch"], [tie, "dreadnaut"], [left, "legionnaire"]])
    );
    await saveGiftList(em(), NOW);
    expect((await readGiftList(em()))!.senders.get(none)).toBe("kozu");
  });
});
