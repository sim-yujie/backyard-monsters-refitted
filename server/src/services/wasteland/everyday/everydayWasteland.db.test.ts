import { afterAll, beforeAll, beforeEach, describe, expect, mock, test } from "bun:test";
import { MikroORM } from "@mikro-orm/postgresql";
import type { Context } from "koa";

import type { FrostWindow } from "../../events/eventSchedule/scheduleGame.js";
import { memoryRedis } from "../../../testing/memoryRedis.js";

/**
 * The everyday Frozen Wasteland against a real Postgres, from the yard load
 * that starts it to the snow that takes it: the switch, the steps, what the
 * event leaves behind, the solo map, two tabs, the Krampus claim, and an event
 * that starts half-way.
 *
 * Opt-in as `wastelandStore.db.test.ts`: WASTELAND_TEST_DB names a throwaway
 * database with the migrations applied, never `bym`. Players 996_221-996_222.
 */
const dbName = process.env.WASTELAND_TEST_DB;

const held = new Map<string, string>();
const redis = memoryRedis(held);
const server = { postgres: { em: null as unknown }, redis };
mock.module("../../../server.js", () => server);

let run: FrostWindow | null = null;
const REAL_FROST = "../../raids/frostRaid.ts?real";
const realFrost = (await import(REAL_FROST)) as typeof import("../../raids/frostRaid.js");
mock.module("../../raids/frostRaid.js", () => ({
  ...realFrost,
  frostWindowAt: (now: number) => (run && now >= run.startsAt && now < run.endsAt ? run : null),
}));

const { Migration20270207_CreateEverydayWasteland } = await import("../../../database/migrations/20270207_CreateEverydayWasteland.js");
const { THRONE_BASEID, WASTELAND_SLOTS } = await import("../../../game-data/events/wastelandMap.js");
const { WASTELAND_LOOT_EACH, WASTELAND_LOOT_GOO } = await import("../../../game-data/events/wastelandNumbers.js");
const { default: ormConfig } = await import("../../../mikro-orm.config.js");
const { landWastelandYard, wastelandAttackGate, wastelandViewGate } = await import("../wastelandFight.js");
const { krampusClaimState, markKrampusNoticeSeen } = await import("../krampusNotice.js");
const { lockWasteland, readWasteland, writeWasteland } = await import("../wastelandStore.js");
const { frostChainOnLoad } = await import("../../raids/frostChainOnLoad.js");
const { markFrostStep, readFrostChain, setFrostChainForTest } = await import("../../raids/frostChainStore.js");
const { readOpenRaid, raidKey } = await import("../../raids/raidStore.js");
const { everydayLoadState, everydayOnLoad } = await import("./everydayOnLoad.js");
const { everydayHoldsRaids } = await import("./everydayPlaying.js");
const { markEverydayStep, readEveryday } = await import("./everydayStore.js");
const { SETTING_KEY, everydayOn, saveEverydaySwitch, setEverydaySwitchForTest } = await import("./everydaySwitch.js");
const { krampusClaimAction, wastelandHelp, wastelandState } = await import("../../../controllers/wasteland/wasteland.js");
const { everydayWastelandGone } = await import("../../../controllers/wasteland/everydayWasteland.js");
const { raidFrostChainSeen } = await import("../../../controllers/raid/frostChainSeen.js");
const { getCurrentDateTime } = await import("../../../utils/getCurrentDateTime.js");

const PLAYER = 996_221;
const FRIEND = 996_222;
const HOUR = 3600;
const DAY = 24 * HOUR;
/** The routes read the clock themselves, so the tests stand on it. */
const NOW = getCurrentDateTime();
const NO_LOOT = { r1: 0, r2: 0, r3: 0, r4: 0 };
const EVENT: FrostWindow = {
  startsAt: NOW - 6 * DAY,
  endsAt: NOW + 8 * DAY,
  chance: 50,
  gapHours: 23,
  ringDays: [5, 6, 7, 8, 9],
  lootEach: WASTELAND_LOOT_EACH,
  lootGoo: WASTELAND_LOOT_GOO,
  helperShiny: 5,
  helpsPerDay: 3,
  helperMinDamage: 20,
};

