import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { MikroORM } from "@mikro-orm/postgresql";
import { randomUUID } from "node:crypto";

import ormConfig from "../../mikro-orm.config.js";
import { Save } from "../../database/models/save.model.js";
import { User } from "../../database/models/user.model.js";
import {
  AccountDeletionRefused,
  DELETED_PLAYER_NAME,
  deleteAccount,
  findAccount,
  planAccountDeletion,
  type CommandRedis,
} from "./deleteAccount.js";
import { storeDefenceReplay } from "../defences/defenceReplayStore.js";

/**
 * Deleting one player's account on request (deleteAccount.ts) against a real
 * Postgres and an in-memory Redis: their rows and keys go, other players'
 * history keeps the record without their name, their alliance passes on or
 * disbands, and the dry run touches nothing.
 *
 * Opt-in, like the bot database tests: runs only when PRIVACY_TEST_DB names a
 * throwaway database with the `bym` schema (`bun run db:init` against it),
 * and refuses the shared `bym`. Its players are named `zz_del_*`.
 */
const dbName = process.env.PRIVACY_TEST_DB;

const WORLD = "00000000-0000-4000-8000-00000000d31e";

/** The Redis commands deletion sends, in memory. SCAN answers in one page. */
const fakeRedis = () => {
  const strings = new Map<string, string>();
  const lists = new Map<string, string[]>();
  const sets = new Map<string, Set<string>>();
  const glob = (pattern: string) =>
    new RegExp(`^${pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}$`);
  const allKeys = () => [...strings.keys(), ...lists.keys(), ...sets.keys()];
  const has = (key: string) => strings.has(key) || lists.has(key) || sets.has(key);

  const redis: CommandRedis = {
    send: async (command, args) => {
      switch (command) {
        case "SCAN":
          return ["0", allKeys().filter((key) => glob(args[2]!).test(key))];
        case "EXISTS":
          return has(args[0]!) ? 1 : 0;
        case "DEL":
          return args.filter((key) => strings.delete(key) || lists.delete(key) || sets.delete(key)).length;
        case "LRANGE":
          return [...(lists.get(args[0]!) ?? [])];
        case "LREM": {
          const list = lists.get(args[0]!) ?? [];
          const kept = list.filter((entry) => entry !== args[2]);
          lists.set(args[0]!, kept);
          return list.length - kept.length;
        }
        case "SISMEMBER":
          return sets.get(args[0]!)?.has(args[1]!) ? 1 : 0;
        case "SREM":
          return sets.get(args[0]!)?.delete(args[1]!) ? 1 : 0;
        default:
          throw new Error(`fake redis: ${command} not supported`);
      }
    },
  };
  return { redis, strings, lists, sets };
};

// Another player's id that stays in the history the deletion keeps. It must never
// be one a new account can get: the user ids are a counter, so on a fresh database
// (CI) a small number like 77 is reached by the test's own players, and the
// reporter insert then failed on a duplicate (CI 21 Nov 2026). Above the counter's reach.
const OTHER = 2_000_000_077;

