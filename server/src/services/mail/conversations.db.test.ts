import { afterAll, beforeAll, beforeEach, describe, expect, mock, test } from "bun:test";
import { MikroORM } from "@mikro-orm/postgresql";

import ormConfig from "../../mikro-orm.config.js";

const postgres = { em: undefined as unknown };
mock.module("../../server.js", () => ({ postgres, redis: { mget: async (...keys: string[]) => keys.map(() => null) } }));
const { listAttacks } = await import("./attackNotices.js");
const { listConversations, readConversation, unreadInMessages } = await import("./conversations.js");
const { readMailStatus } = await import("./mailStatus.js");

/**
 * The Messages tab's reads against a real Postgres (beta 13): one
 * conversation per player whatever their threads, the game team's by thread,
 * attack notices kept out of both the list and the count, blocks, paging, and
 * above all that a player gets only what they are one side of.
 *
 * Opt-in: runs only when DASHBOARD_TEST_DB names a throwaway database with
 * every migration applied (never `bym`). Players are `convtest_*`, account
 * numbers and threads from 997401; everything is deleted afterwards.
 */

const dbName = process.env.DASHBOARD_TEST_DB;

const ME = 997401;
const FRIEND = 997402;
const THIRD = 997403;
const GONE = 997409;
const LIST = [ME, FRIEND, THIRD, GONE].join(",");
const NOW = 1_798_000_000;