describe.skipIf(!dbName)("the everyday Frozen Wasteland on a real database", () => {
  let orm: MikroORM;
  const em = () => orm.em.fork();
  const sql = <R = Record<string, any>>(query: string, params: unknown[] = []) => em().execute<R[]>(query, params);
  const list = `${PLAYER}, ${FRIEND}`;

  const cleanUp = async () => {
    for (const table of ["everyday_wasteland", "frostmaw_wasteland", "frostmaw_chain", "event_coin_log", "event_coins", "player_title", "friend"]) {
      await sql(`DELETE FROM bym.${table} WHERE userid IN (${list})`);
    }
    await sql(`UPDATE bym."user" SET save_basesaveid = NULL WHERE userid IN (${list})`);
    await sql(`DELETE FROM bym.save WHERE userid IN (${list})`);
    await sql(`DELETE FROM bym."user" WHERE userid IN (${list})`);
  };

  /** A main yard with Town Hall `level`, nothing damaged. */
  const yard = (level = 7, extra: object = {}) =>
    ({
      type: "main",
      userid: PLAYER,
      mapversion: 1,
      tutorialstage: 205,
      points: "0",
      basevalue: "0",
      attackid: 0,
      attacks: [],
      buildingdata: { "0": { id: 0, t: 14, X: 0, Y: 0, l: level }, "1": { id: 1, t: 6, X: 120, Y: 0, l: 5 } },
      buildinghealthdata: {},
      resources: { r1: 1000, r2: 1000, r3: 1000, r4: 1000 },
      storedata: {},
      protected: 0,
      ...extra,
    }) as never;

  const load = (now = NOW, save = yard(), screen: "yard" | "map" = "yard", quiet = false) =>
    everydayOnLoad(em(), PLAYER, save, now, screen, quiet);
  const record = async () => (await readEveryday(em(), PLAYER)).record;
  const credits = async () => Number((await sql(`SELECT credits FROM bym.save WHERE userid = ?`, [PLAYER]))[0]!.credits);
  const glimmers = async () => Number((await sql(`SELECT balance FROM bym.event_coins WHERE userid = ?`, [PLAYER]))[0]?.balance ?? 0);

  /** The portal opened at `at`, the yards of `cleared` done. */
  const openPortal = async (at: number, cleared: readonly string[] = []) => {
    await sql(`DELETE FROM bym.everyday_wasteland WHERE userid = ?`, [PLAYER]);
    await sql(`INSERT INTO bym.everyday_wasteland (userid, step, last_at, opened_at, cleared) VALUES (?, 5, to_timestamp(?), to_timestamp(?), ?::jsonb)`, [
      PLAYER, at, at, JSON.stringify(Object.fromEntries(cleared.map((id) => [id, at]))),
    ]);
  };
  const attack = async (baseid: string, damage: number, now = NOW) => {
    const grant = await wastelandAttackGate(em(), { attackerId: PLAYER, ownerId: PLAYER, baseid, now });
    return em().transactional((tx) =>
      landWastelandYard(tx, { attackerId: PLAYER, ownerId: PLAYER, runStart: grant.runStart, baseid, damage, health: { "1": 5 }, loot: NO_LOOT, now, everyday: grant.everyday === true })
    );
  };
  const throneDown = async () => {
    await openPortal(NOW - 10 * DAY, WASTELAND_SLOTS.slice(0, 42).map((slot) => slot.baseid));
    return attack(THRONE_BASEID, 95);
  };
  const claim = (save: object = {}) =>
    em().transactional((tx) =>
      (krampusClaimAction as unknown as { run: (args: object) => Promise<{ report: unknown }> }).run({ save, user: { userid: PLAYER }, now: NOW, em: tx, body: {} })
    );
  const reasonOf = (promise: Promise<unknown>) => promise.then(() => "ok", (err: { data?: { reason?: string } }) => err.data?.reason ?? String(err));
  const ctxOf = (body: object = {}, query: object = {}) => ({ authUser: { userid: PLAYER }, request: { body }, query }) as unknown as Context;
  const call = async (route: (ctx: Context, next: () => Promise<void>) => unknown, ctx: Context) => {
    await route(ctx, async () => {});
    return ctx.body as Record<string, any>;
  };

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("WASTELAND_TEST_DB must be a throwaway database, not bym");
    orm = await MikroORM.init({ ...ormConfig, dbName, debug: false, pool: { min: 0, max: 6 }, allowGlobalContext: true });
    server.postgres.em = orm.em;
  });

  beforeEach(async () => {
    held.clear();
    run = null;
    setEverydaySwitchForTest(true);
    await cleanUp();
    for (const id of [PLAYER, FRIEND]) {
      await sql(`INSERT INTO bym."user" (userid, username, email, password, blocked_users) VALUES (?, ?, ?, 'x', '[]')`, [id, `ew${id}`, `ew${id}@test.invalid`]);
      const [save] = await sql<{ basesaveid: number }>(
        `INSERT INTO bym.save (userid, saveuserid, baseid, type, points, basevalue, createtime, name, credits, attacks, takeover_date, created_at, lastupdate_at)
         VALUES (?, ?, ?, 'main', 0, '0', 0, 'yard', 100, '[]', now(), now(), now()) RETURNING basesaveid`,
        [id, id, `${id}00`]
      );
      await sql(`UPDATE bym."user" SET save_basesaveid = ? WHERE userid = ?`, [save!.basesaveid, id]);
    }
    await sql(`INSERT INTO bym.friend (userid, friend_userid, created_at) VALUES (?, ?, now()), (?, ?, now())`, [PLAYER, FRIEND, FRIEND, PLAYER]);
  });

  afterAll(async () => {
    setEverydaySwitchForTest(false);
    if (!orm) return;
    await cleanUp();
    await orm.close();
  });

  test("the migration can run again", async () => {
    const migration = new Migration20270207_CreateEverydayWasteland(orm.em.getDriver(), orm.config);
    await migration.up();
    for (const query of migration.getQueries()) await sql(String(query));
  });

  test("the switch is off until the owner turns it on, and is stored", async () => {
    const before = await sql(`SELECT * FROM bym.game_setting WHERE key = ?`, [SETTING_KEY]);
    await sql(`DELETE FROM bym.game_setting WHERE key = ?`, [SETTING_KEY]);
    expect(await everydayOn(em(), Date.now() + 120_000)).toBe(false);
    expect((await saveEverydaySwitch(em(), true, 1)).on).toBe(true);
    expect(await everydayOn(em(), Date.now() + 240_000)).toBe(true);
    expect((await saveEverydaySwitch(em(), false, 1)).on).toBe(false);
    await sql(`DELETE FROM bym.game_setting WHERE key = ?`, [SETTING_KEY]);
    for (const row of before) await sql(`INSERT INTO bym.game_setting (key, value) VALUES (?, ?::jsonb)`, [row.key, JSON.stringify(row.value)]);
  });

  test("switched off: nothing shows, starts or can be called, and the progress is kept", async () => {
    await throneDown();
    setEverydaySwitchForTest(false);
    expect(await load()).toBeUndefined();
    expect(await everydayHoldsRaids(em(), PLAYER, yard(), NOW)).toBe(false);
    expect(await krampusClaimState(em(), PLAYER)).toEqual({ claim: false, notice: false });
    expect(await reasonOf(claim())).toBe("throneNotCleared");
    expect(await reasonOf(attack("301", 95))).toBe("off");
    expect(await reasonOf(wastelandViewGate(em(), { viewerId: PLAYER, ownerId: PLAYER, baseid: "301", now: NOW }))).toBe("off");
    expect(await reasonOf(call(wastelandHelp, ctxOf({ baseid: "301" })))).toBe("off");
    expect(await reasonOf(call(everydayWastelandGone, ctxOf()))).toBe("off");
    expect(await reasonOf(call(raidFrostChainSeen, ctxOf({ step: 1 })))).toBe("noRaid");
    expect((await call(wastelandState, ctxOf())).on).toBe(false);
    setEverydaySwitchForTest(true);
    expect((await record()).throneClearedAt).toBe(NOW);
  });

  test("a finished Town Hall 7 plays the five steps 23 hours apart, at any level", async () => {
    expect(await load(NOW, yard(6))).toBeUndefined();
    expect((await load(NOW, yard(7), "map"))!.played).toBeNull();
    const first = (await load())!;
    expect(everydayLoadState(first)).toMatchObject({ step: 1, played: 1, rift: false, everyday: true });
    expect((await load(NOW + 22 * HOUR))!.notDue).toBe("tooSoon");
    expect(await everydayHoldsRaids(em(), PLAYER, yard(), NOW)).toBe(true);
    expect((await call(raidFrostChainSeen, ctxOf({ step: 1 }))).seen).toBe(true);
    expect(everydayLoadState((await load(NOW + HOUR))!).seen).toBe(true);
    expect((await load(NOW + 23 * HOUR))!.played).toBe(2);
    // Step 3 is a raid: it counts as it lands, not as it is opened.
    const third = (await load(NOW + 46 * HOUR))!;
    expect(third.raidStep).toBe(3);
    expect((await readOpenRaid(PLAYER))!.plan).toMatchObject({ chainStep: 3, chainRun: 0, frost: true });
    expect((await record()).step).toBe(2);
    held.delete(raidKey(PLAYER));
    for (const step of [3, 4, 5]) expect(await markEverydayStep(em(), PLAYER, step, NOW + step * DAY)).toBe(true);
    expect(await record()).toMatchObject({ step: 5, openedAt: NOW + 5 * DAY });
    expect(everydayLoadState((await load(NOW + 6 * DAY))!)).toMatchObject({ step: 5, rift: true });
    expect(await everydayHoldsRaids(em(), PLAYER, yard(), NOW + 6 * DAY)).toBe(false);
    // The event's own chain never moved.
    expect((await readFrostChain(em(), PLAYER)).step).toBe(0);
  });

  test("two tabs at once play a step once, and take the event's steps over once", async () => {
    const both = await Promise.all([load(), load()]);
    expect(both.filter((one) => one!.played === 1)).toHaveLength(1);
    await sql(`DELETE FROM bym.everyday_wasteland WHERE userid = ?`, [PLAYER]);
    await setFrostChainForTest(em(), PLAYER, NOW - 30 * DAY, 5, NOW - 20 * DAY, false);
    await Promise.all([load(NOW), load(NOW + 5)]);
    const at = (await record()).openedAt;
    await load(NOW + DAY);
    expect((await record()).openedAt).toBe(at);
  });

  test("all five steps done in the event: straight in, day 1 is this load, and the map is fresh", async () => {
    await setFrostChainForTest(em(), PLAYER, NOW - 30 * DAY, 4, NOW - 21 * DAY, false);
    await markFrostStep(em(), PLAYER, NOW - 30 * DAY, 5, NOW - 20 * DAY, true);
    await em().transactional(async (tx) => {
      const map = await lockWasteland(tx, PLAYER, NOW - 30 * DAY);
      await writeWasteland(tx, PLAYER, { ...map, cleared: { "301": NOW - 19 * DAY } });
    });
    expect(everydayLoadState((await load())!)).toMatchObject({ rift: true, played: null });
    const state = await call(wastelandState, ctxOf());
    expect(state).toMatchObject({ on: true, riftOpen: true, everyday: true, endsAt: null, startsAt: NOW, friendCalls: [], helperShiny: 0 });
    expect(state.yards.filter((one: { status: string }) => one.status === "cleared")).toHaveLength(0);
    expect(state.yards.filter((one: { status: string }) => one.status === "open")).toHaveLength(18);
    expect(state.rings[1].opensAt).toBe(NOW + DAY);
    // A yard cleared in the event pays again.
    expect((await attack("301", 95)).prize).toEqual({ glimmers: 10, shiny: 0 });
    expect(await glimmers()).toBe(10);
  });

  test("some steps done in the event: carries on from there", async () => {
    await setFrostChainForTest(em(), PLAYER, NOW - 30 * DAY, 3, NOW - 25 * DAY, false);
    const found = (await load())!;
    expect(found.raidStep).toBe(4);
    expect(await record()).toMatchObject({ step: 3, openedAt: null });
  });

  test("the Ice Throne cleared in the event, even in a run since wiped: nothing here", async () => {
    await em().transactional(async (tx) => {
      const map = await lockWasteland(tx, PLAYER, NOW - 400 * DAY);
      await writeWasteland(tx, PLAYER, { ...map, throneClearedAt: NOW - 395 * DAY });
    });
    expect(await load()).toBeUndefined();
    await em().transactional((tx) => lockWasteland(tx, PLAYER, NOW - 30 * DAY));
    expect((await readWasteland(em(), PLAYER)).throneClearedAt).toBeNull();
    expect(await load()).toBeUndefined();
  });

  test("solo: no call, no friend's attack, look or map, and none landed", async () => {
    await openPortal(NOW);
    expect(await reasonOf(call(wastelandHelp, ctxOf({ baseid: "301" })))).toBe("solo");
    expect(await reasonOf(wastelandAttackGate(em(), { attackerId: FRIEND, ownerId: PLAYER, baseid: "301", now: NOW }))).toBe("solo");
    expect(await reasonOf(wastelandViewGate(em(), { viewerId: FRIEND, ownerId: PLAYER, baseid: "301", now: NOW }))).toBe("solo");
    expect(await reasonOf(call(wastelandState, ctxOf({}, { owner: String(FRIEND) })))).toBe("solo");
    const landed = em().transactional((tx) =>
      landWastelandYard(tx, { attackerId: FRIEND, ownerId: PLAYER, runStart: NOW, baseid: "301", damage: 95, health: {}, loot: NO_LOOT, now: NOW, everyday: true })
    );
    expect(await reasonOf(landed)).toBe("solo");
    expect((await record()).cleared).toEqual({});
  });

  test("damage stays with no deadline; a clear pays once however many land", async () => {
    await openPortal(NOW - 400 * DAY);
    await attack("301", 60, NOW - 399 * DAY);
    expect((await wastelandAttackGate(em(), { attackerId: PLAYER, ownerId: PLAYER, baseid: "301", now: NOW })).kept).toMatchObject({ damage: 60, health: { "1": 5 } });
    const land = () =>
      em().transactional((tx) =>
        landWastelandYard(tx, { attackerId: PLAYER, ownerId: PLAYER, runStart: NOW, baseid: "301", damage: 92, health: {}, loot: NO_LOOT, now: NOW, everyday: true })
      );
    const both = await Promise.all([land(), land()]);
    expect(both.filter((one) => one.cleared)).toHaveLength(1);
    expect(await glimmers()).toBe(10);
  });

  test("the Throne pays its Shiny and Krampus, but no trophy, title or event record", async () => {
    await setFrostChainForTest(em(), PLAYER, NOW - 30 * DAY, 5, NOW - 20 * DAY, false);
    const report = await throneDown();
    expect(report).toMatchObject({ throneCleared: true, mapCleared: true, prize: { glimmers: 0, shiny: 10 }, decoration: null });
    expect(await credits()).toBe(110);
    expect(await sql(`SELECT 1 FROM bym.frostmaw_wasteland WHERE userid = ?`, [PLAYER])).toHaveLength(0);
    expect(await sql(`SELECT 1 FROM bym.player_title WHERE userid = ?`, [PLAYER])).toHaveLength(0);
    expect((await readFrostChain(em(), PLAYER)).prizeAt).toBeNull();
  });

  test("the portal cannot go before Krampus is claimed: no room, a closed tab, a second device", async () => {
    await throneDown();
    expect(await krampusClaimState(em(), PLAYER)).toEqual({ claim: true, notice: true });
    // No room: another champion in the cage and no Chamber. The claim and the portal stay, load after load.
    const full = { champion: [{ t: 1, l: 1, hp: 1, status: 0 }], buildingdata: {} };
    expect(await reasonOf(claim(full))).toBe("krampusNoRoom");
    await markKrampusNoticeSeen(em(), PLAYER, NOW);
    expect(await krampusClaimState(em(), PLAYER)).toEqual({ claim: true, notice: false });
    expect(everydayLoadState((await load(NOW + 40 * DAY))!)).toMatchObject({ rift: true });
    expect((await load())!.leaving).toBe(false);
    expect(await reasonOf(call(everydayWastelandGone, ctxOf()))).toBe("notYet");
    // Room: claimed once, on whichever device is first.
    const both = await Promise.all([reasonOf(claim()), reasonOf(claim())]);
    expect(both.sort()).toEqual(["krampusClaimed", "ok"]);
    expect(await krampusClaimState(em(), PLAYER)).toEqual({ claim: false, notice: false });
    // The storm: again on every load until it has covered the portal, then never again.
    expect(everydayLoadState((await load())!)).toMatchObject({ rift: true, leaving: true });
    expect(everydayLoadState((await load())!)).toMatchObject({ rift: true, leaving: true });
    expect(await call(everydayWastelandGone, ctxOf())).toEqual({ error: 0, gone: true });
    expect(await call(everydayWastelandGone, ctxOf())).toEqual({ error: 0, gone: true });
    expect(await load()).toBeUndefined();
    expect(await reasonOf(attack("301", 95))).toBe("gone");
    expect(await call(wastelandState, ctxOf())).toMatchObject({ on: false, riftOpen: false, everyday: true, gone: true });
  });

  test("an event starts half-way: it goes first on its own map, and the everyday one waits as it was", async () => {
    await openPortal(NOW - 2 * DAY, ["301"]);
    const grant = await wastelandAttackGate(em(), { attackerId: PLAYER, ownerId: PLAYER, baseid: "302", now: NOW });
    run = EVENT;
    expect(await load()).toBeUndefined();
    expect(await everydayHoldsRaids(em(), PLAYER, yard(), NOW)).toBe(false);
    // The event is as it always was: its own chain from the start, its rift shut, friends' help its own rule.
    expect((await frostChainOnLoad(em(), PLAYER, yard(7, { points: "33749097" }), NOW, "yard", false, EVENT))!.played).toBe(1);
    expect(await reasonOf(wastelandAttackGate(em(), { attackerId: PLAYER, ownerId: PLAYER, baseid: "302", now: NOW }))).toBe("riftClosed");
    expect(await reasonOf(wastelandAttackGate(em(), { attackerId: FRIEND, ownerId: PLAYER, baseid: "302", now: NOW }))).toBe("riftClosed");
    const during = await call(wastelandState, ctxOf());
    expect(during).toMatchObject({ on: true, riftOpen: false, endsAt: EVENT.endsAt });
    expect(during).not.toHaveProperty("everyday");
    // The attack under way as it began lands on the map it started on.
    await em().transactional((tx) =>
      landWastelandYard(tx, { attackerId: PLAYER, ownerId: PLAYER, runStart: grant.runStart, baseid: "302", damage: 95, health: {}, loot: NO_LOOT, now: NOW, everyday: true })
    );
    expect((await readWasteland(em(), PLAYER)).cleared).toEqual({});
    run = null;
    expect(Object.keys((await record()).cleared).sort()).toEqual(["301", "302"]);
    expect(everydayLoadState((await load())!)).toMatchObject({ rift: true, everyday: true });
  });

  test("one Krampus ever: claimed here, a later event's Throne opens no second claim", async () => {
    await throneDown();
    await claim();
    await em().transactional(async (tx) => {
      const map = await lockWasteland(tx, PLAYER, EVENT.startsAt);
      await writeWasteland(tx, PLAYER, { ...map, throneClearedAt: NOW });
    });
    expect((await readWasteland(em(), PLAYER)).krampusClaimedAt).toBe(NOW);
    expect(await krampusClaimState(em(), PLAYER)).toEqual({ claim: false, notice: false });
    // And the portal here still leaves.
    expect((await load())!.leaving).toBe(true);
  });
});
