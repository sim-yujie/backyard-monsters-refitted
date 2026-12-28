import { MikroORM } from "@mikro-orm/postgresql";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";

import { JOIN_SECONDS, radioSetup, STALE_SECONDS } from "../../config/RadioTowerConfig.js";
import { User } from "../../database/models/user.model.js";
import ormConfig from "../../mikro-orm.config.js";
import { FakeDiscordLink, FAKE_KEYS } from "../../testing/fakeDiscordLink.js";
import { switchLink } from "../discordLink/store.js";
import { makeRadio } from "./run.js";
import { changeRadio, forgetRadioAccount, radioView, type RadioChange } from "./settings.js";
import { signalAttack, signalFriend, signalMail } from "./signal.js";
import { forgetRadioSeen, noteRadioSeen, setRadioOn } from "./state.js";
import { lookSoon } from "./store.js";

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
  const waiting = async () => Number((await sql(`SELECT count(*) AS n FROM bym.radio_alert WHERE userid IN (?, ?)`, [A, B]))[0]!.n);
  const queued = async () => Number((await sql(`SELECT count(*) AS n FROM bym.radio_message WHERE userid IN (?, ?)`, [A, B]))[0]!.n);
  const change = (what: RadioChange & { test?: boolean }, userid = A, buildings: object = TOWER) =>
    changeRadio(em(), userid, { buildingdata: buildings as never, savetime: clock }, what, clock, setup());
  /** Switched on, its test message arrived, and gone from the game. */
  const ready = async (what: RadioChange = {}, userid = A) => {
    expect(await change({ on: true, ...what }, userid)).toBeNull();
    await radio.pass();
    expect((await tower(userid)).tested).toBe(true);
    discord.inbox.length = 0;
  };
  const attack = (userid = A, what: "yard" | "taken" = "yard") => signalAttack(em(), userid, { what, subject: "Your yard was attacked", message: "Somebody won." }, clock);
  const yard = (buildings: object, userid = A) =>
    sql(`UPDATE bym.save SET buildingdata = ?::jsonb, buildinghealthdata = '{}', savetime = ? WHERE userid = ? AND type = 'main'`, [JSON.stringify(buildings), clock, userid]);

  const clean = async () => {
    for (const table of ["radio_alert", "radio_message", "radio_tower"]) await sql(`DELETE FROM bym.${table}`);
    await sql(`UPDATE bym."user" SET save_basesaveid = NULL WHERE userid IN (?, ?)`, [A, B]);
    await sql(`DELETE FROM bym.save WHERE saveuserid IN (?, ?)`, [A, B]);
    await sql(`DELETE FROM bym."user" WHERE userid IN (?, ?)`, [A, B]);
    await sql(`DELETE FROM bym.game_setting WHERE key = 'discord_link'`);
  };

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("Never the game's own database");
    orm = await MikroORM.init({ ...ormConfig, dbName: dbName!, debug: false, pool: { min: 0, max: 8 } });
  });
  beforeEach(async () => {
    await clean();
    seen.clear();
    forgetRadioSeen();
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
    await signalMail(em(), A, { from: "Zed" }, clock);
    clock += 300;
    await attack();
    await radio.pass();
    expect(discord.inbox.length).toBe(1);
    await at(START + 100 + JOIN_SECONDS);
    expect(discord.inbox.length).toBe(2);
    expect(discord.inbox[1]!.content.match(/Your yard was attacked/g)?.length).toBe(2);
    expect(discord.inbox[1]!.content).toContain("New message from Zed.");
    expect(await tower()).toMatchObject({ day_count: 2 });
  });

  test("a private message says who, never what; friends only when switched on", async () => {
    await ready();
    await signalMail(em(), A, { from: "Zed" }, clock);
    await signalFriend(em(), A, { news: "request", name: "Yan" }, clock);
    await at(clock + JOIN_SECONDS);
    expect(discord.inbox.length).toBe(1);
    expect(discord.inbox[0]!.content.split("\n")[0]).toBe("New message from Zed.");
    await change({ kinds: { friends: true } });
    await signalFriend(em(), A, { news: "request", name: "Yan" }, clock);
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
    await change({ test: true });
    await radio.pass();
    expect(await radioView(em(), A, clock, setup())).toMatchObject({ paused: "blocked", test: "lost" });
    discord.blocked.clear();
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
    await signalMail(em(), A, { from: "Zed" }, clock);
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
    await signalMail(em(), A, { from: "Zed" }, clock);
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
    expect(await waiting()).toBe(1);
    expect(await change({ on: true })).toBe("off");
  });

  test("an attack that is rolled back leaves no alert", async () => {
    await ready();
    await em()
      .transactional(async (tx) => {
        await signalAttack(tx, A, { what: "yard", subject: "s", message: "m" }, clock);
        throw new Error("undone");
      })
      .catch(() => {});
    expect(await waiting()).toBe(0);
  });

  test("two servers at once send one message", async () => {
    await ready();
    await attack();
    const other = start();
    await Promise.all([radio.pass(), other.pass()]);
    await at(clock + 2);
    expect(discord.inbox.length).toBe(1);
  });
});