describe.skipIf(!dbName)("conversations on a real database", () => {
  let orm: MikroORM;
  const em = () => orm.em.fork() as never as Parameters<typeof listConversations>[0];
  const sql = <R = Record<string, any>>(query: string, params: unknown[] = []) => orm.em.fork().execute<R[]>(query, params);

  const cleanUp = async () => {
    await sql(`DELETE FROM bym.thread WHERE userid IN (${LIST}) OR targetid IN (${LIST})`);
    await sql(`DELETE FROM bym.message WHERE userid IN (${LIST}) OR targetid IN (${LIST})`);
    await sql(`DELETE FROM bym.truce WHERE initiator_userid IN (${LIST})`);
    await sql(`DELETE FROM bym.save WHERE userid IN (${LIST})`);
    await sql(`DELETE FROM bym."user" WHERE userid IN (${LIST})`);
  };

  let count = 0;
  /** A message, `minute` minutes after NOW; its thread is made when new. */
  const say = async (thread: number, from: number, to: number, text: string, minute: number, extra: { type?: string; by?: number; ago?: number } = {}) => {
    const id = `convtest-${++count}`;
    const time = NOW + minute * 60 - (extra.ago ?? 0);
    await sql(
      `INSERT INTO bym.message (id, threadid, updatetime, userid, targetid, messagetype, user_unread, target_unread, subject, message, byuserid, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, 1, ?, ?, ?, to_timestamp(?))`,
      [id, thread, time, from, to, extra.type ?? "message", `Subject ${thread}`, text, extra.by ?? null, time],
    );
    await sql(
      `INSERT INTO bym.thread (id, threadid, userid, targetid, messagecount, last_message_id, created_at) VALUES (?, ?, ?, ?, 1, ?, now())
       ON CONFLICT (threadid) DO UPDATE SET last_message_id = EXCLUDED.last_message_id`,
      [`convtest-t${thread}`, thread, from, to, id],
    );
    return id;
  };
  const texts = (conversation: Awaited<ReturnType<typeof readConversation>>) => conversation?.messages.map((one) => one.message);

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("DASHBOARD_TEST_DB must be a throwaway database, not bym");
    orm = await MikroORM.init({ ...ormConfig, dbName, debug: false, pool: { min: 0, max: 4 } });
  });
  beforeEach(async () => {
    await cleanUp();
    for (const userid of [ME, FRIEND, THIRD]) {
      await sql(`INSERT INTO bym."user" (userid, username, email, password, blocked_users) VALUES (?, ?, ?, 'x', '[]')`, [
        userid, `convtest_${userid}`, `convtest_${userid}@test.invalid`,
      ]);
    }
  });
  afterAll(async () => {
    if (!orm) return;
    await cleanUp();
    await orm.close();
  });

  test("two threads with one player are one conversation, in order, and reading marks only mine read", async () => {
    await say(997401, FRIEND, ME, "one", 1);
    await say(997402, ME, FRIEND, "two", 2);
    await say(997401, FRIEND, ME, "three", 3);
    const [row, ...others] = await listConversations(em(), ME, [], NOW);
    expect(others).toEqual([]);
    expect(row).toMatchObject({ userid: FRIEND, name: `convtest_${FRIEND}`, last: "three", mine: 0, unread: 2, thread: 0, deleted: 0 });

    const read = await readConversation(em(), ME, { userid: FRIEND, thread: 0 }, NOW);
    expect(texts(read)).toEqual(["one", "two", "three"]);
    expect(read?.messages.map((one) => one.first)).toEqual([1, 1, 0]);
    expect(read?.replythread).toBe(997401);
    expect(await unreadInMessages(em(), ME, [])).toBe(0);
    // Their side of it is still unread to them.
    expect(await unreadInMessages(em(), FRIEND, [])).toBe(1);
  });

  test("a third player sees nothing of it, whatever they ask for", async () => {
    const id = await say(997401, FRIEND, ME, "secret", 1);
    expect(await listConversations(em(), THIRD, [], NOW)).toEqual([]);
    expect(await unreadInMessages(em(), THIRD, [])).toBe(0);
    for (const other of [ME, FRIEND]) {
      const read = await readConversation(em(), THIRD, { userid: other, thread: 997401, before: undefined }, NOW);
      expect(read?.messages).toEqual([]);
      expect(read?.replythread).toBe(0);
      expect(read?.trucethread).toBe(0);
      const older = await readConversation(em(), THIRD, { userid: other, thread: 0, before: id }, NOW);
      expect(older?.messages).toEqual([]);
    }
    // And looking did not mark it read for the one it is for.
    expect(await unreadInMessages(em(), ME, [])).toBe(1);
  });

  test("the game team's threads are their own conversations, and only the player's own", async () => {
    await say(997401, -1, ME, "about report 1", 1, { type: "team" });
    await say(997402, -1, ME, "about report 2", 2, { type: "team" });
    await say(997403, -1, THIRD, "for someone else", 3, { type: "team" });
    const rows = await listConversations(em(), ME, [], NOW);
    expect(rows.map((row) => [row.userid, row.thread, row.name])).toEqual([
      [-1, 997402, "The game team"],
      [-1, 997401, "The game team"],
    ]);
    expect(texts(await readConversation(em(), ME, { userid: -1, thread: 997401 }, NOW))).toEqual(["about report 1"]);
    expect(await readConversation(em(), ME, { userid: -1, thread: 997403 }, NOW)).toBeNull();
    expect(await readConversation(em(), ME, { userid: -1, thread: 0 }, NOW)).toBeNull();
  });

  test("attack notices are in the attack list, not in Messages", async () => {
    await say(997401, 0, ME, "It was left 30% damaged.", 1, { type: "yardattacked", by: FRIEND });
    await say(997402, 0, ME, "too old", 1, { type: "yardattacked", by: FRIEND, ago: 15 * 86_400 });
    await say(997403, 0, THIRD, "not mine", 1, { type: "yardattacked", by: FRIEND });
    await say(997404, 0, ME, "It is gone.", 2, { type: "outposttaken", by: GONE });
    await say(997405, 0, ME, "Your invitation was accepted.", 3, { type: "inviteaccepted" });
    const rows = await listConversations(em(), ME, [], NOW);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ userid: 0, unread: 1, last: "Your invitation was accepted." });
    expect(await unreadInMessages(em(), ME, [])).toBe(1);
    expect(texts(await readConversation(em(), ME, { userid: 0, thread: 0 }, NOW))).toEqual(["Your invitation was accepted."]);

    const attacks = await listAttacks(em(), { userid: ME } as never, NOW);
    expect(attacks.map((one) => one.text)).toEqual(["It is gone.", "It was left 30% damaged."]);
    // The one whose account is gone is not named beyond the notice's own words.
    expect(attacks[0]!.attacker).toBeNull();
    expect(attacks[1]!.attacker).toMatchObject({ userid: FRIEND, name: `convtest_${FRIEND}` });
    expect(attacks.every((one) => one.replay === null && one.revenge === null)).toBe(true);
  });

  test("revenge opens the map on an attacker in reach, and not on one protected, in a truce, far off or on another map", async () => {
    postgres.em = em();
    const yard = async (userid: number, x: number, version = 2, world = "convtest") => {
      await sql(
        `INSERT INTO bym.save (userid, saveuserid, baseid, type, mapversion, worldid, homebase, flinger, points, basevalue, outposts, createtime, name, credits, attacks, takeover_date, created_at, lastupdate_at)
         VALUES (?, ?, ?, 'main', ?, ?, ?::jsonb, 4, 0, '0', '[]', 0, 'yard', 0, '[]', now(), now(), now())`,
        [userid, userid, `${userid}00`, version, world, JSON.stringify([String(x), "100"])],
      );
    };
    await yard(ME, 100);
    await yard(FRIEND, 101);
    await say(997401, 0, ME, "Ow.", 1, { type: "yardattacked", by: FRIEND });
    const revenge = async () => {
      const manager = orm.em.fork();
      const save = await manager.findOne("Save" as never, { userid: ME } as never);
      return (await listAttacks(manager as never, { userid: ME, save } as never, NOW))[0]!.revenge;
    };
    expect(await revenge()).toEqual({ map: "mr2", cell: [101, 100] });
    await sql(`UPDATE bym.save SET protected = ? WHERE userid = ?`, [NOW + 60, FRIEND]);
    expect(await revenge()).toBeNull();
    await sql(`UPDATE bym.save SET protected = 0, homebase = '["300","100"]' WHERE userid = ?`, [FRIEND]);
    expect(await revenge()).toBeNull();
    await sql(`UPDATE bym.save SET homebase = '["101","100"]', worldid = 'other' WHERE userid = ?`, [FRIEND]);
    expect(await revenge()).toBeNull();
    await sql(`UPDATE bym.save SET worldid = 'convtest' WHERE userid = ?`, [FRIEND]);
    await sql(
      `INSERT INTO bym.truce (initiator_userid, recipient_userid, status, created_at, expires_at) VALUES (?, ?, 'accepted', now(), ?)`,
      [ME, FRIEND, NOW + 60],
    );
    expect(await revenge()).toBeNull();
  });

  test("the mail check still counts everything for an older page, and says which is an attack", async () => {
    await say(997401, FRIEND, ME, "hello", 1);
    await say(997402, 0, ME, "It was left 30% damaged.", 2, { type: "yardattacked", by: FRIEND });
    const status = await readMailStatus(em(), ME, []);
    expect(status.unread).toBe(2);
    expect(status.latest).toMatchObject({ attack: 1, notice: 1 });
  });

  test("a blocked player's conversation is neither listed nor counted", async () => {
    await say(997401, FRIEND, ME, "hello", 1);
    await say(997402, THIRD, ME, "hi", 2);
    expect((await listConversations(em(), ME, [FRIEND], NOW)).map((row) => row.userid)).toEqual([THIRD]);
    expect(await unreadInMessages(em(), ME, [FRIEND])).toBe(1);
  });

  test("a player who hides being online is not shown as about", async () => {
    await say(997401, FRIEND, ME, "hello", 1);
    await sql(`UPDATE bym."user" SET last_seen_at = to_timestamp(?) WHERE userid = ?`, [NOW - 60, FRIEND]);
    expect((await listConversations(em(), ME, [], NOW))[0]!.seen).toBe("today");
    await sql(`UPDATE bym."user" SET hide_online = true WHERE userid = ?`, [FRIEND]);
    expect((await listConversations(em(), ME, [], NOW))[0]!.seen).toBeNull();
  });

  test("older messages come a page at a time, each once", async () => {
    for (let i = 0; i < 65; i += 1) await say(997401, i % 2 ? ME : FRIEND, i % 2 ? FRIEND : ME, `m${i}`, i);
    const last = await readConversation(em(), ME, { userid: FRIEND, thread: 0 }, NOW);
    expect(last?.more).toBe(1);
    expect(texts(last)?.[0]).toBe("m5");
    const first = await readConversation(em(), ME, { userid: FRIEND, thread: 0, before: last!.messages[0]!.id }, NOW);
    expect(first?.more).toBe(0);
    expect(texts(first)).toEqual(["m0", "m1", "m2", "m3", "m4"]);
  });

  test("a truce request carries its state on its thread's latest request, and the next one starts a new thread", async () => {
    await say(997401, FRIEND, ME, "Truce?", 1, { type: "trucerequest" });
    const [truce] = await sql<{ id: number }>(
      `INSERT INTO bym.truce (initiator_userid, recipient_userid, status, created_at) VALUES (?, ?, 'requested', to_timestamp(?)) RETURNING id`,
      [FRIEND, ME, NOW],
    );
    await sql(`UPDATE bym.thread SET truce_id = ?, trucestate = 'requested' WHERE threadid = 997401`, [truce!.id]);
    expect((await listConversations(em(), ME, [], NOW))[0]).toMatchObject({ lasttype: "trucerequest", waiting: 1, alliance: null });
    expect((await listConversations(em(), ME, [], NOW + 8 * 86_400))[0]?.waiting).toBe(0);
    const read = await readConversation(em(), ME, { userid: FRIEND, thread: 0 }, NOW);
    expect(read?.messages[0]).toMatchObject({ trucestate: "requested", truceexpire: NOW + 7 * 86_400, current: 1, threadid: 997401 });
    expect(read?.trucethread).toBe(0);
  });

  test("with a player never written to it is empty; with no such account it is nobody", async () => {
    expect(await readConversation(em(), ME, { userid: FRIEND, thread: 0 }, NOW)).toMatchObject({ messages: [], replythread: 0 });
    expect(await readConversation(em(), ME, { userid: GONE, thread: 0 }, NOW)).toBeNull();
    expect(await readConversation(em(), ME, { userid: ME, thread: 0 }, NOW)).toBeNull();
    await say(997401, GONE, ME, "bye", 1);
    expect(await readConversation(em(), ME, { userid: GONE, thread: 0 }, NOW)).toMatchObject({ with: { name: "Deleted player", deleted: 1 } });
  });
});
