import { type EntityManager, MikroORM } from "@mikro-orm/postgresql";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, mock, test } from "bun:test";

import { JOIN_SECONDS, radioSetup } from "../../config/RadioTowerConfig.js";
import { Save } from "../../database/models/save.model.js";
import { User } from "../../database/models/user.model.js";
import ormConfig from "../../mikro-orm.config.js";
import { setClockSwitches } from "../../testing/clockSwitches.js";
import { FakeDiscordLink, FAKE_KEYS } from "../../testing/fakeDiscordLink.js";
import { memoryRedis } from "../../testing/memoryRedis.js";
import { attackHeldUntil } from "../base/attackWindow.js";
import { switchLink } from "../discordLink/store.js";
import { lookAt, readYards } from "./look.js";
import { makeRadio } from "./run.js";
import { changeRadio, type RadioChange } from "./settings.js";
import { forgetSignals, signalsWaiting } from "./signal.js";
import { forgetRadioSeen, setRadioOn } from "./state.js";
import { claimLooks, finishLook } from "./store.js";

/**
 * The Radio Tower and the yard's timers: a finished job is told once, whether
 * its look or the notice of whoever settled the yard comes first, and never
 * while an attack may still pause it. With a real Postgres, and the clock's
 * switches (`docs/design/yard-clock.md` §10) off and on.
 *
 * Opt-in: DASHBOARD_TEST_DB names a throwaway database with every migration
 * applied (never `bym`).
 */
const dbName = process.env.DASHBOARD_TEST_DB;
let shared: EntityManager;
const redis = { ...memoryRedis(), sadd: async () => 1, srem: async () => 0, smembers: async () => [] as string[] };
mock.module("../../server.js", () => ({
  postgres: {
    get em() {
      return shared;
    },
  },
  redis,
}));
const { catchUpLockedRow } = await import("../../controllers/yard/yardAction.js");
const { claimsOnClock, settleAndClaim } = await import("../base/settleAndClaim.js");
const { notifyAndCount, tellFinished } = await import("../notifications/notifications.js");
const { yardAfterAttack } = await import("../yard/landOnClock.js");

const A = 998_711;
const ACCOUNT = "900000000000000011";
const MAIN = `${A}00`;
const OUTPOST = "10000051050";
const TOWER = { "9": { id: 9, t: 113, X: 0, Y: 0, l: 1 } };
const silo = (id: number, cU: number, l = 1) => ({ [id]: { id, t: 6, X: 0, Y: id * 100, l, cU } });

