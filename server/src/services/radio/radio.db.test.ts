import { MikroORM } from "@mikro-orm/postgresql";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";

import { JOIN_SECONDS, radioSetup, STALE_SECONDS } from "../../config/RadioTowerConfig.js";
import { User } from "../../database/models/user.model.js";
import ormConfig from "../../mikro-orm.config.js";
import { FakeDiscordLink, FAKE_KEYS } from "../../testing/fakeDiscordLink.js";
import { disconnectLink } from "../discordLink/link.js";
import { switchLink } from "../discordLink/store.js";
import { noticeYardAttack } from "../maproom/v2/outpostNotices.js";
import { makeRadio, startRadio, type RadioDeps } from "./run.js";
import { changeRadio, forgetRadioAccount, radioView, type RadioChange } from "./settings.js";
import { forgetSignals, signalFriend, signalMail, signalsWaiting } from "./signal.js";
import { forgetRadioSeen, noteRadioSeen, setRadioHooks, setRadioOn } from "./state.js";
import { claimLooks, finishLook, lookSoon, noteNews, seenByOnline, storeSeen, takeTurns } from "./store.js";

/**
 * The Radio Tower from the switch to the message, against a pretend Discord
 * (real HTTP) and a real Postgres, with the test's own clock.
 *
 * Opt-in like Connect Discord's test: DASHBOARD_TEST_DB names a throwaway
 * database with every migration applied (never `bym`).
 */
const dbName = process.env.DASHBOARD_TEST_DB;
const A = 998_701;
const B = 998_702;
const ACCOUNT: Record<number, string> = { [A]: "900000000000000001", [B]: "900000000000000002" };
const START = Date.UTC(2026, 11, 28, 12) / 1000;
const TOWER = { "9": { id: 9, t: 113, X: 0, Y: 0, l: 1 } };