describe.skipIf(!dbName)("deleting a player's account (deleteAccount.ts)", () => {
  let orm: MikroORM;
  let store: ReturnType<typeof fakeRedis>;

  const sql = <R = Record<string, any>>(query: string, params: unknown[] = []) =>
    orm.em.fork().execute<R[]>(query, params);

  const one = async <R = Record<string, any>>(query: string, params: unknown[] = []) =>
    (await sql<R>(query, params))[0];

  const countOf = async (query: string, params: unknown[] = []) =>
    Number((await one<{ n: number }>(`SELECT count(*)::int AS n FROM ${query}`, params))!.n);

  const ids = async () =>
    (await sql<{ userid: number }>(`SELECT userid FROM bym."user" WHERE username LIKE 'zz_del_%'`)).map((row) =>
      Number(row.userid)
    );

  const reset = async () => {
    const users = await ids();
    const list = users.length ? users.join(",") : "0";
    await sql(`DELETE FROM bym.message WHERE userid IN (${list}) OR targetid IN (${list})`);
    await sql(`DELETE FROM bym.player_repair WHERE userid IN (${list})`);
    await sql(`DELETE FROM bym.player_profile WHERE userid IN (${list})`);
    await sql(`DELETE FROM bym.photo_report WHERE reporter_id IN (${list}) OR reported_id IN (${list})`);
    await sql(`DELETE FROM bym.thread WHERE userid IN (${list}) OR targetid IN (${list})`);
    await sql(`DELETE FROM bym.truce WHERE initiator_userid IN (${list}) OR recipient_userid IN (${list})`);
    await sql(`DELETE FROM bym.attack_logs WHERE attacker_userid IN (${list}) OR defender_userid IN (${list})`);
    await sql(`DELETE FROM bym.monster_usage WHERE attacker_userid IN (${list}) OR defender_userid IN (${list})`);
    await sql(`DELETE FROM bym.chat_report WHERE reporter_id IN (${list}) OR reported_id IN (${list})`);
    await sql(`DELETE FROM bym.chat_log WHERE userid IN (${list})`);
    await sql(`DELETE FROM bym.chat_flag WHERE userid IN (${list})`);
    await sql(`DELETE FROM bym.notification WHERE userid IN (${list})`);
    await sql(`DELETE FROM bym.defence_replay WHERE attacker_userid IN (${list}) OR defender_userid IN (${list})`);
    await sql(`DELETE FROM bym.attack_plan WHERE userid IN (${list})`);
    await sql(`DELETE FROM bym.maproom WHERE userid IN (${list})`);
    await sql(`DELETE FROM bym.app_error WHERE fingerprint LIKE 'zz-del-%'`);
    await sql(`DELETE FROM bym.report WHERE userid IN (${list})`);
    await sql(`DELETE FROM bym.bot WHERE userid IN (${list})`);
    await sql(`DELETE FROM bym.world_map_cell WHERE uid IN (${list})`);
    await sql(`DELETE FROM bym.alliance WHERE name LIKE 'zz_del_%'`);
    await sql(`UPDATE bym."user" SET save_basesaveid = NULL WHERE userid IN (${list})`);
    await sql(`DELETE FROM bym."user" WHERE userid IN (${list})`);
    await sql(`DELETE FROM bym.save WHERE userid IN (${list})`);
    await sql(`DELETE FROM bym.world WHERE uuid = ?`, [WORLD]);
  };

  /** A player with a main yard. */
  const player = async (name: string) => {
    const em = orm.em.fork();
    const user = em.create(User, { username: `zz_del_${name}`, email: `zz_del_${name}@test.com`, password: "x" });
    await em.flush();
    await Save.createMainSave(em, user);
    return user.userid;
  };

  const alliance = async (name: string, leader: number, members: number[]) => {
    const row = await one<{ id: number }>(
      `INSERT INTO bym.alliance (name, leader_userid, leader_name, world_id, created_at)
       VALUES (?, ?, (SELECT username FROM bym."user" WHERE userid = ?), ?, now()) RETURNING id`,
      [`zz_del_${name}`, leader, leader, WORLD]
    );
    const id = Number(row!.id);
    await sql(`UPDATE bym."user" SET alliance_id = ?, alliance_role = 'leader' WHERE userid = ?`, [id, leader]);
    for (const member of members) {
      await sql(`UPDATE bym."user" SET alliance_id = ?, alliance_role = 'member' WHERE userid = ?`, [id, member]);
    }
    return id;
  };

  /** A mail thread between two players, one message each way. */
  const mail = async (from: number, to: number) => {
    const threadid = Number((await one<{ n: number }>(`SELECT coalesce(max(threadid), 0) + 1 AS n FROM bym.thread`))!.n);
    const first = randomUUID();
    const reply = randomUUID();
    for (const [id, a, b] of [
      [first, from, to],
      [reply, to, from],
    ] as const) {
      await sql(
        `INSERT INTO bym.message (id, threadid, updatetime, userid, targetid, messagetype, user_unread, target_unread, message, subject, created_at)
         VALUES (?, ?, 0, ?, ?, 'message', 0, 1, 'hello', 'subject', now())`,
        [id, threadid, a, b]
      );
    }
    await sql(
      `INSERT INTO bym.thread (id, threadid, userid, targetid, last_message_id, messagecount, created_at) VALUES (?, ?, ?, ?, ?, 2, now())`,
      [randomUUID(), threadid, from, to, reply]
    );
    return threadid;
  };

  const attack = async (attacker: number, defender: number) => {
    // The dashboard's monster counts keep a row per attack too (`monsterUsage.ts`).
    await sql(
      `INSERT INTO bym.monster_usage (landed_at, day, attacker_userid, attack_started, attack_id, mode, arena, defender_userid, monsters)
       VALUES (now(), current_date, ?, 1, ?, 'player', 'mr2', ?, '{"C1": {"l": 1, "f": 3}}')`,
      [attacker, defender, defender]
    );
    return attackLog(attacker, defender);
  };

  const attackLog = (attacker: number, defender: number) =>
    sql(
      `INSERT INTO bym.attack_logs (attacker_userid, attacker_username, attacker_pic_square, defender_userid, defender_username, defender_pic_square, type, attackreport, attacktime)
       VALUES (?, (SELECT username FROM bym."user" WHERE userid = ?), 'pic', ?, (SELECT username FROM bym."user" WHERE userid = ?), 'pic', 'main', '{}', now())`,
      [attacker, attacker, defender, defender]
    );

  /** A defence replay of `attacker`'s landed attack on `defender`'s yard. */
  const defence = (attacker: number, defender: number) =>
    storeDefenceReplay(orm.em, {
      defenderUserid: defender,
      baseid: String(defender),
      mapVersion: 2,
      attacker: { userid: attacker, username: `name_${attacker}`, picSquare: "pic" },
      attackedAt: new Date(),
      landedAt: new Date(),
      damageBefore: 0,
      damageAfter: 30,
      loot: { r1: 10 },
      housedLost: 0,
      left: false,
      payload: { v: 1, load: {}, seed: 1, events: [], tick: 10, levels: {}, declareWar: false },
    });

  /**
   * P, the player who asked to be deleted, leads an alliance with Q, mails Q
   * (with a truce asked for in that thread), fought Q and R, has land on the
   * map and keys in Redis. Q and R mail each other. R blocks P, and their
   * thread is hidden from R. The game has sent P a notice.
   */
  const world = async () => {
    const p = await player("p");
    const q = await player("q");
    const r = await player("r");
    await sql(
      `INSERT INTO bym.world (uuid, name, player_count, map_version, created_at, lastupdate_at) VALUES (?, 'zz_del', 3, 2, now(), now())`,
      [WORLD]
    );
    await sql(`UPDATE bym.save SET worldid = ? WHERE userid = ? AND type = 'main'`, [WORLD, p]);
    await sql(
      `INSERT INTO bym.world_map_cell (baseid, map_version, uid, x, y, base_type, terrain_height, world_id) VALUES ('1', 2, ?, 5, 5, 1, 0, ?)`,
      [p, WORLD]
    );
    const allianceId = await alliance("pq", p, [q]);
    await sql(`INSERT INTO bym.alliance_message (alliance_id, user_id, body, created_at) VALUES (?, ?, 'gg', now())`, [allianceId, p]);
    // Q pinned P's message in the alliance's chat.
    await sql(
      `INSERT INTO bym.alliance_pin (alliance_id, message_id, author_id, body, said_at, pinned_by, pinned_at) VALUES (?, 1, ?, 'gg', now(), ?, now())`,
      [allianceId, p, q]
    );

    const pq = await mail(p, q);
    const qr = await mail(q, r);
    const pr = await mail(r, p);
    const notice = await mail(0, p);
    const truce = await one<{ id: number }>(
      `INSERT INTO bym.truce (initiator_userid, recipient_userid, status, created_at) VALUES (?, ?, 'requested', now()) RETURNING id`,
      [p, q]
    );
    await sql(`UPDATE bym.thread SET truce_id = ?, trucestate = 'requested' WHERE threadid = ?`, [truce!.id, pq]);
    await sql(`INSERT INTO bym.notification (userid, kind, jobs, created_at) VALUES (?, 'away', '[]', now())`, [p]);
    await sql(`INSERT INTO bym.report (userid, username, created_at, lastupdate_at) VALUES (?, 'zz_del_p', now(), now())`, [p]);
    await sql(`INSERT INTO bym.maproom (userid, neighbors, dropped_neighbours, created_at, lastupdate_at) VALUES (?, '[]', '[]', now(), now())`, [p]);

    await attack(p, q);
    await attack(r, p);
    await attack(q, r);
    await defence(p, q);
    await defence(r, p);
    await defence(q, r);
    await sql(`UPDATE bym.save SET lastattackername = 'zz_del_p' WHERE userid = ? AND type = 'main'`, [q]);
    await sql(`UPDATE bym."user" SET blocked_users = ?::jsonb WHERE userid = ?`, [JSON.stringify([p, 5]), r]);
    await sql(
      `INSERT INTO bym.chat_report (reporter_id, reported_id, channel, message, message_ts, verified, created_at)
       VALUES (?, ?, 'chat:mr2-global', 'rude', 1, true, now())`,
      [q, p]
    );
    for (const userid of [p, q]) {
      await sql(
        `INSERT INTO bym.chat_log (userid, channel, message, shown, flagged, created_at) VALUES (?, 'chat:mr2-global', 'fuck', '****', 'swear', now())`,
        [userid]
      );
      await sql(
        `INSERT INTO bym.chat_flag (userid, channel, message, shown, words, severity, message_ts, created_at)
         VALUES (?, 'chat:mr2-global', 'fuck', '****', 'fuck', 'swear', 1, now())`,
        [userid]
      );
    }

    store = fakeRedis();
    store.strings.set("user-token:game:zz_del_p@test.com", "token");
    store.strings.set(`chat-token:${p}`, "chat");
    store.strings.set(`sight:${p}`, "{}");
    store.strings.set(`sight:${q}`, "{}");
    store.strings.set(`sight:ally:${allianceId}`, "{}");
    store.strings.set(`sight:ally:${allianceId}:old`, "revoked");
    store.strings.set(`sight:ally:${allianceId}:build`, "cancel");
    store.strings.set(`sight:ally:${allianceId}:gen`, "generation");
    store.strings.set(`bot-check:routes:${p}:3`, "1");
    store.strings.set(`attackLogs:${q}:both`, "[]");
    store.strings.set(`attackLogs:${p}:undefined`, "[]");
    store.strings.set("leaderboards_x_v2", "[]");
    store.strings.set("sight:999999", "{}");
    store.strings.set("attackLogs:999999:both", "[]");
    const line = (userId: number, body: string) => JSON.stringify({ userId, displayName: "x", body, ts: 1 });
    store.lists.set("history:chat:mr2-global", [line(p, "mine"), line(q, "theirs"), line(p, "mine again")]);
    store.lists.set("bot-check:log", [JSON.stringify({ userid: p }), JSON.stringify({ userid: q })]);
    store.sets.set(`chat-ignore:${q}`, new Set([String(p), String(OTHER)]));
    store.sets.set(`chat-ignore:${p}`, new Set([String(q)]));
    store.sets.set("stats:active:2026-10-22", new Set([String(p), String(OTHER)]));
    await sql(`INSERT INTO bym.app_error (source, fingerprint, message, userids) VALUES ('browser', 'zz-del-fp', 'x', ARRAY[?, ?]::int[])`, [p, OTHER]);
    await sql(
      `INSERT INTO bym.app_error_reporter (error_id, userid, username, ip)
       SELECT id, u, n, '203.0.113.7' FROM bym.app_error, (VALUES (?::int, 'zz_del_p'), (?::int, 'other')) AS v (u, n) WHERE fingerprint = 'zz-del-fp'`,
      [p, OTHER]
    );

    return { p, q, r, allianceId, pq, qr, pr, notice };
  };

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("PRIVACY_TEST_DB must be a throwaway database, not bym");
    orm = await MikroORM.init({ ...ormConfig, dbName, debug: false, pool: { min: 0, max: 4 } });
  });

  beforeEach(reset);

  afterAll(async () => {
    await reset();
    await orm.close();
  });

  test("finds the account by name or id, and refuses a bot, a stranger or an ambiguous number", async () => {
    const p = await player("p");

    expect((await findAccount(orm.em, "ZZ_DEL_P")).userid).toBe(p);
    expect((await findAccount(orm.em, String(p))).username).toBe("zz_del_p");
    expect((await findAccount(orm.em, `id:${p}`)).username).toBe("zz_del_p");
    await expect(findAccount(orm.em, "zz_del_nobody")).rejects.toBeInstanceOf(AccountDeletionRefused);

    const numbered = await player(String(p));
    await sql(`UPDATE bym."user" SET username = ? WHERE userid = ?`, [String(p), numbered]);
    await expect(findAccount(orm.em, String(p))).rejects.toThrow(/say id:/);
    expect((await findAccount(orm.em, `name:${p}`)).userid).toBe(numbered);
    await sql(`UPDATE bym."user" SET username = 'zz_del_numbered' WHERE userid = ?`, [numbered]);

    await sql(`INSERT INTO bym.bot (userid, seed, persona, level, level_since, created_at) VALUES (?, 1, '{}', 1, now(), now())`, [p]);
    await expect(findAccount(orm.em, "zz_del_p")).rejects.toThrow(/bot/);
  });

  test("the dry run lists everything and changes nothing", async () => {
    const { p, q } = await world();
    const account = await findAccount(orm.em, "zz_del_p");

    const plan = await planAccountDeletion(orm.em, store.redis, account);

    expect(plan.rows).toMatchObject({
      "mail messages (in threads no one else will read)": 4,
      "mail threads (no one else will read)": 2,
      truces: 1,
      "alliance chat messages": 1,
      "alliance chat pins of their words (taken off)": 1,
      notifications: 1,
      "anti-cheat report": 1,
      "Map Room 1 neighbour lists": 1,
      "map cells (home and outposts)": 1,
      "account (login and email)": 1,
      "saves (yards, outposts, inferno)": 1,
      "battle records where they attacked (name replaced)": 1,
      "battle records where they defended (name replaced)": 1,
      "defence replays of attacks on them": 1,
      "defence replays where they attacked (name replaced)": 1,
      "the dashboard's monster counts of their attacks": 1,
      "the dashboard's monster counts of attacks on them (account number removed)": 1,
      "other bases last attacked by them (name replaced)": 1,
      "other players' block lists (id removed)": 1,
      [`mail threads kept for the other player (shown as "${DELETED_PLAYER_NAME}", truce cleared)`]: 1,
    });
    expect(plan.alliance).toBe(`leadership of "zz_del_pq" passes to zz_del_q (#${q})`);
    expect(plan.redis.keys.sort()).toEqual(
      [
        "user-token:game:zz_del_p@test.com",
        `chat-token:${p}`,
        `chat-ignore:${p}`,
        `sight:${p}`,
        `sight:${q}`,
        `sight:ally:${account.alliance_id}`,
        `sight:ally:${account.alliance_id}:old`,
        `sight:ally:${account.alliance_id}:build`,
        `sight:ally:${account.alliance_id}:gen`,
        `bot-check:routes:${p}:3`,
        `attackLogs:${p}:undefined`,
        `attackLogs:${q}:both`,
        "leaderboards_x_v2",
      ].sort()
    );
    expect(plan.redis).toMatchObject({ chatLines: 2, botCheckRows: 1, ignoreLists: 1, playLists: 1 });
    expect(plan.rows).toMatchObject({ "the dashboard's error groups (account number removed)": 1 });

    expect(await countOf(`bym."user" WHERE userid = ?`, [p])).toBe(1);
    expect(await countOf(`bym.message WHERE userid = ?`, [p])).toBe(3);
    expect(store.strings.has(`chat-token:${p}`)).toBe(true);
    expect(store.lists.get("history:chat:mr2-global")).toHaveLength(3);
  });

  test("deleting removes their rows and keys and keeps others' history without their name", async () => {
    const { p, q, r, allianceId, pq, qr, pr, notice } = await world();
    const account = await findAccount(orm.em, "zz_del_p");
    // A repair of P, and one of Q that P pressed.
    for (const [userid, by] of [[p, q], [q, p]])
      await sql(
        `INSERT INTO bym.player_repair (request_id, userid, username, kind, title, reason, changes, given, repaired_by, repaired_at)
         VALUES (?, ?, 'zz_del', 'shiny', 'Give back Shiny', 'lost', '[]', '{}', ?, now())`,
        [randomUUID(), userid, by]
      );

    const done = await deleteAccount(orm.em, store.redis, account);
    expect(done.rows["account (login and email)"]).toBe(1);

    // Their own rows.
    expect(await countOf(`bym."user" WHERE userid = ?`, [p])).toBe(0);
    expect(await countOf(`bym.save WHERE userid = ?`, [p])).toBe(0);
    expect(await countOf(`bym.world_map_cell WHERE uid = ?`, [p])).toBe(0);
    // The repairs of their account go; one they made for another player stays, without their number.
    expect(await countOf(`bym.player_repair WHERE userid = ?`, [p])).toBe(0);
    expect(await sql(`SELECT repaired_by FROM bym.player_repair WHERE userid = ?`, [q])).toEqual([{ repaired_by: null }]);
    // Mail no one else will read: R had blocked P, and the game's notice.
    expect(await countOf(`bym.thread WHERE threadid IN (?, ?)`, [pr, notice])).toBe(0);
    expect(await countOf(`bym.message WHERE threadid IN (?, ?)`, [pr, notice])).toBe(0);
    expect(await countOf(`bym.truce WHERE initiator_userid = ?`, [p])).toBe(0);
    expect(await countOf(`bym.alliance_message WHERE user_id = ?`, [p])).toBe(0);
    expect(await countOf(`bym.notification WHERE userid = ?`, [p])).toBe(0);
    expect(await countOf(`bym.report WHERE userid = ?`, [p])).toBe(0);
    expect(await countOf(`bym.maproom WHERE userid = ?`, [p])).toBe(0);
    expect(Number((await one<{ player_count: number }>(`SELECT player_count FROM bym.world WHERE uuid = ?`, [WORLD]))!.player_count)).toBe(2);

    // Other players' mail is untouched, and Q keeps the thread with P, its truce cleared.
    expect(await countOf(`bym.message WHERE threadid = ?`, [qr])).toBe(2);
    expect(await countOf(`bym.message WHERE threadid = ?`, [pq])).toBe(2);
    expect(
      await one<{ userid: number; targetid: number; truce_id: number | null; trucestate: string | null }>(
        `SELECT userid, targetid, truce_id, trucestate FROM bym.thread WHERE threadid = ?`,
        [pq]
      )
    ).toEqual({
      userid: p,
      targetid: q,
      truce_id: null,
      trucestate: null,
    });

    // Their pinned words are gone from its chat.
    expect(await one(`SELECT rev, author_id, body FROM bym.alliance_pin WHERE alliance_id = ?`, [allianceId])).toEqual({ rev: 2, author_id: null, body: null });
    // The alliance passes to Q.
    expect(await one<{ leader_userid: number; leader_name: string }>(`SELECT leader_userid, leader_name FROM bym.alliance WHERE id = ?`, [allianceId])).toEqual({
      leader_userid: q,
      leader_name: "zz_del_q",
    });
    expect((await one(`SELECT alliance_role FROM bym."user" WHERE userid = ?`, [q]))!.alliance_role).toBe("leader");

    // The monster counts: P's own attack gone, the one on P kept without P's number.
    expect(
      await sql(`SELECT attacker_userid, defender_userid FROM bym.monster_usage WHERE attacker_userid IN (?, ?, ?) ORDER BY attacker_userid`, [p, q, r])
    ).toEqual(
      [
        { attacker_userid: q, defender_userid: r },
        { attacker_userid: r, defender_userid: null },
      ].sort((one, other) => one.attacker_userid - other.attacker_userid)
    );

    // Battle records stay, with the name replaced; Q and R's own record is unchanged.
    const logs = await sql<{ attacker_username: string; defender_username: string; attacker_pic_square: string | null }>(
      `SELECT attacker_username, defender_username, attacker_pic_square FROM bym.attack_logs
        WHERE attacker_userid IN (?, ?, ?) ORDER BY id`,
      [p, q, r]
    );
    expect(logs).toEqual([
      { attacker_username: DELETED_PLAYER_NAME, defender_username: "zz_del_q", attacker_pic_square: null },
      { attacker_username: "zz_del_r", defender_username: DELETED_PLAYER_NAME, attacker_pic_square: "pic" },
      { attacker_username: "zz_del_q", defender_username: "zz_del_r", attacker_pic_square: "pic" },
    ]);
    expect((await one(`SELECT lastattackername FROM bym.save WHERE userid = ? AND type = 'main'`, [q]))!.lastattackername).toBe(
      DELETED_PLAYER_NAME
    );
    expect((await one(`SELECT blocked_users FROM bym."user" WHERE userid = ?`, [r]))!.blocked_users).toEqual([5]);

    // Defence replays of attacks on P go; the one P made on Q stays, watchable, without P's name.
    const replays = await sql<{ attacker_username: string; attacker_pic_square: string | null; defender_userid: number; replay_bytes: number }>(
      `SELECT attacker_username, attacker_pic_square, defender_userid, replay_bytes FROM bym.defence_replay
        WHERE attacker_userid IN (?, ?, ?) ORDER BY id`,
      [p, q, r]
    );
    expect(replays.map(({ replay_bytes, ...row }) => ({ ...row, stored: replay_bytes > 0 }))).toEqual([
      { attacker_username: DELETED_PLAYER_NAME, attacker_pic_square: null, defender_userid: q, stored: true },
      { attacker_username: `name_${q}`, attacker_pic_square: "pic", defender_userid: r, stored: true },
    ]);

    // Chat reports are kept until the daily clean-up.
    expect(await countOf(`bym.chat_report WHERE reported_id = ?`, [p])).toBe(1);

    // Their chat log lines and chat flags go; other players' stay.
    expect(await countOf(`bym.chat_log WHERE userid = ?`, [p])).toBe(0);
    expect(await countOf(`bym.chat_flag WHERE userid = ?`, [p])).toBe(0);
    expect(await countOf(`bym.chat_log WHERE userid = ?`, [q])).toBe(1);
    expect(await countOf(`bym.chat_flag WHERE userid = ?`, [q])).toBe(1);

    // Redis: their keys and lines go; everyone else's stay.
    expect([...store.strings.keys()].sort()).toEqual(["attackLogs:999999:both", "sight:999999"]);
    expect(store.lists.get("history:chat:mr2-global")!.map((raw) => JSON.parse(raw).body)).toEqual(["theirs"]);
    expect(store.lists.get("bot-check:log")).toEqual([JSON.stringify({ userid: q })]);
    expect([...store.sets.get(`chat-ignore:${q}`)!]).toEqual([String(OTHER)]);
    expect(store.sets.has(`chat-ignore:${p}`)).toBe(false);
    expect([...store.sets.get("stats:active:2026-10-22")!]).toEqual([String(OTHER)]);
    expect((await one(`SELECT userids FROM bym.app_error WHERE fingerprint = 'zz-del-fp'`))!.userids).toEqual([OTHER]);
    const senders = await sql<{ userid: number }>(
      `SELECT r.userid FROM bym.app_error_reporter r JOIN bym.app_error e ON e.id = r.error_id WHERE e.fingerprint = 'zz-del-fp'`
    );
    expect(senders.map((row) => Number(row.userid))).toEqual([OTHER]);
  });

  test("a kept thread goes once the player on its other side is deleted too", async () => {
    const { pq, qr } = await world();
    // A suggestion they posted on Discord stays, without their Discord id.
    await sql(`UPDATE bym."user" SET discord_id = '910000000000000077' WHERE username = 'zz_del_p'`);
    await sql(`INSERT INTO bym.discord_suggestion (thread_id, title, author_id, posted_at) VALUES ('zz_del', 'An idea', '910000000000000077', now())`);
    // The row that says their Discord account was paid stays, without their player number.
    await sql(`INSERT INTO bym.discord_link_reward (discord_hash, userid, amount) SELECT 'zz_del', userid, 100 FROM bym."user" WHERE username = 'zz_del_p'`);
    // Their Radio Tower's settings and everything it still had to send go.
    await sql(`INSERT INTO bym.radio_tower (userid, kinds, daily) SELECT userid, '{mail}', 10 FROM bym."user" WHERE username = 'zz_del_p'`);
    await sql(`INSERT INTO bym.radio_alert (userid, kind, at, due_at, expires_at, detail) SELECT userid, 'mail', 1, 1, 1, '{"from":"zz_radio"}' FROM bym."user" WHERE username = 'zz_del_p'`);
    // A Discord ticket of theirs stays, without their account and what was found out about it.
    await sql(
      `INSERT INTO bym.discord_ticket (channel_id, opened_at, player_userid, finding) SELECT 'zz_del', now(), userid, 'Their yard is empty.' FROM bym."user" WHERE username = 'zz_del_p'`
    );
    // What was worked out about that ticket, and about a report of theirs.
    await sql(`INSERT INTO bym.desk_case (case_key, ticket_id, answer, hand_state, handed_at, hand_facts) VALUES ('ticket-zz_del', 'zz_del', '{"draft":{}}', 'with', now(), '{}')`);
    const [{ id: reportId }] = (await sql(
      `INSERT INTO bym.bug_report (userid, message, game_version, screen, device) SELECT userid, 'help', '13', 'yard', 'phone' FROM bym."user" WHERE username = 'zz_del_p' RETURNING id`
    )) as [{ id: string }];
    await sql(`INSERT INTO bym.desk_case (case_key, bug_report_id, answer) VALUES (?, ?, '{}')`, [`report-${reportId}`, reportId]);
    const gone = await findAccount(orm.em, "zz_del_p");
    await deleteAccount(orm.em, store.redis, gone);
    for (const table of ["radio_tower", "radio_alert"]) expect(await countOf(`bym.${table} WHERE userid = ?`, [gone.userid])).toBe(0);
    expect(await one(`DELETE FROM bym.discord_link_reward WHERE discord_hash = 'zz_del' RETURNING userid, amount`)).toEqual({ userid: null, amount: 100 });
    expect(await one(`DELETE FROM bym.discord_ticket WHERE channel_id = 'zz_del' RETURNING player_userid, finding, finding_at`)).toEqual({
      player_userid: null,
      finding: "",
      finding_at: null,
    });
    expect(await one(`DELETE FROM bym.discord_suggestion WHERE thread_id = 'zz_del' RETURNING author_id`)).toEqual({ author_id: null });

    expect(await countOf(`bym.desk_case WHERE case_key IN ('ticket-zz_del', ?)`, [`report-${reportId}`])).toBe(0);

    const q = await findAccount(orm.em, "zz_del_q");
    const plan = await planAccountDeletion(orm.em, store.redis, q);
    expect(plan.rows).toMatchObject({
      "mail messages (in threads no one else will read)": 2,
      "mail threads (no one else will read)": 1,
      [`mail threads kept for the other player (shown as "${DELETED_PLAYER_NAME}", truce cleared)`]: 1,
    });

    await deleteAccount(orm.em, store.redis, q);
    expect(await countOf(`bym.thread WHERE threadid = ?`, [pq])).toBe(0);
    expect(await countOf(`bym.message WHERE threadid = ?`, [pq])).toBe(0);
    // R still has the thread with Q.
    expect(await countOf(`bym.message WHERE threadid = ?`, [qr])).toBe(2);
  });

  test("their profile and the reports of their photo go; their reports of others stay", async () => {
    const p = await player("p");
    const q = await player("q");
    await sql(`INSERT INTO bym.player_profile (userid, bio, photo, photo_version, photo_at) VALUES (?, 'hi', decode('00', 'hex'), 1, now())`, [p]);
    await sql(`INSERT INTO bym.photo_report (reporter_id, reported_id, photo_version) VALUES (?, ?, 1), (?, ?, 1)`, [q, p, p, q]);

    const done = await deleteAccount(orm.em, store.redis, await findAccount(orm.em, "zz_del_p"));
    expect(done.rows["profile (bio and photo)"]).toBe(1);
    expect(done.rows["reports of their profile photo"]).toBe(1);
    expect(await countOf(`bym.player_profile WHERE userid = ?`, [p])).toBe(0);
    expect(await countOf(`bym.photo_report WHERE reported_id = ?`, [p])).toBe(0);
    expect(await countOf(`bym.photo_report WHERE reported_id = ?`, [q])).toBe(1);
  });

  test("an alliance with no one else in it is disbanded", async () => {
    const p = await player("p");
    const allianceId = await alliance("solo", p, []);
    await sql(`INSERT INTO bym.alliance_message (alliance_id, user_id, body, created_at) VALUES (?, ?, 'hi', now())`, [allianceId, p]);
    store = fakeRedis();

    const done = await deleteAccount(orm.em, store.redis, await findAccount(orm.em, "zz_del_p"));

    expect(done.alliance).toBe(`alliance "zz_del_solo" is disbanded (no other members)`);
    expect(await countOf(`bym.alliance WHERE id = ?`, [allianceId])).toBe(0);
    expect(await countOf(`bym."user" WHERE userid = ?`, [p])).toBe(0);
  });

  test("a member who does not lead just leaves", async () => {
    const p = await player("p");
    const q = await player("q");
    const allianceId = await alliance("qp", q, [p]);
    store = fakeRedis();

    const done = await deleteAccount(orm.em, store.redis, await findAccount(orm.em, "zz_del_p"));

    expect(done.alliance).toBe(`leaves alliance "zz_del_qp"`);
    expect(await one<{ leader_userid: number }>(`SELECT leader_userid FROM bym.alliance WHERE id = ?`, [allianceId])).toEqual({ leader_userid: q });
  });

  test("their friendships, friend requests and friend helps go both ways, and their friends' counts drop", async () => {
    const p = await player("p");
    const q = await player("q");
    const r = await player("r");
    // P and Q are friends, Q and R are friends; P asked R, and R asked P earlier.
    await sql(`INSERT INTO bym.friend (userid, friend_userid) VALUES (?, ?), (?, ?), (?, ?), (?, ?)`, [p, q, q, p, q, r, r, q]);
    await sql(`UPDATE bym."user" SET friendcount = CASE WHEN userid = ? THEN 2 ELSE 1 END WHERE userid IN (?, ?, ?)`, [q, p, q, r]);
    await sql(
      `INSERT INTO bym.friend_request (from_userid, to_userid, status, created_at) VALUES (?, ?, 'pending', now()), (?, ?, 'declined', now())`,
      [p, r, r, p]
    );
    // P helped Q, and R helped P (issue #373).
    await sql(
      `INSERT INTO bym.friend_help (helper_userid, owner_userid, baseid, building_id, kind, help_day) VALUES (?, ?, '1', 1, 'speedup', now()), (?, ?, '1', 1, 'repair', now())`,
      [p, q, r, p]
    );
    // P sent Q a gift, and R sent P one (issue #375).
    await sql(
      `INSERT INTO bym.friend_gift (from_userid, to_userid, resource, amount, gift_day, expires_at) VALUES (?, ?, 'r1', 300, now(), now() + interval '7 days'), (?, ?, 'r2', 300, now(), now() + interval '7 days')`,
      [p, q, r, p]
    );
    store = fakeRedis();
    const account = await findAccount(orm.em, "zz_del_p");

    const plan = await planAccountDeletion(orm.em, store.redis, account);
    expect(plan.rows).toMatchObject({
      "their friends' friend counts (lowered)": 1,
      "friendships (both ways)": 2,
      "friend requests (sent and received)": 2,
      "friend helps (given and received)": 2,
      "friend gifts (sent and received)": 2,
    });
    expect(await countOf(`bym.friend WHERE userid = ? OR friend_userid = ?`, [p, p])).toBe(2);

    const done = await deleteAccount(orm.em, store.redis, account);
    expect(done.rows).toMatchObject({
      "their friends' friend counts (lowered)": 1,
      "friendships (both ways)": 2,
      "friend requests (sent and received)": 2,
      "friend helps (given and received)": 2,
      "friend gifts (sent and received)": 2,
    });
    expect(await countOf(`bym.friend WHERE userid = ? OR friend_userid = ?`, [p, p])).toBe(0);
    expect(await countOf(`bym.friend_request WHERE from_userid = ? OR to_userid = ?`, [p, p])).toBe(0);
    expect(await countOf(`bym.friend_help WHERE helper_userid = ? OR owner_userid = ?`, [p, p])).toBe(0);
    expect(await countOf(`bym.friend_gift WHERE from_userid = ? OR to_userid = ?`, [p, p])).toBe(0);
    expect(await countOf(`bym.friend WHERE userid IN (?, ?)`, [q, r])).toBe(2);
    const friendcounts = await sql<{ userid: number; friendcount: number }>(
      `SELECT userid, friendcount FROM bym."user" WHERE userid IN (?, ?) ORDER BY userid`,
      [q, r]
    );
    expect(friendcounts.map((row) => [Number(row.userid), Number(row.friendcount)])).toEqual([
      [q, 1],
      [r, 1],
    ]);
  });
});