describe.skipIf(!dbName)("Radio Tower and the yard's timers", () => {
  let orm: MikroORM;
  let discord: FakeDiscordLink;
  let clock: number;
  let start: number;
  let radio: ReturnType<typeof makeRadio>;
  let restore = () => {};

  const em = () => orm.em.fork() as EntityManager;
  const sql = <R = Record<string, any>>(query: string, params: unknown[] = []) => em().execute<R[]>(query, params);
  const setup = () => radioSetup({ ...FAKE_KEYS, WEB_URL: "https://play.example.test/", DISCORD_LINK_API_URL: discord.apiUrl, RADIO_TOWER: "on" });
  const server = () => makeRadio({ em, setup, lastSeen: async (ids) => ids.map(() => null), nowMs: () => clock * 1000, sleep: async () => {} });
  const at = async (seconds: number) => {
    clock = seconds;
    await radio.pass();
  };
  const ready = async (what: RadioChange = {}) => {
    expect(await changeRadio(em(), A, { buildingdata: TOWER as never, savetime: clock }, { on: true, ...what }, clock, setup())).toBeNull();
    await radio.pass();
    await sql(`UPDATE bym.radio_tower SET seen_at = 0, told_to = ?, look_at = NULL, scan_at = 0 WHERE userid = ?`, [start - 5000, A]);
    await sql(`UPDATE bym.game_setting SET value = ?::jsonb WHERE key = 'radio_tower_since'`, [JSON.stringify({ at: start - 5000 })]);
    // A server that has been on since then.
    radio = server();
    discord.inbox.length = 0;
  };
  const lookNow = () => sql(`UPDATE bym.radio_tower SET look_at = ?, scan_at = 0 WHERE userid = ?`, [clock, A]);
  const tower = async () => (await sql(`SELECT * FROM bym.radio_tower WHERE userid = ?`, [A]))[0]!;
  const alerts = async (): Promise<any[]> => (await sql(`SELECT detail FROM bym.radio_alert WHERE userid = ? ORDER BY at, id`, [A])).map((row) => row.detail);
  const levels = async () => (await alerts()).map((detail) => detail.level);
  const put = (baseid: string, savetime: number, buildings: object, more: object = {}) =>
    sql(`UPDATE bym.save SET buildingdata = ?::jsonb, buildinghealthdata = '{}', savetime = ?, academy = ?::jsonb WHERE baseid = ?`, [
      JSON.stringify(baseid === MAIN ? { ...TOWER, ...buildings } : buildings),
      savetime,
      JSON.stringify((more as { academy?: object }).academy ?? {}),
      baseid,
    ]);
  const outpost = () =>
    sql(
      `INSERT INTO bym.save (userid, saveuserid, baseid, type, points, basevalue, createtime, name, credits, attacks, takeover_date, created_at, lastupdate_at, savetime, buildingdata)
       VALUES (?, ?, ?, 'outpost', '0', '0', 0, 'op', 0, '[]', now(), now(), now(), ?, '{}')`,
      [A, A, OUTPOST, start]
    );
  /** Somebody but the owner brings the main yard up to now, pays and tells, as a raid's landing does. */
  const settle = (after: (tx: EntityManager) => unknown = () => {}) =>
    em().transactional(async (tx) => {
      const yard = await tx.findOneOrFail(Save, { baseid: MAIN }, { lockMode: 4 });
      const completed = await catchUpLockedRow(tx, yard, Math.floor(Date.now() / 1000));
      await tx.flush();
      await tellFinished(tx, A, null, completed);
      await after(tx);
    });
  const attack = async (baseid: string) => {
    shared = em();
    const yard = await shared.findOneOrFail(Save, { baseid });
    const claims = await claimsOnClock(yard);
    return settleAndClaim(claims!, { saveuserid: yard.saveuserid, attackid: yard.attackid }, yard.attackid + 7, { name: "zz", friend: 0, count: 1, seen: false });
  };
  const land = async (baseid: string, health: Record<string, number>, now: number) => {
    const [row] = await sql(`SELECT * FROM bym.save WHERE baseid = ?`, [baseid]);
    const landed = yardAfterAttack(row as never, { asof: row!.attacks.at(-1).asof, fought: 200, health, now });
    await sql(`UPDATE bym.save SET savetime = ?, buildingdata = ?::jsonb, buildinghealthdata = ?::jsonb, attackid = 0 WHERE baseid = ?`, [
      landed.savetime,
      JSON.stringify(landed.buildingdata),
      JSON.stringify(landed.buildinghealthdata),
      baseid,
    ]);
  };

  const clean = async () => {
    for (const table of ["radio_alert", "radio_tower", "radio_noted"]) await sql(`DELETE FROM bym.${table}`);
    await sql(`DELETE FROM bym.notification WHERE userid = ?`, [A]);
    await sql(`UPDATE bym."user" SET save_basesaveid = NULL WHERE userid = ?`, [A]);
    await sql(`DELETE FROM bym.save WHERE saveuserid = ?`, [A]);
    await sql(`DELETE FROM bym."user" WHERE userid = ?`, [A]);
    await sql(`DELETE FROM bym.game_setting WHERE key IN ('discord_link', 'radio_tower_since')`);
  };
  beforeAll(async () => {
    if (dbName === "bym") throw new Error("Never the game's own database");
    orm = await MikroORM.init({ ...ormConfig, dbName: dbName!, debug: false, pool: { min: 0, max: 8 } });
  });
  beforeEach(async () => {
    await clean();
    forgetRadioSeen();
    forgetSignals();
    start = clock = Math.floor(Date.now() / 1000);
    discord = new FakeDiscordLink();
    discord.members.add(ACCOUNT);
    const fork = em();
    fork.persist(fork.create(User, { userid: A, username: "zz_radio_timers", email: "zz_radio_timers@example.test", password: "x" } as never));
    await fork.flush();
    const [save] = await sql(
      `INSERT INTO bym.save (userid, saveuserid, baseid, type, points, basevalue, createtime, name, credits, attacks, takeover_date, created_at, lastupdate_at, savetime, buildingdata)
       VALUES (?, ?, ?, 'main', '0', '0', 0, 'yard', 0, '[]', now(), now(), now(), ?, ?::jsonb) RETURNING basesaveid`,
      [A, A, MAIN, start, JSON.stringify(TOWER)]
    );
    await sql(`UPDATE bym."user" SET save_basesaveid = ?, discord_id = ?, discord_tag = 'tag', discord_verified = true WHERE userid = ?`, [save!.basesaveid, ACCOUNT, A]);
    await switchLink(em(), true, A);
    setRadioOn(true);
    radio = server();
  });
  afterEach(() => {
    restore();
    restore = () => {};
    setRadioOn(false);
    return discord.stop();
  });
  afterAll(async () => {
    if (!orm) return;
    await clean();
    await orm.close();
  });

  for (const on of [[], ["attacks"], ["attacks", "store"]] as Parameters<typeof setClockSwitches>[]) {
    describe(`the clock's switches on: ${on.join(", ") || "none"}`, () => {
      beforeEach(() => {
        restore = setClockSwitches(...on);
      });

      test("a job that ended is told though the yard was written before the look, and in one message", async () => {
        await ready();
        await put(MAIN, start - 1000, silo(2, 900));
        await settle();
        expect(signalsWaiting()).toBe(1);
        await lookNow();
        await at(start + 1);
        await lookNow();
        await at(start + 70);
        expect(await alerts()).toEqual([{ job: "upgrade", name: "Storage Silo", level: 2, place: "main" }]);
        await at(start + JOIN_SECONDS);
        expect(discord.inbox.map((one) => one.content.split("\n")[0])).toEqual(["Storage Silo is now level 2."]);
      });

      test("the look first, then the notice: told once; so is one whose yard was read just before it was written", async () => {
        await ready();
        await put(MAIN, start - 1000, { ...silo(2, 900), ...silo(3, 950, 4) });
        await lookNow();
        await radio.pass();
        expect(await levels()).toEqual([2, 5]);
        await settle();
        await radio.pass();
        expect(await levels()).toEqual([2, 5]);

        await put(MAIN, start - 1000, silo(4, 995, 7));
        await sql(`UPDATE bym.radio_tower SET told_to = ? WHERE userid = ?`, [start - 100, A]);
        await lookNow();
        const [job] = await claimLooks(em(), clock, 5);
        const found = lookAt(await readYards(em(), A, job!.kinds), job!.kinds, start - 100, clock);
        await settle();
        await radio.news();
        expect(await levels()).toEqual([2, 5, 8]);
        expect(await finishLook(em(), job!, found, clock)).toBe(true);
        expect(await levels()).toEqual([2, 5, 8]);
      });

      test("rolled back it is never told; committed late it is", async () => {
        await ready();
        await put(MAIN, start - 1000, silo(2, 900));
        await expect(settle(() => Promise.reject(new Error("no")))).rejects.toThrow("no");
        await radio.pass();
        expect([await alerts(), signalsWaiting()]).toEqual([[], 1]);
        await settle(async () => {
          await radio.news();
          expect(await alerts()).toEqual([]);
        });
        await radio.news();
        expect(await levels()).toEqual([2]);
        await at(start + 301);
        await at(start + 302);
        expect(signalsWaiting()).toBe(0);
      });

      test("nothing of the Radio Tower can be written or read: the yard is settled all the same, at once", async () => {
        await ready();
        await put(MAIN, start - 1000, silo(2, 900));
        await em().transactional(async (tx) => {
          await tx.execute(`LOCK TABLE bym.radio_tower, bym.radio_alert, bym.radio_noted IN ACCESS EXCLUSIVE MODE`);
          expect(await Promise.race([settle().then(() => "settled"), Bun.sleep(3000).then(() => "waits")])).toBe("settled");
        });
        await radio.pass();
        expect(await levels()).toEqual([2]);
      });

      test("what they saw in the game is not told, also when a later notice joins its line in the bell", async () => {
        await ready();
        await notifyAndCount(em(), A, null, "jobs", [{ kind: "upgrade", id: 5, t: 6, at: start - 1, detail: { from: 6, level: 7, points: 1 } } as never]);
        await em().transactional((tx) => tellFinished(tx, A, null, [{ kind: "upgrade", id: 6, t: 6, at: start + 5, detail: { from: 2, level: 3, points: 1 } } as never]));
        expect((await sql(`SELECT jsonb_array_length(jobs) AS n FROM bym.notification WHERE userid = ?`, [A])).map((row) => Number(row.n))).toEqual([2]);
        await at(start + JOIN_SECONDS + 10);
        expect(discord.inbox.map((one) => one.content.split("\n")[0])).toEqual(["Storage Silo is now level 3."]);
      });

      test("a started server finds what the last one had only in memory, once, and nothing from before it was switched on", async () => {
        await ready();
        await put(MAIN, start - 1000, { ...silo(2, 900), ...silo(3, 100, 4) });
        await sql(`UPDATE bym.game_setting SET value = ?::jsonb WHERE key = 'radio_tower_since'`, [JSON.stringify({ at: start - 500 })]);
        await settle();
        forgetSignals();
        clock += 2;
        for (let i = 0; i < 2; i++) {
          radio = server();
          await radio.pass();
          await radio.pass();
          expect(await levels()).toEqual([2]);
        }
      });

      test("switched off meanwhile, it is not told afterwards", async () => {
        await ready();
        await put(MAIN, start - 1000, silo(2, 900));
        setRadioOn(false);
        await settle();
        expect(signalsWaiting()).toBe(0);
        await sql(`UPDATE bym.game_setting SET value = ?::jsonb WHERE key = 'radio_tower_since'`, [JSON.stringify({ at: start })]);
        setRadioOn(true);
        radio = server();
        await at(start + 1);
        await at(start + 2);
        expect(await alerts()).toEqual([]);
      });

      test("monsters' news come the same way, for those who want them", async () => {
        await ready({ kinds: { monsters: true, buildings: false } });
        await put(MAIN, start - 1000, { ...silo(2, 900), "4": { id: 4, t: 26, X: 0, Y: 900, l: 3 } }, { academy: { C1: { level: 1, time: start - 50 } } });
        await lookNow();
        await radio.pass();
        expect(await alerts()).toMatchObject([{ news: "train", level: 2 }]);
        await settle();
        await radio.pass();
        expect((await alerts()).length).toBe(1);
        await sql(`DELETE FROM bym.radio_noted`);
        await sql(`DELETE FROM bym.radio_alert`);
        await em().transactional((tx) => tellFinished(tx, A, null, [{ kind: "train", id: "C1", t: null, at: start - 50, detail: { level: 2, academy: 4 } } as never]));
        await radio.pass();
        expect(await alerts()).toMatchObject([{ news: "train", level: 2 }]);
      });
    });
  }

  for (const on of [["attacks"], ["attacks", "store"]] as Parameters<typeof setClockSwitches>[]) {
    describe(`an attack, with ${on.join(" and ")} on`, () => {
      beforeEach(() => {
        restore = setClockSwitches(...on);
      });

      for (const where of ["the main yard", "an outpost"] as const) {
        const baseid = where === "an outpost" ? OUTPOST : MAIN;
        const place = where === "an outpost" ? { x: 51, y: 50 } : "main";

        test(`on ${where}: what ended before it is told; what it may still pause is not, until it is over`, async () => {
          await ready();
          await outpost();
          // Ended before; ends in the battle and is hit; ends in the battle and is not; far off.
          await put(baseid, start - 1000, { ...silo(2, 900), ...silo(3, 1100, 2), ...silo(4, 1110, 3), ...silo(5, 90_000, 4) });
          await attack(baseid);
          const [{ attacks }] = (await sql(`SELECT attacks FROM bym.save WHERE baseid = ?`, [baseid])) as [{ attacks: any[] }];
          const over = attackHeldUntil(attacks.at(-1));
          await at(start + 5);
          expect(await alerts()).toEqual([{ job: "upgrade", name: "Storage Silo", level: 2, place }]);

          await lookNow();
          await at(start + 200);
          expect(await levels()).toEqual([2]);
          expect(Number((await tower()).look_at)).toBe(over);

          await land(baseid, { "3": 10 }, start + 250);
          await at(over);
          expect(await levels()).toEqual([2, 4]);
          await lookNow();
          await at(over + 100);
          expect(await levels()).toEqual([2, 4]);
        });
      }

      test("other yards are told of meanwhile, once", async () => {
        await ready();
        await outpost();
        await put(OUTPOST, start - 1000, silo(3, 1100, 2));
        await put(MAIN, start - 1000, silo(2, 1050));
        await attack(OUTPOST);
        for (const later of [100, 200, 300]) {
          await sql(`UPDATE bym.radio_tower SET look_at = 0, scan_at = 0 WHERE userid = ?`, [A]);
          await at(start + later);
          expect(await levels()).toEqual([2]);
        }
        await land(OUTPOST, {}, start + 320);
        await sql(`UPDATE bym.radio_tower SET look_at = 0, scan_at = 0 WHERE userid = ?`, [A]);
        await at(start + 1200);
        expect((await levels()).sort()).toEqual([2, 3]);
      });
    });
  }

  test("off, an attack holds no yard: a look tells what ended, as before", async () => {
    await ready();
    await put(MAIN, start - 1000, silo(2, 1100));
    await sql(`UPDATE bym.save SET attackid = 5, attacks = ?::jsonb WHERE baseid = ?`, [JSON.stringify([{ name: "zz", starttime: start, count: 1, friend: 0, seen: false }]), MAIN]);
    await lookNow();
    await at(start + 150);
    expect(await levels()).toEqual([2]);
  });
});