describe.skipIf(!dbName)("Radio Tower, end to end", () => {
  let orm: MikroORM;
  let discord: FakeDiscordLink;
  let clock: number;
  let radio: ReturnType<typeof makeRadio>;
  const seen = new Map<number, number>();

  const em = () => orm.em.fork();
  const sql = <R = Record<string, any>>(query: string, params: unknown[] = []) => em().execute<R[]>(query, params);
  const setup = () => radioSetup({ ...FAKE_KEYS, WEB_URL: "https://play.example.test/", DISCORD_LINK_API_URL: discord.apiUrl, RADIO_TOWER: "on" });
  /** A server just started: nothing remembered but the database. */
  const start = () =>
    makeRadio({
      em,
      setup,
      lastSeen: async (ids) => ids.map((id) => seen.get(id) ?? null),
      nowMs: () => clock * 1000,
      sleep: async () => {},
    });
  const at = async (seconds: number) => {
    clock = seconds;
    await radio.pass();
  };
  const tower = async (userid = A) => (await sql(`SELECT * FROM bym.radio_tower WHERE userid = ?`, [userid]))[0]!;
  const waiting = async () => {
    await radio.news();
    return Number((await sql(`SELECT count(*) AS n FROM bym.radio_alert WHERE userid IN (?, ?)`, [A, B]))[0]!.n);
  };
  const queued = async () => Number((await sql(`SELECT count(*) AS n FROM bym.radio_tower WHERE userid IN (?, ?) AND (try_id IS NOT NULL OR test_until IS NOT NULL)`, [A, B]))[0]!.n);
  const change = (what: RadioChange & { test?: boolean }, userid = A, buildings: object = TOWER) =>
    changeRadio(em(), userid, { buildingdata: buildings as never, savetime: clock }, what, clock, setup());
  /** Switched on, its test message arrived, and gone from the game. */
  const ready = async (what: RadioChange = {}, userid = A) => {
    expect(await change({ on: true, ...what }, userid)).toBeNull();
    await radio.pass();
    expect((await tower(userid)).tested).toBe(true);
    await sql(`UPDATE bym.radio_tower SET seen_at = 0 WHERE userid = ?`, [userid]);
    discord.inbox.length = 0;
  };
  /** An attack as its landing tells it: the in-game notice, in a transaction. */
  const notice = (tx: ReturnType<typeof em>, userid: number) =>
    noticeYardAttack(tx, { yard: { baseid: `${userid}00`, saveuserid: userid, damage: 42 }, attacker: { userid: userid === A ? B : A, username: "Zed" }, defenderDelta: null, now: clock });
  const attack = (userid = A) => em().transactional((tx) => notice(tx, userid));
  const yard = (buildings: object, userid = A) =>
    sql(`UPDATE bym.save SET buildingdata = ?::jsonb, buildinghealthdata = '{}', savetime = ? WHERE userid = ? AND type = 'main'`, [JSON.stringify(buildings), clock, userid]);

  const clean = async () => {
    for (const table of ["radio_alert", "radio_tower", "radio_noted"]) await sql(`DELETE FROM bym.${table}`);
    await sql(`DELETE FROM bym.message WHERE targetid IN (?, ?)`, [A, B]);
    await sql(`DELETE FROM bym.thread WHERE targetid IN (?, ?)`, [A, B]);
    await sql(`UPDATE bym."user" SET save_basesaveid = NULL WHERE userid IN (?, ?)`, [A, B]);
    await sql(`DELETE FROM bym.save WHERE saveuserid IN (?, ?)`, [A, B]);
    await sql(`DELETE FROM bym."user" WHERE userid IN (?, ?)`, [A, B]);
    await sql(`DELETE FROM bym.game_setting WHERE key IN ('discord_link', 'radio_tower_since')`);
  };

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("Never the game's own database");
    orm = await MikroORM.init({ ...ormConfig, dbName: dbName!, debug: false, pool: { min: 0, max: 8 } });
  });
  beforeEach(async () => {
    await clean();
    seen.clear();
    forgetRadioSeen();
    forgetSignals();
    clock = START;
    discord = new FakeDiscordLink();
    for (const userid of [A, B]) {
      const fork = em();
      fork.persist(fork.create(User, { userid, username: `zz_radio_${userid}`, email: `zz_radio_${userid}@example.test`, password: "x" } as never));
      await fork.flush();
      const [save] = await sql<{ basesaveid: number }>(
        `INSERT INTO bym.save (userid, saveuserid, baseid, type, points, basevalue, createtime, name, credits, attacks, takeover_date, created_at, lastupdate_at, savetime, buildingdata)
         VALUES (?, ?, ?, 'main', '0', '0', 0, 'yard', 0, '[]', now(), now(), now(), ?, ?::jsonb) RETURNING basesaveid`,
        [userid, userid, `${userid}00`, START, JSON.stringify(TOWER)]
      );
      await sql(`UPDATE bym."user" SET save_basesaveid = ?, discord_id = ?, discord_tag = ?, discord_verified = true WHERE userid = ?`, [save!.basesaveid, ACCOUNT[userid]!, `tag_${userid}`, userid]);
      discord.members.add(ACCOUNT[userid]!);
    }
    await switchLink(em(), true, A);
    setRadioOn(true);
    radio = start();
  });
  afterEach(() => {
    setRadioOn(false);
    return discord.stop();
  });
  afterAll(async () => {
    if (!orm) return;
    await clean();
    await orm.close();
  });

  test("needs a built tower and a connected Discord account", async () => {
    expect(await change({ on: true }, A, {})).toBe("noTower");
    expect(await change({ on: true }, A, { "9": { ...TOWER["9"], cB: 300 } })).toBe("noTower");
    await sql(`UPDATE bym."user" SET discord_verified = false WHERE userid = ?`, [A]);
    expect(await change({ on: true })).toBe("notConnected");
    expect(await radioView(em(), A, clock, setup())).toMatchObject({ available: true, discord: null, on: false });
  });

  test("first settings: attacks, mail and buildings on, the rest off, 10 a day, no quiet hours", async () => {
    expect(await radioView(em(), A, clock, setup())).toMatchObject({
      on: false,
      test: "none",
      kinds: { attacks: true, mail: true, buildings: true, friends: false, monsters: false, protection: false, events: false },
      daily: 10,
      quiet: { on: false },
    });
  });

  test("switching on sends the test message first; until it arrives nothing else is noted", async () => {
    await change({ on: true });
    expect(await radioView(em(), A, clock, setup())).toMatchObject({ on: true, test: "sending" });
    await attack();
    expect(await waiting()).toBe(0);
    await radio.pass();
    expect(discord.inbox.map((one) => one.to)).toEqual([ACCOUNT[A]!]);
    expect(discord.inbox[0]!.content).toContain("Your Radio Tower works.");
    expect(discord.inbox[0]!.body.allowed_mentions).toEqual({ parse: [] });
    expect(await radioView(em(), A, clock, setup())).toMatchObject({ on: true, test: "arrived", paused: null });
  });

  test("the first attack is sent at once, what follows in 30 minutes comes as one message", async () => {
    await ready();
    await at(START + 100);
    await attack();
    await radio.pass();
    expect(discord.inbox.length).toBe(1);
    clock += 300;
    await attack();
    signalMail(A, { from: "Zed" }, clock);
    clock += 300;
    await attack();
    await radio.pass();
    expect(discord.inbox.length).toBe(1);
    await at(START + 100 + JOIN_SECONDS);
    expect(discord.inbox.length).toBe(2);
    expect(discord.inbox[1]!.content.match(/attacked your yard/g)?.length).toBe(2);
    expect(discord.inbox[1]!.content).toContain("New message from Zed.");
    expect(await tower()).toMatchObject({ day_count: 2 });
  });

  test("a private message says who, never what; friends only when switched on", async () => {
    await ready();
    signalMail(A, { from: "Zed" }, clock);
    signalFriend(A, { news: "request", name: "Yan" }, clock);
    await at(clock + JOIN_SECONDS);
    expect(discord.inbox.length).toBe(1);
    expect(discord.inbox[0]!.content.split("\n")[0]).toBe("New message from Zed.");
    await change({ kinds: { friends: true } });
    clock += 5;
    signalFriend(A, { news: "request", name: "Yan" }, clock);
    await at(clock + JOIN_SECONDS);
    expect(discord.inbox[1]!.content).toContain("Yan wants to be your friend.");
  });

  test("a finished upgrade is told once, though the server restarts, and the yard is not written", async () => {
    await ready();
    await yard({ ...TOWER, "2": { id: 2, t: 6, X: 0, Y: 200, l: 1, cU: 1000 }, "3": { id: 3, t: 6, X: 0, Y: 400, l: 2, cU: 50_000 } });
    const row = async () => (await sql(`SELECT md5(s::text) AS sum FROM bym.save s WHERE userid = ?`, [A]))[0]!.sum;
    const before = await row();
    await lookSoon(em(), A, clock);
    await at(START + 400);
    expect(Number((await tower()).look_at)).toBe(START + 1000);
    await at(START + 1000);
    expect(await waiting()).toBe(1);
    radio = start();
    // As if the look had been cut off before its last write.
    await sql(`UPDATE bym.radio_tower SET look_at = ? WHERE userid = ?`, [clock, A]);
    await at(START + 1001);
    expect(await waiting()).toBe(1);
    await at(START + 1000 + JOIN_SECONDS);
    expect(discord.inbox.length).toBe(1);
    expect(discord.inbox[0]!.content.split("\n")[0]).toBe("Storage Silo is now level 2.");
    expect(await row()).toBe(before);
  });

  test("an outpost's upgrade is told with its place, from the map's slice or the whole row", async () => {
    await ready();
    for (const [i, sliced] of [true, false].entries()) {
      const buildings = JSON.stringify({ "1": { id: 1, t: 6, X: 0, Y: 0, l: 1, cU: 1000 } });
      await sql(
        `INSERT INTO bym.save (userid, saveuserid, baseid, type, points, basevalue, createtime, name, credits, attacks, takeover_date, created_at, lastupdate_at, savetime, buildingdata, mapdata)
         VALUES (?, ?, ?, 'outpost', '0', '0', 0, 'op', 0, '[]', now(), now(), now(), ?, ?::jsonb, ?::jsonb)`,
        [A, A, `10000${100 + i}00${10 + i}`, clock, buildings, sliced ? `{"v":1,"b":${buildings}}` : null]
      );
    }
    await lookSoon(em(), A, clock);
    await at(START + 1000);
    expect(await waiting()).toBe(2);
    await at(clock + JOIN_SECONDS);
    expect(discord.inbox[0]!.content.match(/Storage Silo on your outpost at \(\d+, \d+\) is now level 2\./g)?.length).toBe(2);
  });

  test("nothing goes out while they play, and what they saw is dropped", async () => {
    await ready();
    await at(START + 100);
    seen.set(A, clock - 5);
    await attack();
    await radio.pass();
    expect(await waiting()).toBe(1);
    // They are still there half a minute later.
    noteRadioSeen(A, clock + 30);
    await at(clock + 110);
    expect(discord.inbox).toEqual([]);
    expect(await waiting()).toBe(0);
  });

  test("quiet hours hold an attack until they end", async () => {
    await ready({ quiet: { on: true, from: 12 * 60 + 30, to: 16 * 60 }, tz: "UTC" });
    clock = START + 3600;
    await attack();
    await radio.pass();
    await at(START + 3 * 3600);
    expect(discord.inbox).toEqual([]);
    await at(START + 4 * 3600);
    expect(discord.inbox.length).toBe(1);
    expect(discord.inbox[0]!.content).toContain("From your quiet hours:");
  });

  test("a player who shut the bot out is paused and told why; a new test message starts it again", async () => {
    await ready();
    discord.blocked.add(ACCOUNT[A]!);
    await attack();
    await radio.pass();
    expect(await radioView(em(), A, clock, setup())).toMatchObject({ on: true, paused: "blocked" });
    await attack();
    expect([await waiting(), await queued()]).toEqual([0, 0]);
    // Still shut out
    clock += 5;
    await change({ test: true });
    await radio.pass();
    expect(await radioView(em(), A, clock, setup())).toMatchObject({ paused: "blocked", test: "lost" });
    discord.blocked.clear();
    clock += 5;
    await change({ test: true });
    await radio.pass();
    expect(await radioView(em(), A, clock, setup())).toMatchObject({ paused: null, test: "arrived" });
  });

  test("a player who left the server is paused as such", async () => {
    await ready();
    discord.members.delete(ACCOUNT[A]!);
    await attack();
    await radio.pass();
    expect((await tower()).paused).toBe("left");
  });

  test("the chat is opened once and kept; a chat Discord no longer knows is opened again", async () => {
    await ready();
    expect(discord.chats.size).toBe(1);
    const { channel_id } = await tower();
    expect(channel_id).not.toBeNull();
    discord.chats.clear();
    await attack();
    await radio.pass();
    expect(discord.inbox).toEqual([]);
    await at(clock + 5);
    expect(discord.inbox.length).toBe(1);
  });

  test("a message whose answer was lost arrives once", async () => {
    await ready();
    discord.next.push({ status: 500, taken: true, only: "send" });
    await attack();
    await radio.pass();
    expect([discord.inbox.length, await queued()]).toEqual([1, 1]);
    await at(clock + 20);
    expect([discord.inbox.length, await queued()]).toEqual([1, 0]);
  });

  test("an unclear message is not repeated once Discord may have forgotten it", async () => {
    await ready();
    discord.next.push({ status: 500, taken: true, only: "send" });
    await attack();
    await radio.pass();
    radio = start();
    await at(clock + 200);
    expect([discord.inbox.length, await queued()]).toEqual([1, 0]);
  });

  test("Discord's wait is obeyed", async () => {
    await ready();
    discord.next.push({ status: 429, body: { retry_after: 40 }, headers: { "retry-after": "40" }, only: "send" });
    await attack();
    await radio.pass();
    await at(clock + 30);
    expect(discord.inbox).toEqual([]);
    await at(clock + 11);
    expect(discord.inbox.length).toBe(1);
  });

  test("Discord down for hours: old news is dropped, not sent in a burst", async () => {
    await ready({}, A);
    await at(clock + 5);
    await ready({}, B);
    discord.down = 503;
    for (const end = clock + STALE_SECONDS + 1800; clock < end; ) {
      await attack(A);
      await attack(B);
      await at(clock + 600);
    }
    discord.down = null;
    // Up to ten minutes until the next try.
    for (let i = 0; i < 12; i += 1) await at(clock + 60);
    const to = (userid: number) => discord.inbox.filter((one) => one.to === ACCOUNT[userid]).length;
    expect(to(A)).toBeLessThanOrEqual(2);
    expect(to(B)).toBeLessThanOrEqual(2);
    expect(to(A) + to(B)).toBeGreaterThan(0);
  });

  test("a refused token pauses nobody and calls nobody", async () => {
    await ready();
    discord.next.push({ status: 401, only: "send" });
    await attack();
    await radio.pass();
    expect((await tower()).paused).toBeNull();
    await at(clock + 60);
    expect(discord.inbox).toEqual([]);
  });

  test("switching off drops what waits and keeps the choices; switching on again needs no second test", async () => {
    await ready({ daily: 20, kinds: { events: true } });
    signalMail(A, { from: "Zed" }, clock);
    await change({ on: false });
    expect(await waiting()).toBe(0);
    await attack();
    expect(await waiting()).toBe(0);
    await change({ on: true });
    expect(await queued()).toBe(0);
    expect(await radioView(em(), A, clock, setup())).toMatchObject({ on: true, test: "arrived", daily: 20, kinds: { events: true } });
  });

  test("disconnecting Discord stops the alerts, forgets the chat and keeps the choices", async () => {
    await ready({ daily: 5 });
    signalMail(A, { from: "Zed" }, clock);
    await forgetRadioAccount(em(), A);
    expect(await tower()).toMatchObject({ is_on: false, tested: false, discord_id: null, channel_id: null, daily: 5 });
    expect(await waiting()).toBe(0);
  });

  test("a different Discord account gets no alert until its own test message", async () => {
    await ready();
    await sql(`UPDATE bym."user" SET discord_id = '900000000000000003' WHERE userid = ?`, [A]);
    await attack();
    expect(await waiting()).toBe(0);
    expect(await radioView(em(), A, clock, setup())).toMatchObject({ test: "none" });
  });

  test("switched off for everybody, nothing is noted or sent", async () => {
    await ready();
    await attack();
    await switchLink(em(), false, A);
    await radio.pass();
    expect(discord.inbox).toEqual([]);
    await attack();
    expect(await waiting()).toBe(0);
    expect(await change({ on: true })).toBe("off");
    // Nor is anything saved or shown.
    const row = await tower();
    for (const what of [{ daily: 5 }, { kinds: { events: true } }, { on: false }] as const) expect(await change(what)).toBe("off");
    expect(await tower()).toEqual(row);
    expect(await radioView(em(), A, clock, setup())).toMatchObject({ available: false, on: false, discord: null });
  });

  test("an attack that is rolled back leaves no alert", async () => {
    await ready();
    await em()
      .transactional(async (tx) => {
        await notice(tx, A);
        throw new Error("undone");
      })
      .catch(() => {});
    await radio.pass();
    expect([await waiting(), await queued(), discord.inbox.length]).toEqual([0, 0, 0]);
  });

  test("two servers at once send one message", async () => {
    await ready();
    await attack();
    const other = start();
    await Promise.all([radio.pass(), other.pass()]);
    await at(clock + 2);
    expect(discord.inbox.length).toBe(1);
  });

  /* ── What the review of 28 Dec 2026 found (its numbers) ── */

  /** Runs `then` the first time a call waits its turn, once another player's message has arrived. */
  const whileWaiting = (then: () => Promise<unknown>) => {
    let done = false;
    return makeRadio({
      em,
      setup,
      lastSeen: async (ids) => ids.map((id) => seen.get(id) ?? null),
      nowMs: () => clock * 1000,
      sleep: async () => {
        if (done) return;
        done = true;
        for (let i = 0; i < 200 && discord.inbox.length === 0; i += 1) await Bun.sleep(5);
        await then();
      },
    });
  };
  const bothAttacked = async () => {
    await ready({}, A);
    await at(clock + 5);
    await ready({}, B);
    clock += 10;
    await attack(A);
    await attack(B);
  };
  /** What {@link startRadio} connects, without its timer. */
  const hooked = () => {
    setRadioHooks({ wake: () => {}, onReturn: (userid) => void lookSoon(em(), userid, clock) });
    return { stop: () => setRadioHooks(null) };
  };
  const userOf = async (userid: number) => (await em().findOne(User, { userid }))!;

  test("1: a message already taken to be sent does not reach an account disconnected meanwhile", async () => {
    await bothAttacked();
    radio = whileWaiting(async () => {
      for (const userid of [A, B]) await disconnectLink({ em, redis: null as never }, await userOf(userid));
    });
    await radio.pass();
    expect(discord.inbox.length).toBe(1);
    expect(await queued()).toBe(0);
    expect([(await tower(A)).channel_id, (await tower(B)).channel_id]).toEqual([null, null]);
  });

  test("1: nor one that moved to another game account", async () => {
    await bothAttacked();
    radio = whileWaiting(async () => {
      await sql(`UPDATE bym."user" SET discord_id = NULL, discord_verified = false WHERE userid IN (?, ?)`, [A, B]);
      await sql(`UPDATE bym."user" SET discord_id = ?, discord_verified = true WHERE userid = ?`, [ACCOUNT[A], B]);
      await sql(`UPDATE bym."user" SET discord_id = ?, discord_verified = true WHERE userid = ?`, [ACCOUNT[B], A]);
    });
    await radio.pass();
    expect(discord.inbox.length).toBe(1);
  });

  test("1: nor a player who switched alerts off, or deleted the account", async () => {
    for (const end of [
      async () => void (await Promise.all([change({ on: false }, A), change({ on: false }, B)])),
      async () => void (await sql(`DELETE FROM bym.radio_alert`), await sql(`DELETE FROM bym.radio_tower`)),
    ]) {
      await sql(`DELETE FROM bym.radio_tower`);
      radio = start();
      await bothAttacked();
      radio = whileWaiting(end);
      await radio.pass();
      expect(discord.inbox.length).toBe(1);
      clock += 3600;
    }
  });

  test("1: another Discord account gets nothing before its own test, also when the kept chat is gone", async () => {
    await ready();
    await sql(`UPDATE bym.radio_tower SET channel_id = NULL WHERE userid = ?`, [A]);
    discord.next.push({ status: 503, only: "open" });
    await attack();
    await radio.pass();
    await sql(`UPDATE bym."user" SET discord_id = '900000000000000003' WHERE userid = ?`, [A]);
    discord.members.add("900000000000000003");
    for (let i = 0; i < 10; i += 1) await at(clock + 60);
    expect(discord.inbox).toEqual([]);
  });

  test("1: disconnecting and forgetting the chat are one step: both or neither", async () => {
    await ready();
    const broken = () => {
      const fork = em();
      const real = fork.execute.bind(fork);
      const wrap = (target: any): any =>
        new Proxy(target, {
          get: (from, key) => {
            if (key === "transactional") return (run: (tx: unknown) => unknown) => from.transactional((tx: unknown) => run(wrap(tx)));
            if (key === "execute") return (query: string, params: unknown[]) => (/radio_tower/.test(query) ? Promise.reject(new Error("no")) : from.execute(query, params));
            const value = from[key];
            return typeof value === "function" ? value.bind(from) : value;
          },
        });
      void real;
      return wrap(fork);
    };
    await disconnectLink({ em: broken, redis: null as never }, await userOf(A)).catch(() => {});
    expect((await sql(`SELECT discord_id FROM bym."user" WHERE userid = ?`, [A]))[0]!.discord_id).toBe(ACCOUNT[A]);
  });

  test("2: an attack lands though nothing of the Radio Tower can be written", async () => {
    await ready();
    await sql(`ALTER TABLE bym.radio_alert RENAME TO radio_alert_gone`);
    try {
      await attack();
    } finally {
      await sql(`ALTER TABLE bym.radio_alert_gone RENAME TO radio_alert`);
    }
    expect(Number((await sql(`SELECT count(*) AS n FROM bym.message WHERE targetid = ?`, [A]))[0]!.n)).toBe(1);
  });

  test("2: nor does an attack wait for a row of the Radio Tower that is held", async () => {
    await ready();
    let landed = false;
    await em().transactional(async (tx) => {
      await tx.execute(`LOCK TABLE bym.radio_alert, bym.radio_tower, bym.radio_noted IN ACCESS EXCLUSIVE MODE`);
      await Promise.race([attack().then(() => (landed = true)), Bun.sleep(1500)]);
    });
    expect(landed).toBe(true);
  });

  test("3: perhaps delivered, then told to wait ten minutes: it is not sent a second time", async () => {
    await ready();
    discord.next.push({ status: 500, taken: true, only: "send" }, { status: 429, body: { retry_after: 600 }, headers: { "retry-after": "600" }, only: "send" });
    await attack();
    await radio.pass();
    radio = start();
    discord.forgetNonces();
    for (let i = 0; i < 45; i += 1) await at(clock + 20);
    expect([discord.inbox.length, await queued()]).toEqual([1, 0]);
  });

  const held = async () => {
    discord.next.push({ status: 429, body: { retry_after: 600 }, headers: { "retry-after": "600" }, only: "send" });
    await attack();
    await radio.pass();
    expect(discord.inbox).toEqual([]);
  };

  test("4: they came back before the next try: nothing is sent", async () => {
    await ready();
    await held();
    noteRadioSeen(A, clock + 580);
    await at(clock + 601);
    await at(clock + 120);
    expect(discord.inbox).toEqual([]);
  });

  test("4: quiet hours began before the next try: it comes when they end", async () => {
    await ready({ quiet: { on: true, from: 12 * 60 + 5, to: 20 * 60 }, tz: "UTC" });
    await held();
    await at(clock + 601);
    await at(START + 4 * 3600);
    expect(discord.inbox).toEqual([]);
    await at(START + 8 * 3600);
    expect(discord.inbox.length).toBe(1);
    expect(discord.inbox[0]!.content).toContain("From your quiet hours:");
  });

  test("4: attack alerts were switched off before the next try: nothing is sent", async () => {
    await ready();
    await held();
    await change({ kinds: { attacks: false } });
    await at(clock + 601);
    expect(discord.inbox).toEqual([]);
  });

  test("5: while Discord is down, what waits for one player stays few and is gone after its time", async () => {
    await ready();
    discord.down = 503;
    for (let i = 0; i < 12 && radio.calls.rest() === 0; i += 1) {
      await attack();
      await at(clock + 60);
    }
    expect(radio.calls.rest()).toBeGreaterThan(0);
    for (let round = 0; round < 6; round += 1) {
      await Promise.all(Array.from({ length: 30 }, () => attack()));
      await at(clock + 30);
    }
    expect(await waiting()).toBeLessThanOrEqual(100);
    discord.down = 401;
    for (const end = clock + STALE_SECONDS + JOIN_SECONDS + 3700; clock < end; ) await at(clock + 300);
    expect([await waiting(), await queued()]).toEqual([0, 0]);
  }, 60_000);

  test("5: news for 40,000 players while Discord is down: each pass is short, and in the end nothing is left", async () => {
    const FIRST = 6_000_000;
    const N = 40_000;
    const drop = () => sql(`DELETE FROM bym."user" WHERE userid >= ? AND userid < ?`, [FIRST, FIRST + N]);
    const left = async (from: string) => Number((await sql(`SELECT count(*) AS n FROM bym.${from} AND userid >= ?`, [FIRST]))[0]!.n);
    await drop();
    await ready();
    try {
      await sql(
        `INSERT INTO bym."user" SELECT (jsonb_populate_record(u, jsonb_build_object('userid', n, 'username', 'zz_many_' || n, 'email', 'zz_many_' || n || '@example.test', 'save_basesaveid', NULL, 'discord_id', (700000000000000000 + n)::text))).*
           FROM bym."user" u, generate_series(?::int, ?::int) n WHERE u.userid = ?`,
        [FIRST, FIRST + N - 1, A]
      );
      const expires = clock + JOIN_SECONDS + STALE_SECONDS;
      await sql(
        `INSERT INTO bym.radio_tower (userid, is_on, kinds, daily, tested, discord_id, channel_id, due_at, rank)
         SELECT n, true, '{attacks,mail}', 10, true, (700000000000000000 + n)::text, n::text, ?, n % 2 * 2 FROM generate_series(?::int, ?::int) n`,
        [clock, FIRST, FIRST + N - 1]
      );
      await sql(
        `INSERT INTO bym.radio_alert (userid, kind, at, due_at, expires_at, detail) SELECT n, 'mail', ?, ?, ?, '{"from":"Zed"}' FROM generate_series(?::int, ?::int) n`,
        [clock, clock, expires, FIRST, FIRST + N - 1]
      );
      discord.down = 503;
      const calls = discord.calls.length;
      let longest = 0;
      for (let i = 0; i < 10; i += 1) {
        const from = performance.now();
        await at(clock + 600);
        longest = Math.max(longest, performance.now() - from);
      }
      expect(longest).toBeLessThan(5_000);
      // Only a handful of the news became messages; the rest goes on joining.
      expect(await left("radio_tower WHERE try_id IS NOT NULL")).toBeLessThan(1_000);
      expect(discord.calls.length - calls).toBeLessThan(200);
      await at(expires + 1);
      for (let i = 0; i < 4; i += 1) await at(clock + 600);
      expect([await left("radio_alert WHERE true"), await left("radio_tower WHERE due_at IS NOT NULL")]).toEqual([0, 0]);
    } finally {
      await sql(`DELETE FROM bym.radio_alert WHERE userid >= ?`, [FIRST]);
      await drop();
    }
  }, 120_000);

  test("6: ten test messages an hour, whichever way they are asked for", async () => {
    await ready();
    discord.blocked.add(ACCOUNT[A]!);
    for (let i = 0; i < 20; i += 1) {
      await change(i % 2 ? { on: true } : { test: true });
      await at(clock + 10);
    }
    expect(discord.calls.filter((call) => call.endsWith("/messages")).length).toBeLessThanOrEqual(10);
    clock += 3600;
    discord.blocked.clear();
    expect(await change({ test: true })).toBeNull();
    await radio.pass();
    expect((await tower()).tested).toBe(true);
    expect((await tower()).paused).toBeNull();
  });

  test("7: a message that arrives after midnight counts for the new day, and the next attack waits from then", async () => {
    await ready({ daily: 5, tz: "UTC" });
    clock = START + 12 * 3600 - 300;
    await held();
    await at(clock + 601);
    const arrived = clock;
    expect(discord.inbox.length).toBe(1);
    expect((await radioView(em(), A, clock, setup())).sentToday).toBe(1);
    clock += 60;
    await attack();
    await at(arrived + JOIN_SECONDS - 60);
    expect(discord.inbox.length).toBe(1);
    await at(arrived + JOIN_SECONDS);
    expect(discord.inbox.length).toBe(2);
  });

  test("7: a message that surely never arrived takes no place in the day", async () => {
    await ready();
    discord.next.push({ status: 400, body: { code: 50035 }, only: "send" });
    await attack();
    await radio.pass();
    expect([discord.inbox.length, await queued()]).toEqual([0, 0]);
    expect((await radioView(em(), A, clock, setup())).sentToday).toBe(0);
  });

  test("8: back for three minutes to start an upgrade: its end is told", async () => {
    await ready();
    await at(START + 400);
    expect((await tower()).look_at).toBeNull();
    noteRadioSeen(A, clock);
    radio = start();
    const { stop } = hooked();
    try {
      noteRadioSeen(A, clock + 200);
      clock += 200;
      await yard({ ...TOWER, "2": { id: 2, t: 6, X: 0, Y: 200, l: 1, cU: 1000 } });
      await Bun.sleep(50);
    } finally {
      stop();
    }
    for (let i = 0; i < 60; i += 1) await at(clock + 60);
    expect(discord.inbox.length).toBe(1);
    expect(discord.inbox[0]!.content).toContain("Storage Silo is now level 2.");
  });

  test("9: Protection won while away is told before it ends, also with attack alerts off", async () => {
    await ready({ kinds: { attacks: false, protection: true } });
    await at(START + 400);
    expect((await tower()).look_at).toBeNull();
    await sql(`UPDATE bym.save SET protected = ? WHERE userid = ? AND type = 'main'`, [clock + 36 * 3600, A]);
    const ends = clock + 36 * 3600;
    await attack();
    await at(clock + 5);
    await at(ends - 3600);
    await at(clock + JOIN_SECONDS);
    expect(discord.inbox.length).toBe(1);
    expect(discord.inbox[0]!.content).toContain("Your Protection runs out in less than 1 hour.");
  });

  test("11: another time zone does not give a second day's messages", async () => {
    await ready({ daily: 5, tz: "UTC" });
    clock = Date.UTC(2026, 11, 28, 14) / 1000;
    for (let i = 0; i < 5; i += 1) {
      await attack();
      await radio.pass();
      clock += JOIN_SECONDS;
    }
    expect(discord.inbox.length).toBe(5);
    clock = Date.UTC(2026, 11, 28, 19) / 1000;
    for (const tz of ["Asia/Singapore", "UTC", "Pacific/Kiritimati", "America/New_York"]) {
      await change({ tz });
      clock += JOIN_SECONDS;
      await attack();
      await radio.pass();
    }
    expect(discord.inbox.length).toBe(5);
  });

  test("12: 1,600 outposts with one job: still ten minutes between two looks", async () => {
    await ready();
    const job = JSON.stringify({ "1": { id: 1, t: 6, X: 0, Y: 0, l: 1, cU: 90 }, "2": { id: 2, t: 6, X: 0, Y: 200, l: 1, cU: 200 } });
    await sql(
      `INSERT INTO bym.save (userid, saveuserid, baseid, type, points, basevalue, createtime, name, credits, attacks, takeover_date, created_at, lastupdate_at, savetime, buildingdata, mapdata)
       VALUES (?, ?, '10000100010', 'outpost', '0', '0', 0, 'op', 0, '[]', now(), now(), now(), ?, ?::jsonb, ?::jsonb)`,
      [A, A, clock, job, `{"v":1,"b":${job}}`]
    );
    await sql(`UPDATE bym.save SET outposts = (SELECT jsonb_agg(jsonb_build_array(n, n, n::text)) FROM generate_series(1, 1600) n) WHERE userid = ? AND type = 'main'`, [A]);
    await lookSoon(em(), A, clock - 300);
    await at(clock + 1);
    expect(Number((await tower()).look_at)).toBeGreaterThanOrEqual(clock + 600);
  });

  test("13: switched off in the dashboard during a long backlog: it stops there", async () => {
    await ready({}, A);
    await at(clock + 5);
    await ready({}, B);
    clock += 10;
    await attack(A);
    await attack(B);
    let sent = 0;
    radio = makeRadio({
      em,
      setup,
      lastSeen: async (ids) => ids.map((id) => seen.get(id) ?? null),
      nowMs: () => clock * 1000,
      sleep: async () => {
        if (sent++ > 0) return;
        for (let i = 0; i < 200 && discord.inbox.length === 0; i += 1) await Bun.sleep(5);
        await switchLink(em(), false, A);
      },
    });
    await radio.pass();
    expect(discord.inbox.length).toBe(1);
  });

  test("14: the server stops right after the test message arrived: the alerts start all the same, or nothing is lost", async () => {
    await change({ on: true });
    let broke = false;
    const flaky = () => {
      const wrap = (target: any): any =>
        new Proxy(target, {
          get: (from, key) => {
            if (key === "transactional") return (run: (tx: unknown) => unknown) => from.transactional((tx: unknown) => run(wrap(tx)));
            if (key === "execute")
              return (query: string, params: unknown[]) => {
                if (discord.inbox.length > 0 && !broke && /tested = true/.test(query)) {
                  broke = true;
                  return Promise.reject(new Error("the server stopped"));
                }
                return from.execute(query, params);
              };
            const value = from[key];
            return typeof value === "function" ? value.bind(from) : value;
          },
        });
      return wrap(em());
    };
    radio = makeRadio({ em: flaky, setup, lastSeen: async (ids) => ids.map(() => null), nowMs: () => clock * 1000, sleep: async () => {} });
    await radio.pass();
    expect(broke).toBe(true);
    radio = start();
    await at(clock + 61);
    // A look at the same player may have held their row in that round.
    await radio.pass();
    expect((await tower()).tested).toBe(true);
    expect(discord.inbox.length).toBe(1);
  });

  test("2: an attack committed just before the server stopped is told by the next one, once", async () => {
    await ready();
    await attack();
    await sql(`UPDATE bym.message SET created_at = to_timestamp(?) WHERE targetid = ?`, [clock, A]);
    // Its memory is gone.
    forgetSignals();
    radio = start();
    await radio.pass();
    expect(discord.inbox.length).toBe(1);
    radio = start();
    await at(clock + JOIN_SECONDS - 60);
    await at(clock + 120);
    expect(discord.inbox.length).toBe(1);
  });

  test("2: an attack whose landing takes a while is told once it is committed", async () => {
    await ready();
    let commit = () => {};
    const slow = em().transactional(async (tx) => {
      await notice(tx, A);
      await new Promise<void>((done) => (commit = done));
    });
    while (signalsWaiting() === 0) await Bun.sleep(5);
    await radio.pass();
    expect(discord.inbox).toEqual([]);
    commit();
    await slow;
    await at(clock + 5);
    expect(discord.inbox.length).toBe(1);
  });

  test("2: nothing of the Radio Tower can be read for a while: the news waits, and arrives", async () => {
    await ready();
    await sql(`ALTER TABLE bym.radio_alert RENAME TO radio_alert_gone`);
    try {
      await attack();
      await radio.news();
    } finally {
      await sql(`ALTER TABLE bym.radio_alert_gone RENAME TO radio_alert`);
    }
    await at(clock + 5);
    expect(discord.inbox.length).toBe(1);
  });

  test("4: held for quiet hours, it takes no place until it is sent, and mail joins it", async () => {
    await ready({ quiet: { on: true, from: 12 * 60 + 5, to: 20 * 60 }, tz: "UTC" });
    await held();
    await at(clock + 601);
    expect([await queued(), await waiting(), (await tower()).day_count]).toEqual([0, 1, 0]);
    signalMail(A, { from: "Zed" }, clock);
    await at(START + 8 * 3600);
    expect(discord.inbox.length).toBe(1);
    expect(discord.inbox[0]!.content).toContain("New message from Zed.");
    expect((await tower()).day_count).toBe(1);
  });

  test("8: a job started while a look runs is not missed", async () => {
    await ready();
    await sql(`UPDATE bym.radio_tower SET look_at = ? WHERE userid = ?`, [clock, A]);
    const [job] = await claimLooks(em(), clock, 1);
    await lookSoon(em(), A, clock);
    await finishLook(em(), job!, { found: [], next: null, scan: clock + 60, to: clock }, clock);
    expect(Number((await tower()).look_at)).toBe(clock + 300);
  });

  /* ── What the second review found (its numbers) ── */

  /** Whether another connection holds the player's row now. */
  const isLocked = async (userid = A): Promise<boolean> => {
    try {
      await sql(`SELECT 1 FROM bym.radio_tower WHERE userid = ? FOR UPDATE NOWAIT`, [userid]);
      return false;
    } catch {
      return true;
    }
  };

  test("D1: the request starts while the player's row is held, and the answer is waited for without it", async () => {
    await ready();
    await attack();
    const held: boolean[] = [];
    radio = radioWith({
      // Its end comes a moment later, so the look at the lock is in time.
      em: watched({ atEnd: () => Bun.sleep(30) }),
      fetch: async () => {
        held.push(await isLocked());
        while (await isLocked()) await Bun.sleep(5);
        held.push(false);
        return Response.json({ id: "1" });
      },
    });
    await radio.pass();
    expect(held).toEqual([true, false]);
    expect((await tower()).day_count).toBe(1);
  });

  /** Holds the player's row as the second of two messages waits its turn; runs `then` before letting go. */
  const heldAtTheGate = (then: (userid: number) => unknown) =>
    whileWaiting(async () => {
      const other = discord.inbox[0]!.to === ACCOUNT[A] ? B : A;
      let holding = () => {};
      const held = new Promise<void>((done) => (holding = done));
      void em().transactional(async (tx) => {
        await tx.execute(`SELECT 1 FROM bym.radio_tower WHERE userid = ? FOR UPDATE`, [other]);
        holding();
        await Bun.sleep(150);
        await then(other);
      });
      await held;
    });

  test("D2: they come back while the last word waits for their row: nothing is sent", async () => {
    await bothAttacked();
    radio = heldAtTheGate((userid) => noteRadioSeen(userid, clock));
    await radio.pass();
    expect(discord.inbox.length).toBe(1);
  });

  test("D2: quiet hours begin while the last word waits: it comes when they end", async () => {
    const quiet = { quiet: { on: true, from: 13 * 60, to: 20 * 60 }, tz: "UTC" };
    await bothAttacked();
    for (const userid of [A, B]) {
      await change(quiet, userid);
      await sql(`UPDATE bym.radio_tower SET seen_at = 0 WHERE userid = ?`, [userid]);
    }
    clock = START + 3600 - 1;
    radio = heldAtTheGate(() => (clock += 2));
    await radio.pass();
    expect(discord.inbox.length).toBe(1);
    await at(START + 8 * 3600);
    expect(discord.inbox.length).toBe(2);
  });

  test("D2: the two minutes of an unclear try pass while the last word waits: it is not sent again", async () => {
    await bothAttacked();
    discord.next.push({ status: 500, taken: true, only: "send" }, { status: 500, taken: true, only: "send" });
    await radio.pass();
    expect(discord.inbox.length).toBe(2);
    discord.forgetNonces();
    discord.inbox.length = 0;
    clock += 119;
    radio = heldAtTheGate(() => (clock += 5));
    await radio.pass();
    expect(discord.inbox.length).toBe(1);
    for (let i = 0; i < 5; i += 1) await at(clock + 60);
    expect([discord.inbox.length, await queued()]).toEqual([1, 0]);
  });

  test("D6: what they saw during quiet hours is not told after them, though the server restarted", async () => {
    await ready({ quiet: { on: true, from: 11 * 60, to: 20 * 60 }, tz: "UTC" });
    await attack();
    await radio.pass();
    // They look in for two minutes and leave.
    for (let i = 0; i < 4; i += 1) {
      noteRadioSeen(A, clock + 600 + i * 30);
      await at(clock + (i === 0 ? 600 : 30));
    }
    await at(clock + 100);
    forgetRadioSeen();
    radio = start();
    await at(START + 8 * 3600);
    expect(discord.inbox).toEqual([]);
    expect(await waiting()).toBe(0);
  });

  test("D6: a server that is stopped stores the last sign of every game", async () => {
    await ready();
    noteRadioSeen(A, clock + 10);
    await radio.storeLastSeen();
    noteRadioSeen(A, clock + 40);
    await radio.storeLastSeen(true);
    expect(Number((await tower()).seen_at)).toBe(clock + 40);
  });

  test("D7: news from before it was switched off is not told a day later, and nothing of it is kept meanwhile", async () => {
    await ready();
    signalMail(A, { from: "Early" }, clock);
    await radio.news();
    signalMail(A, { from: "Zed" }, clock);
    await switchLink(em(), false, A);
    await radio.pass();
    expect(Number((await sql(`SELECT count(*) AS n FROM bym.radio_alert`))[0]!.n)).toBe(0);
    await at(clock + 24 * 3600);
    await switchLink(em(), true, A);
    await radio.pass();
    await at(clock + JOIN_SECONDS + 5);
    expect(discord.inbox).toEqual([]);
  });

  test("D7: a piece of news that lay in memory too long is dropped", async () => {
    await ready();
    signalMail(A, { from: "Zed" }, clock);
    clock += 24 * 3600;
    await radio.pass();
    await at(clock + JOIN_SECONDS + 5);
    expect(discord.inbox).toEqual([]);
  });

  test("D8: what came while a message could not be sent goes along with it", async () => {
    await ready();
    signalMail(A, { from: "Zed" }, clock);
    discord.down = 503;
    await at(clock + JOIN_SECONDS);
    clock += 5;
    await attack();
    signalMail(A, { from: "Yan" }, clock);
    await radio.news();
    discord.down = null;
    for (let i = 0; i < 40; i += 1) await at(clock + 60);
    expect(discord.inbox.length).toBe(1);
    for (const words of ["attacked your yard", "Zed", "Yan"]) expect(discord.inbox[0]!.content).toContain(words);
  });

  test("D9: a message that may have arrived counts, though the player then shut the bot out", async () => {
    await ready();
    discord.next.push({ status: 500, taken: true, only: "send" });
    await attack();
    const sentAt = clock;
    await radio.pass();
    discord.blocked.add(ACCOUNT[A]!);
    await at(clock + 20);
    expect(await tower()).toMatchObject({ paused: "blocked", day_count: 1 });
    expect(Number((await tower()).attack_sent_at)).toBe(sentAt);
  });

  test("D9: a message that surely never left counts for nothing when they switch off or disconnect", async () => {
    for (const stop of [() => change({ on: false }), async () => disconnectLink({ em, redis: null as never }, await userOf(A))]) {
      await sql(`DELETE FROM bym.radio_tower`);
      await sql(`UPDATE bym."user" SET discord_id = ?, discord_verified = true WHERE userid = ?`, [ACCOUNT[A], A]);
      await ready();
      await held();
      await stop();
      expect(await tower()).toMatchObject({ day_count: 0, attack_sent_at: null });
      clock += 3600;
    }
  });

  test("D12: a started server reads every notice of the last half hour, however many", async () => {
    await ready();
    const insert = (from: number, to: number, target: number) =>
      sql(
        `INSERT INTO bym.message (id, threadid, updatetime, userid, targetid, messagetype, user_unread, target_unread, message, subject, created_at)
         SELECT 'zz_many_' || n, 0, ?, 0, ?, 'yardattacked', 0, 1, 'x', 'Somebody attacked your yard', to_timestamp(? + n * 0.01) FROM generate_series(?::int, ?::int) n`,
        // An old in-game time: only when it was written counts.
        [clock - 4000, target, clock - 1500, from, to]
      );
    try {
      await insert(1, 1, A);
      await insert(2, 5600, B);
      await sql(`UPDATE bym.radio_tower SET seen_at = 0, told_to = 0 WHERE userid = ?`, [A]);
      await sql(`UPDATE bym.game_setting SET value = ?::jsonb WHERE key = 'radio_tower_since'`, [JSON.stringify({ at: clock - 7200 })]);
      radio = start();
      await radio.pass();
      expect(Number((await sql(`SELECT count(*) AS n FROM bym.radio_noted WHERE id LIKE 'zz\\_many\\_%'`))[0]!.n)).toBe(5600);
    } finally {
      await sql(`DELETE FROM bym.message WHERE id LIKE 'zz\\_many\\_%'`);
    }
  }, 30_000);

  test("D13: with many outposts nothing brings the next look nearer than ten minutes", async () => {
    await ready({ kinds: { protection: true } });
    await sql(`UPDATE bym.save SET outposts = (SELECT jsonb_agg(jsonb_build_array(n, n, n::text)) FROM generate_series(1, 1600) n) WHERE userid = ? AND type = 'main'`, [A]);
    clock += 700;
    await lookSoon(em(), A, clock - 300);
    await at(clock);
    const looked = clock;
    clock += 90;
    await lookSoon(em(), A, clock);
    expect(Number((await tower()).look_at)).toBe(looked + 600);
    // Protection is looked up by itself.
    await sql(`UPDATE bym.save SET protected = ? WHERE userid = ? AND type = 'main'`, [clock + 3600, A]);
    await attack();
    await radio.news();
    expect(Number((await tower()).look_at)).toBe(looked + 600);
  });

  test("D17: a failure is tried again after 15 seconds", async () => {
    await ready();
    discord.next.push({ status: 503, only: "send" });
    await attack();
    await radio.pass();
    expect(discord.inbox.length).toBe(0);
    await at(clock + 16);
    expect(discord.inbox.length).toBe(1);
  });

  test("D10: players whose chat must be opened wait in one line and hold up nobody else", async () => {
    await bothAttacked();
    await sql(`UPDATE bym.radio_tower SET channel_id = NULL WHERE userid IN (?, ?)`, [A, B]);
    clock += 10;
    await radio.pass();
    // One chat opened; the other player is asked about once and then left alone.
    expect(discord.calls.filter((call) => call.endsWith("/@me/channels")).length).toBeLessThanOrEqual(1 + 2);
    const [line] = await sql(`SELECT rank FROM bym.radio_tower WHERE userid IN (?, ?) AND due_at IS NOT NULL`, [A, B]);
    expect(line?.rank).toBe(1);
    expect(await takeTurns(em(), clock + 100, 24, 0)).toEqual([]);
    await at(clock + 5);
    expect(discord.inbox.length).toBe(2);
  });

  test("D10: attacks are taken before the rest, however long that has waited", async () => {
    await bothAttacked();
    await radio.news();
    await sql(`UPDATE bym.radio_tower SET rank = 2, due_at = ? WHERE userid = ?`, [clock - 5000, B]);
    const turns = await takeTurns(em(), clock, 1, 0);
    expect(turns.map((turn) => turn.userid)).toEqual([A]);
  });

  test("whoever wants no news of their yards is not looked at, however lately they were", async () => {
    await ready();
    await at(clock + 400);
    expect(Number((await tower()).scan_at)).toBeGreaterThan(0);
    await change({ kinds: { buildings: false } });
    expect((await tower()).look_at).toBeNull();
  });

  /* ── What the third review found (its numbers) ── */

  /** A database whose statements inside transactions, and the ends of those, a test can stand between. */
  const watched = ({ after, atEnd, ended }: { after?: (query: string) => unknown; atEnd?: () => unknown; ended?: (queries: readonly string[]) => unknown }) => {
    const wrap = (target: any, queries: string[] | null): any =>
      new Proxy(target, {
        get: (from, key) => {
          if (key === "transactional")
            return async (run: (tx: unknown) => unknown) => {
              const said: string[] = [];
              const done = await from.transactional(async (tx: unknown) => {
                const result = await run(wrap(tx, said));
                await atEnd?.();
                return result;
              });
              await ended?.(said);
              return done;
            };
          if (key === "execute")
            return async (query: string, params: unknown[]) => {
              const rows = await from.execute(query, params);
              queries?.push(query);
              if (queries) await after?.(query);
              return rows;
            };
          const value = from[key];
          return typeof value === "function" ? value.bind(from) : value;
        },
      });
    return () => wrap(em(), null);
  };
  const radioWith = (deps: Partial<RadioDeps>) =>
    makeRadio({ em, setup, lastSeen: async (ids) => ids.map(() => null), nowMs: () => clock * 1000, sleep: async () => {}, ...deps });

  test("H1: nothing outside the database is waited for while the player's row is held", async () => {
    await ready();
    await attack();
    const held: boolean[] = [];
    radio = radioWith({
      lastSeen: async (ids) => {
        held.push(await isLocked());
        return ids.map(() => null);
      },
    });
    await radio.pass();
    expect(discord.inbox.length).toBe(1);
    expect(held.length).toBeGreaterThan(1);
    expect(held).not.toContain(true);
  });

  test("H1: while nobody can say whether they are in the game, it waits, and comes later", async () => {
    await ready();
    await attack();
    for (const lastSeen of [() => new Promise<never>(() => {}), () => Promise.reject(new Error("no Redis"))]) {
      radio = radioWith({ lastSeen });
      await Promise.race([radio.pass(), Bun.sleep(4_000)]);
      expect(discord.inbox).toEqual([]);
      expect(await waiting()).toBe(1);
      clock += 61;
    }
    radio = start();
    await at(clock + 60);
    expect(discord.inbox.length).toBe(1);
  }, 15_000);

  test("H2: the dashboard's switch is off either before the last word, or after the request has left", async () => {
    await ready();
    await attack();
    const order: string[] = [];
    let reads = 0;
    let off: Promise<unknown> = Promise.resolve();
    radio = radioWith({
      em: watched({
        after: async (query) => {
          // The first is the decision, the second the last gate.
          if (!/game_setting/.test(query) || ++reads !== 2) return;
          off = switchLink(em(), false, A).then(() => order.push("off"));
          await Bun.sleep(100);
        },
      }),
      fetch: async () => {
        order.push("left");
        return Response.json({ id: "1" });
      },
    });
    await radio.pass();
    await off;
    expect(order).toEqual(["left", "off"]);
  });

  test("H3: a server that stops stores the last signs at once, though Discord does not answer, and once more at the end", async () => {
    await ready();
    await attack();
    let asked = 0;
    let answer = () => {};
    const tower_ = startRadio({
      em,
      setup,
      lastSeen: async (ids) => ids.map(() => null),
      nowMs: () => clock * 1000,
      fetch: () => {
        asked += 1;
        return new Promise((done) => (answer = () => done(Response.json({ id: "1" }))));
      },
    });
    for (let i = 0; i < 200 && asked === 0; i += 1) await Bun.sleep(10);
    expect(asked).toBe(1);
    try {
      noteRadioSeen(B, clock);
      noteRadioSeen(A, clock + 10);
      expect(await Promise.race([tower_.stop().then(() => "stopped"), Bun.sleep(1_500)])).toBe("stopped");
      expect(Number((await tower()).seen_at)).toBe(clock + 10);
      // A request that was still open.
      noteRadioSeen(A, clock + 12);
    } finally {
      answer();
    }
    await tower_.close();
    expect(Number((await tower()).seen_at)).toBe(clock + 12);
    expect((await tower()).day_count).toBe(1);
  });

  test("H3: a last sign is stored though the row was being changed just then", async () => {
    await ready();
    let changed = () => {};
    const holding = new Promise<void>((done) => (changed = done));
    const other = em().transactional(async (tx) => {
      await tx.execute(`UPDATE bym.radio_tower SET look_at = 5 WHERE userid = ?`, [A]);
      changed();
      await Bun.sleep(200);
    });
    await holding;
    await em().transactional(async (tx) => {
      // How the database joins once there are many towers.
      for (const plan of ["hashjoin", "mergejoin", "seqscan"]) await tx.execute(`SET LOCAL enable_${plan} = off`);
      await storeSeen(tx, new Map([[B, clock], [A, clock + 10]]));
    });
    await other;
    expect(Number((await tower()).seen_at)).toBe(clock + 10);
  });

  test("H3: once stopped, nobody else's message leaves", async () => {
    await bothAttacked();
    let asked = 0;
    const one: RadioDeps = {
      em,
      setup,
      lastSeen: async (ids) => ids.map(() => null),
      nowMs: () => clock * 1000,
      // The second waits for its turn.
      sleep: async () => {
        await Bun.sleep(20);
        clock += 1;
      },
      fetch: async () => {
        asked += 1;
        void running.stop();
        return Response.json({ id: "1" });
      },
    };
    const running = startRadio(one);
    for (let i = 0; i < 200 && asked === 0; i += 1) await Bun.sleep(10);
    await running.close();
    expect(asked).toBe(1);
  });

  test("H3: the last signs are stored between the rounds of a long run, too", async () => {
    await ready();
    await attack();
    const saw = clock + 100;
    radio = radioWith({
      fetch: async () => {
        clock = saw + 5;
        noteRadioSeen(A, saw);
        return Response.json({ id: "1" });
      },
    });
    await radio.pass();
    expect(Number((await tower()).seen_at)).toBe(saw);
  });

  test("news noted between the decision and the last word is told once", async () => {
    await ready();
    await attack();
    let noted = false;
    radio = radioWith({
      em: watched({
        ended: async (queries) => {
          if (noted || !queries.some((query) => query.includes("nextval"))) return;
          noted = true;
          await noteNews(em(), A, [{ notice: null, userid: A, kind: "mail", at: clock, detail: { from: "Late" } }], clock);
        },
      }),
    });
    await radio.pass();
    expect(noted).toBe(true);
    radio = start();
    for (let i = 0; i < 4; i += 1) await at(clock + JOIN_SECONDS + 1);
    expect(discord.inbox.filter((one) => one.content.includes("Late")).length).toBe(1);
  });

  test("a look that ends after they disconnected writes nothing", async () => {
    await ready();
    await sql(`UPDATE bym.radio_tower SET look_at = ? WHERE userid = ?`, [clock, A]);
    const [job] = await claimLooks(em(), clock, 1);
    await disconnectLink({ em, redis: null as never }, await userOf(A));
    const found = [{ key: "main:2:upgrade:2", kind: "buildings" as const, at: clock, detail: { what: "upgrade", name: "Zed", level: 2 } as never }];
    expect(await finishLook(em(), job!, { found, next: clock + 500, scan: clock + 60, to: clock }, clock)).toBe(false);
    await seenByOnline(em(), [A], clock);
    expect((await tower()).look_at).toBeNull();
    expect(await waiting()).toBe(0);
  });

  test("what happened while it was off is not told when it is on again", async () => {
    await ready();
    await switchLink(em(), false, A);
    await radio.pass();
    clock += 60;
    await attack();
    await sql(`UPDATE bym.message SET created_at = to_timestamp(?) WHERE targetid = ?`, [clock, A]);
    // An upgrade that ends while it is off.
    await yard({ ...TOWER, "1": { id: 1, t: 20, X: 0, Y: 100, l: 1, cU: 100 } });
    clock += 300;
    await switchLink(em(), true, A);
    radio = start();
    await sql(`UPDATE bym.radio_tower SET look_at = ? WHERE userid = ?`, [clock, A]);
    for (let i = 0; i < 5; i += 1) await at(clock + JOIN_SECONDS);
    expect(discord.inbox).toEqual([]);
    // On without a break, a restart still finds what was missed.
    await attack();
    await sql(`UPDATE bym.message SET created_at = to_timestamp(?) WHERE targetid = ?`, [clock, A]);
    forgetSignals();
    clock += 10;
    radio = start();
    await radio.pass();
    expect(discord.inbox.length).toBe(1);
  });

  test("Discord's wait is never cut short by a part of a second", async () => {
    await ready();
    await attack();
    radio = radioWith({ nowMs: () => clock * 1000 + 900, fetch: async () => Response.json({ retry_after: 7 }, { status: 429 }) });
    await radio.pass();
    expect(Number((await tower()).due_at)).toBeGreaterThanOrEqual(clock + 0.9 + 7);
  });
});
