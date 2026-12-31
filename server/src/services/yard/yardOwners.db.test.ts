import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, mock, test } from "bun:test";
import { type EntityManager, MikroORM } from "@mikro-orm/postgresql";

import { Save } from "../../database/models/save.model.js";
import { User } from "../../database/models/user.model.js";
import ormConfig from "../../mikro-orm.config.js";
import { LANDING_HOLD_SECONDS } from "../base/attackWindow.js";
import { setClockSwitches } from "../../testing/clockSwitches.js";
import { memoryRedis } from "../../testing/memoryRedis.js";
import type { OutpostJob } from "./finishedOnOutposts.js";

/**
 * Who is paid for a finished job when a yard is attacked, taken over or left,
 * and what happens when two requests want the same yards at once
 * (`docs/design/yard-clock.md` §4 and §8), against a real Postgres with a
 * connection for each request.
 *
 * Opt-in: runs only when SAVE_TEST_DB names a throwaway database with the
 * `bym` schema and migrations applied, and refuses the shared `bym`. Its
 * players are `zz_yo_*`, user ids 994_400 and up.
 */
const dbName = process.env.SAVE_TEST_DB;

/** Each request its own entity manager, as the server's middleware gives them. */
const context = new (await import("node:async_hooks")).AsyncLocalStorage<EntityManager>();
let shared: EntityManager;
const postgres = {
  get em() {
    return context.getStore() ?? shared;
  },
  orm: null as unknown,
};
const redis = { ...memoryRedis(), sadd: async () => 1, srem: async () => 0, smembers: async () => [] as string[] };
mock.module("../../server.js", () => ({ postgres, redis }));

const { catchUpLockedOutpost, lockOwnYard } = await import("../../controllers/yard/yardAction.js");
const { onPlannerYard } = await import("../../controllers/yardplanner/plannerYard.js");
const { takeoverCell } = await import("../../controllers/maproom/v2/takeoverCell.js");
const { randomMove } = await import("../../controllers/maproom/v2/randomMove.js");
const { migrateToFriend } = await import("../../controllers/maproom/v2/migrateToFriend.js");
const { claimsOnClock, settleAndClaim } = await import("../base/settleAndClaim.js");
const { holdForLanding } = await import("../base/attackHold.js");
const { claimAttack } = await import("../base/claimAttack.js");
const { catchUpArmiesForAttack } = await import("./armies.js");
const { newTakeoverGrant } = await import("../maproom/v2/takeoverGrant.js");
const { offerTakeoverPrice, readTakeoverGrant, startTakeoverGrant } = await import("../maproom/v2/takeoverGrantStore.js");
const { takeoverOffer } = await import("../maproom/v2/takeoverOffer.js");
const { yardAfterAttack } = await import("./landOnClock.js");
const { finishedUnseen } = await import("./dueYards.js");
const { tellAway } = await import("./finishedOnOutposts.js");
const { recordAchievements } = await import("../achievements/record.js");
const { storedClockOf } = await import("./clock/stored.js");

const OWNER = 994_401;
const TAKER = 994_402;
const LIST = [OWNER, TAKER].join(",");
const WORLD = "zz_yo_world";
const HOUR = 3_600;
const now = () => Math.floor(Date.now() / 1000);

describe.skipIf(!dbName)("whose yard it is, on a real database", () => {
  let orm: MikroORM;
  let outpostId = 0;
  let ownerMain = 0;
  let takerMain = 0;
  const baseidOf = (userid: number) => `${userid}00`;
  const OUTPOST = `${OWNER}01`;

  const sql = <R = Record<string, any>>(query: string, params: unknown[] = []) => orm.em.fork().execute<R[]>(query, params);
  const rowOf = async (id: number): Promise<any> => (await sql(`SELECT * FROM bym.save WHERE basesaveid = ?`, [id]))[0];
  /** A request of its own: its own rows in memory, its own connection. */
  const request = <T>(run: (em: EntityManager) => Promise<T>): Promise<T> => {
    const em = orm.em.fork() as EntityManager;
    return context.run(em, () => run(em));
  };
  const userOf = async (em: EntityManager, userid: number) => em.findOneOrFail(User, { userid }, { populate: ["save"] });

  let restore = () => {};
  const switches = (...on: Parameters<typeof setClockSwitches>) => {
    restore();
    restore = setClockSwitches(...on);
  };
  afterEach(() => restore());

  const tower = (id: number, extra: object = {}) => ({ [id]: { id, t: 20, X: id * 100, Y: 300, l: 1, ...extra } });
  const CORE = { "1": { id: 1, t: 112, X: 0, Y: 0, l: 1 } };
  const put = (id: number, savetime: number, buildings: object, health: object = {}) =>
    sql(`UPDATE bym.save SET savetime = ?, buildingdata = ?::jsonb, buildinghealthdata = ?::jsonb WHERE basesaveid = ?`, [
      savetime,
      JSON.stringify(buildings),
      JSON.stringify(health),
      id,
    ]);
  const points = async (id: number) => Number((await rowOf(id)).points);
  const bells = async (userid: number) => Number((await sql(`SELECT count(*) AS n FROM bym.notification WHERE userid = ? AND kind = 'jobs'`, [userid]))[0]!.n);

  /** An attack on the owner's outpost, up to its claim. */
  const attack = (id = outpostId) =>
    request(async (em) => {
      const yard = await em.findOneOrFail(Save, { basesaveid: id });
      const claims = await claimsOnClock(yard);
      return settleAndClaim(claims!, { saveuserid: yard.saveuserid, attackid: yard.attackid }, (yard.attackid % 99_999) + 1, {
        name: "zz",
        friend: 0,
        count: 1,
        seen: false,
      });
    });

  /** The attack lands: the timers by the clock, the yard destroyed, the attack over, the taker's chance made. */
  const land = async (health: Record<string, number>) => {
    const row = await rowOf(outpostId);
    const landed = yardAfterAttack(row, { asof: row.attacks.at(-1).asof, fought: 60, health, now: now() });
    await sql(
      `UPDATE bym.save SET savetime = ?, buildingdata = ?::jsonb, buildinghealthdata = ?::jsonb, damage = 95, attackid = 0 WHERE basesaveid = ?`,
      [landed.savetime, JSON.stringify(landed.buildingdata), JSON.stringify(landed.buildinghealthdata), outpostId]
    );
    await grantChance();
  };
  const grantChance = () => startTakeoverGrant(newTakeoverGrant(TAKER, { basesaveid: outpostId, baseid: OUTPOST }, now()));
  const takeOver = () =>
    request(async (em) => {
      const ctx = { authUser: await userOf(em, TAKER), request: { body: { baseid: OUTPOST, shiny: "1" } } } as any;
      await takeoverCell(ctx, (async () => {}) as never);
      return ctx.body;
    });
  /** The seconds a job has to go. Read once the attack has begun: the second can turn between the row's write and the start. */
  const left = async (id: string): Promise<number> => (await rowOf(outpostId)).buildingdata[id].cU;
  /** As if `seconds` had gone by for the outpost. */
  const wait = async (seconds: number) => {
    const row = await rowOf(outpostId);
    const attacks = row.attacks.map((one: any) => ({ ...one, starttime: one.starttime - seconds, ...(one.asof && { asof: one.asof - seconds }) }));
    await sql(`UPDATE bym.save SET savetime = savetime - ?, attacks = ?::jsonb WHERE basesaveid = ?`, [seconds, JSON.stringify(attacks), outpostId]);
  };
  /** The owner of a yard opens the outpost. */
  const open = (userid: number) =>
    request(async (em) => {
      const outpost = await em.findOneOrFail(Save, { basesaveid: outpostId });
      return (await catchUpLockedOutpost(em, await userOf(em, userid), outpost)).completed;
    });

  /** The game's notice of an attack on the outpost, not yet seen by its owner. */
  const attacked = () =>
    sql(
      `INSERT INTO bym.message (id, threadid, updatetime, userid, targetid, messagetype, user_unread, target_unread, message, subject, coords, baseid, created_at)
       VALUES (?, 1, ?, 0, ?, 'outpostattacked', 0, 1, 'It was left 10% damaged.', 'zz attacked your outpost', '[51,50]', ?, now())`,
      [crypto.randomUUID(), now(), OWNER, OUTPOST]
    );
  /** Runs `work` while such a write fails: a save's as it commits, a notice's at once. */
  const failing = async (table: string, when: string, which: string, work: () => Promise<unknown>) => {
    await sql(`CREATE OR REPLACE FUNCTION bym.zz_yo_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'commit failed'; END $$`);
    await sql(`CREATE CONSTRAINT TRIGGER zz_yo_fail ${when} ON bym.${table} ${table === "save" ? "DEFERRABLE INITIALLY DEFERRED" : ""} FOR EACH ROW WHEN (${which}) EXECUTE FUNCTION bym.zz_yo_fail()`);
    try {
      await work();
    } finally {
      await sql(`DROP TRIGGER zz_yo_fail ON bym.${table}`);
      await sql(`DROP FUNCTION bym.zz_yo_fail()`);
    }
  };

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("SAVE_TEST_DB must be a throwaway database, not bym");
    orm = await MikroORM.init({ ...ormConfig, dbName, debug: false, pool: { min: 0, max: 10 } });
    shared = orm.em.fork() as EntityManager;
    postgres.orm = orm;
  });

  const clean = async () => {
    await sql(`DELETE FROM bym.notification WHERE userid IN (${LIST})`);
    await sql(`DELETE FROM bym.message WHERE targetid IN (${LIST})`);
    await sql(`UPDATE bym."user" SET save_basesaveid = NULL WHERE userid IN (${LIST})`);
    await sql(`UPDATE bym.save SET cell_cellid = NULL WHERE userid IN (${LIST})`);
    await sql(`DELETE FROM bym.world_map_cell WHERE world_id = ?`, [WORLD]);
    await sql(`DELETE FROM bym.save WHERE userid IN (${LIST})`);
    await sql(`DELETE FROM bym."user" WHERE userid IN (${LIST})`);
    await sql(`DELETE FROM bym.world WHERE uuid = ?`, [WORLD]);
  };
  afterAll(async () => {
    if (!orm) return;
    await clean();
    await orm.close(true);
  });

  beforeEach(async () => {
    switches("attacks", "store", "planner");
    await clean();
    await redis.del(`takeover-grant:${outpostId}`);
    await sql(`INSERT INTO bym.world (uuid, name, created_at, lastupdate_at) VALUES (?, 'zz', now(), now())`, [WORLD]);
    for (const userid of [OWNER, TAKER])
      await sql(`INSERT INTO bym."user" (userid, username, email, password, blocked_users) VALUES (?, ?, ?, 'x', '[]')`, [
        userid,
        `zz_yo_${userid}`,
        `zz_yo_${userid}@test.invalid`,
      ]);
    const yard = async (userid: number, baseid: string, type: string, x: number, base_type: number) => {
      const [cell] = await sql(
        `INSERT INTO bym.world_map_cell (baseid, uid, x, y, base_type, world_id, terrain_height) VALUES (?, ?, ?, 50, ?, ?, 100) RETURNING cellid`,
        [baseid, userid, x, base_type, WORLD]
      );
      const [row] = await sql(
        `INSERT INTO bym.save (userid, saveuserid, baseid, type, points, basevalue, createtime, name, credits, attacks, mapversion, worldid, homebase,
                               resources, buildingdata, buildinghealthdata, savetime, outposts, cell_cellid, takeover_date, created_at, lastupdate_at)
         VALUES (?, ?, ?, ?, '0', '0', ?, 'yard', 9000000, '[]', 2, ?, ?::jsonb, '{"r1":0,"r2":0,"r3":0,"r4":0}', ?::jsonb, '{}', ?, '[]', ?, now(), now(), now())
         RETURNING basesaveid`,
        [userid, userid, baseid, type, now(), WORLD, JSON.stringify([String(x), "50"]), JSON.stringify(CORE), now(), cell!.cellid]
      );
      return Number(row!.basesaveid);
    };
    // The outpost's row is older than its owner's main yard, as one taken from another player can be.
    outpostId = await yard(OWNER, OUTPOST, "outpost", 51, 3);
    takerMain = await yard(TAKER, baseidOf(TAKER), "main", 50, 2);
    ownerMain = await yard(OWNER, baseidOf(OWNER), "main", 53, 2);
    expect(outpostId).toBeLessThan(ownerMain);
    const keep = { "1": { id: 1, t: 14, X: 0, Y: 0, l: 5 }, "2": { id: 2, t: 11, X: 300, Y: 0, l: 2 }, "3": { id: 3, t: 5, X: 600, Y: 0, l: 4 } };
    for (const [userid, id] of [[OWNER, ownerMain], [TAKER, takerMain]] as const) {
      await put(id, now(), keep);
      await sql(`UPDATE bym."user" SET save_basesaveid = ? WHERE userid = ?`, [id, userid]);
    }
    await sql(`UPDATE bym.save SET outposts = ?::jsonb WHERE basesaveid = ?`, [JSON.stringify([[51, 50, OUTPOST]]), ownerMain]);
  });

  describe("an attack settles and claims in one step (review, finding 3)", () => {
    test("what the owner changed just before is in the yard that is claimed; after the claim they are refused", async () => {
      await put(outpostId, now() - HOUR, { ...CORE, ...tower(7, { cU: 60 }) });
      let go = () => {};
      const held = new Promise<void>((resolve) => (go = resolve));
      let locked = () => {};
      const hasLock = new Promise<void>((resolve) => (locked = resolve));
      const owner = request((em) =>
        em.transactional(async (tx) => {
          const yard = await lockOwnYard(tx as EntityManager, await userOf(tx as EntityManager, OWNER), OUTPOST);
          locked();
          await held;
          yard.outpost!.buildingdata = { ...yard.outpost!.buildingdata, ...tower(8) } as never;
        })
      );
      await hasLock;
      const attacking = attack();
      await Bun.sleep(100);
      go();
      await owner;
      const claimed = await attacking;
      expect(Object.keys(claimed.buildingdata!).sort()).toEqual(["1", "7", "8"]);
      const row = await rowOf(outpostId);
      expect(claimed.buildingdata).toEqual(row.buildingdata);
      expect(row.buildingdata["7"].l).toBe(2);
      expect(row.attacks.at(-1)).toMatchObject({ asof: Number(row.savetime), starttime: Number(row.savetime) });
      expect(row.yardclock).toEqual(storedClockOf({ ...row, savetime: Number(row.savetime) }, row.yardclock.w));

      await expect(request(async (em) => em.transactional(async (tx) => lockOwnYard(tx as EntityManager, await userOf(tx as EntityManager, OWNER), OUTPOST)))).rejects.toThrow();
    });

    test("with the switch off, as today: an owner's change between the attack's read of an outpost and its claim is overwritten", async () => {
      switches();
      await put(outpostId, now() - HOUR, { ...CORE, ...tower(7, { cU: 60 }) });
      await request(async (em) => {
        const defender = await em.findOneOrFail(Save, { basesaveid: outpostId });
        const save = await em.findOneOrFail(Save, { basesaveid: takerMain });
        await put(outpostId, now(), { ...CORE, ...tower(7, { l: 2 }), ...tower(8) });
        await catchUpArmiesForAttack({ user: { userid: TAKER, save } as never, defender, cell: { x: 51, y: 50 }, mapversion: 2 });
        await claimAttack(outpostId, 0, 5, [], now());
        await em.flush();
      });
      expect((await rowOf(outpostId)).buildingdata["8"]).toBeUndefined();
    });

    test("two attacks at once: one gets the yard, and the owner is paid once", async () => {
      await put(outpostId, now() - HOUR, { ...CORE, ...tower(7, { cU: 60 }) });
      const results = await Promise.allSettled([attack(), attack()]);
      expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
      const paid = await points(ownerMain);
      expect(paid).toBeGreaterThan(0);
      expect(await bells(OWNER)).toBe(1);
    });
  });

  test("attack, open, plan and take over at once, the outpost's row older than its owner's: nobody deadlocks (finding 4)", async () => {
    let done = 0;
    for (let round = 0; round < 12; round++) {
      await put(outpostId, now() - HOUR, { ...CORE, ...tower(7, { cU: 60 }) });
      await sql(`UPDATE bym.save SET attackid = 0, attacks = '[]', damage = 95 WHERE basesaveid = ?`, [outpostId]);
      if (round % 4 === 3) await grantChance();
      const results = await Promise.allSettled([
        attack(),
        open(OWNER),
        request(async (em) => onPlannerYard(await userOf(em, OWNER), { baseid: OUTPOST }, () => null)),
        request(async (em) => onPlannerYard(await userOf(em, OWNER), {}, () => null)),
        attack(ownerMain),
        ...(round % 4 === 3 ? [takeOver()] : []),
      ]);
      for (const result of results) {
        if (result.status === "fulfilled") done++;
        // Refused by the rules is fine; Postgres giving up is not.
        else expect(String(result.reason?.code ?? ""), String(result.reason)).not.toBe("40P01");
        if (result.status === "rejected") expect((result.reason as Error).name).toBe("ClientSafeError");
      }
      const row = await rowOf(outpostId);
      if (row.yardclock) expect(row.yardclock).toEqual(storedClockOf({ ...row, savetime: Number(row.savetime) }, row.yardclock.w));
      await sql(`UPDATE bym.save SET attackid = 0, attacks = '[]' WHERE basesaveid = ?`, [ownerMain]);
    }
    expect(done).toBeGreaterThan(12);
  }, 60_000);

  describe("an attack holds the yard until it has landed (review 2, no. 1)", () => {
    /** A checkpoint of the running attack is stored. */
    const checkpointed = () =>
      request(async (em) => holdForLanding(await em.findOneOrFail(Save, { basesaveid: outpostId }, { refresh: true })));

    test("its attacker gone, the window over and the landing late: the owner's load finishes nothing, and the hit job stops at the start", async () => {
      await put(outpostId, now(), { ...CORE, ...tower(7, { cU: 30 }) });
      await attack();
      const atStart = await left("7");
      await checkpointed();
      expect((await rowOf(outpostId)).attacks.at(-1).fought).toBe(true);
      await wait(500);
      expect(await open(OWNER)).toEqual([]);
      await expect(request(async (em) => em.transactional(async (tx) => lockOwnYard(tx as EntityManager, await userOf(tx as EntityManager, OWNER), OUTPOST)))).rejects.toThrow();
      expect(await points(ownerMain)).toBe(0);
      await land({ "7": 0 });
      expect((await rowOf(outpostId)).buildingdata["7"]).toMatchObject({ l: 1, cU: atStart, hp: 0 });
      await open(OWNER);
      expect((await rowOf(outpostId)).buildingdata["7"]).toMatchObject({ l: 1, cU: atStart });
      expect(await points(ownerMain)).toBe(0);
    });

    test("nothing dropped: it is over with its window; and no hold lasts for ever, whatever became of the landing", async () => {
      await put(outpostId, now(), { ...CORE, ...tower(7, { cU: 30 }) });
      await attack();
      await wait(481);
      expect((await open(OWNER)).map((job) => job.kind)).toEqual(["upgrade"]);

      await sql(`UPDATE bym.save SET attackid = 0 WHERE basesaveid = ?`, [outpostId]);
      await put(outpostId, now(), { ...CORE, ...tower(7, { cU: 30 }) });
      await attack();
      await checkpointed();
      // Not to the second: the real clock runs on while the test does.
      await wait(480 + LANDING_HOLD_SECONDS - 20);
      expect(await open(OWNER)).toEqual([]);
      await wait(21);
      expect((await open(OWNER)).map((job) => job.kind)).toEqual(["upgrade"]);
    });

    test("the mark is the running attack's alone", async () => {
      await put(outpostId, now(), CORE);
      await attack();
      await request(async (em) => {
        const row = await em.findOneOrFail(Save, { basesaveid: outpostId });
        await sql(`UPDATE bym.save SET attackid = attackid + 1 WHERE basesaveid = ?`, [outpostId]);
        await holdForLanding(row);
      });
      expect((await rowOf(outpostId)).attacks.at(-1).fought).toBeUndefined();
    });
  });

  describe("the points of a finished job go to whoever owns the yard at the second it ends (owner, 28 Dec 2026)", () => {
    test("ended before the attack: the old owner, once", async () => {
      await put(outpostId, now() - HOUR, { ...CORE, ...tower(7, { cU: 60 }) });
      await attack();
      const paid = await points(ownerMain);
      expect(paid).toBeGreaterThan(0);
      await land({ "7": 0 });
      expect((await takeOver()).error).toBe(0);
      expect(await points(ownerMain)).toBe(paid);
      expect(await open(TAKER)).toEqual([]);
      expect(await points(takerMain)).toBe(0);
      expect(await bells(OWNER)).toBe(1);
      expect((await rowOf(outpostId)).userid).toBe(TAKER);
    });

    test("ended during it, or between the landing and the takeover: the old owner, with the quest, the achievements and the notice", async () => {
      // One ends 30 s into the battle, one 5 minutes after it; a third was hit and keeps its time.
      await put(outpostId, now(), { ...CORE, ...tower(7, { cU: 30 }), ...tower(8, { cU: 360 }), ...tower(9, { cU: 60 }) });
      await attack();
      const atStart = await left("9");
      expect(await points(ownerMain)).toBe(0);
      await wait(420);
      await land({ "9": 0 });
      await takeOver();
      const main = await rowOf(ownerMain);
      expect(Number(main.points)).toBeGreaterThan(0);
      expect(main.achievements).not.toBeNull();
      expect(main.dailyquests).not.toBeNull();
      expect(await bells(OWNER)).toBe(1);
      const row = await rowOf(outpostId);
      expect(row.buildingdata["7"].l).toBe(2);
      expect(row.buildingdata["8"].l).toBe(2);
      expect(row.buildingdata["9"]).toMatchObject({ l: 1, cU: atStart });
      expect((await open(TAKER)).filter((job) => job.kind === "upgrade")).toEqual([]);
      expect(await points(takerMain)).toBe(0);
    });

    test("ends one second after the takeover: the new owner", async () => {
      await put(outpostId, now(), { ...CORE, ...tower(7, { cU: 600 }) });
      await attack();
      await land({});
      await wait(595);
      await takeOver();
      const left = (await rowOf(outpostId)).buildingdata["7"].cU;
      expect(left).toBeGreaterThan(0);
      expect(left).toBeLessThanOrEqual(5);
      expect(await points(ownerMain)).toBe(0);
      await wait(left);
      expect((await open(TAKER)).map((job) => job.kind)).toContain("upgrade");
      expect(await points(takerMain)).toBeGreaterThan(0);
      expect(await points(ownerMain)).toBe(0);
    });

    test("a takeover that fails pays nobody; tried again it pays once; a third time it is refused", async () => {
      await put(outpostId, now(), { ...CORE, ...tower(7, { cU: 30 }) });
      await attack();
      const atStart = await left("7");
      await wait(120);
      await land({});
      await sql(`UPDATE bym.save SET credits = 0 WHERE basesaveid = ?`, [takerMain]);
      await expect(takeOver()).rejects.toThrow();
      expect(await points(ownerMain)).toBe(0);
      expect(await bells(OWNER)).toBe(0);
      expect((await rowOf(outpostId)).buildingdata["7"]).toMatchObject({ l: 1, cU: atStart });

      await sql(`UPDATE bym.save SET credits = 9000000 WHERE basesaveid = ?`, [takerMain]);
      const both = await Promise.allSettled([takeOver(), takeOver()]);
      expect(both.filter((one) => one.status === "fulfilled")).toHaveLength(1);
      const paid = await points(ownerMain);
      expect(paid).toBeGreaterThan(0);
      await expect(takeOver()).rejects.toThrow();
      expect(await points(ownerMain)).toBe(paid);
      expect(await bells(OWNER)).toBe(1);
    });

    test("whatever is switched on by then: an attack begun on the clock, everything switched off in it, and the outpost taken (review 2, no. 3)", async () => {
      await put(outpostId, now(), { ...CORE, ...tower(7, { cU: 30 }) });
      await attack();
      switches();
      await wait(90);
      await land({});
      await takeOver();
      expect(await points(ownerMain)).toBeGreaterThan(0);
      expect(await bells(OWNER)).toBe(1);
      expect((await open(TAKER)).filter((job) => job.kind === "upgrade")).toEqual([]);
      expect(await points(takerMain)).toBe(0);
    });

    /** The owner invited the taker onto the outpost; the taker accepts. */
    const invite = () =>
      sql(
        `INSERT INTO bym.message (id, threadid, updatetime, userid, targetid, messagetype, user_unread, target_unread, message, subject, migratestate, coords, worldid, baseid, created_at)
         VALUES (?, ?, ?, ?, ?, 'migraterequest', 0, 1, 'Come', 'Come', 'requested', '[51,50]', ?, ?, now())`,
        [crypto.randomUUID(), OWNER, now(), OWNER, TAKER, WORLD, OUTPOST]
      );
    const accept = () =>
      request(async (em) => {
        const ctx = { authUser: await userOf(em, TAKER), request: { body: { threadid: OWNER, shiny: 1 } } } as any;
        await migrateToFriend(ctx, (async () => {}) as never);
        return ctx.body;
      });

    test("an outpost given to a friend pays its owner first, everything off, for what ends while the answer waits for its locks too (review 2, no. 3 and 4)", async () => {
      switches();
      await put(outpostId, now(), { ...CORE, ...tower(7, { cU: 1 }) });
      await invite();
      let holding = () => {};
      const held = new Promise<void>((resolve) => (holding = resolve));
      const busy = orm.em.fork().transactional(async (tx) => {
        await tx.execute(`SELECT 1 FROM bym.save WHERE basesaveid = ? FOR UPDATE`, [ownerMain]);
        holding();
        await Bun.sleep(2_500);
      });
      await held;
      expect(await accept()).toMatchObject({ error: 0, coords: [51, 50] });
      await busy;
      expect(await rowOf(outpostId)).toBeUndefined();
      expect(await points(ownerMain)).toBeGreaterThan(0);
      expect(await bells(OWNER)).toBe(1);
    });

    const move = () =>
      request(async (em) => {
        const ctx = { authUser: await userOf(em, OWNER), request: { body: {} } } as any;
        await randomMove(ctx, (async () => {}) as never);
        return ctx.body;
      });

    test("a move to a random spot that waits while its player takes an older outpost starts over, and leaves that one too (review 2, no. 11)", async () => {
      switches();
      const [theirs] = await sql(
        `INSERT INTO bym.save (basesaveid, userid, saveuserid, baseid, type, points, basevalue, createtime, name, credits, attacks, mapversion, worldid,
                               resources, buildingdata, buildinghealthdata, savetime, outposts, takeover_date, created_at, lastupdate_at)
         SELECT -basesaveid, ?, ?, ?, 'outpost', '0', '0', createtime, 'yard', 0, '[]', 2, ?, '{}', ?::jsonb, '{}', ?, '[]', now(), now(), now()
           FROM bym.save WHERE basesaveid = ? RETURNING basesaveid`,
        [TAKER, TAKER, `${TAKER}09`, WORLD, JSON.stringify({ ...CORE, ...tower(7, { cU: 60 }) }), now() - HOUR, outpostId]
      );
      let holding = () => {};
      const held = new Promise<void>((resolve) => (holding = resolve));
      const taking = orm.em.fork().transactional(async (tx) => {
        await tx.execute(`SELECT 1 FROM bym.save WHERE basesaveid IN (?, ?) ORDER BY basesaveid FOR UPDATE`, [theirs!.basesaveid, ownerMain]);
        holding();
        await Bun.sleep(1_000);
        await tx.execute(`UPDATE bym.save SET userid = ?, saveuserid = ? WHERE basesaveid = ?`, [OWNER, OWNER, theirs!.basesaveid]);
      });
      await held;
      const moved = await move();
      await taking;
      expect(moved).toMatchObject({ error: 0, outpostsLost: 2 });
      expect(await rowOf(Number(theirs!.basesaveid))).toBeUndefined();
      expect(await points(ownerMain)).toBeGreaterThan(0);
    });

    test("a move to a random spot pays for what finished on the outposts it leaves behind", async () => {
      await put(outpostId, now() - HOUR, { ...CORE, ...tower(7, { cU: 60 }) });
      expect(await move()).toMatchObject({ error: 0, outpostsLost: 1 });
      expect(await rowOf(outpostId)).toBeUndefined();
      expect(await points(ownerMain)).toBeGreaterThan(0);
      expect(await bells(OWNER)).toBe(1);
    });
  });

  test("a takeover costs no more than the attacker was shown, however the outpost grew meanwhile (finding 5)", async () => {
    switches("attacks", "store", "visits");
    // A Heavy Trap's worth of tower, about to finish.
    await put(outpostId, now(), { ...CORE, ...tower(7, { l: 9, cU: 300 }) });
    await sql(`UPDATE bym.save SET damage = 95 WHERE basesaveid = ?`, [outpostId]);
    await grantChance();
    const offer = () =>
      request(async (em) =>
        takeoverOffer(
          (await readTakeoverGrant(outpostId))!,
          await em.findOneOrFail(Save, { basesaveid: takerMain }),
          await em.findOneOrFail(Save, { basesaveid: outpostId })
        )
      );
    const shown = await offer();
    await wait(400);
    expect((await offer()).shiny).toBe(shown.shiny!);
    const before = Number((await rowOf(takerMain)).credits);
    await takeOver();
    expect(before - Number((await rowOf(takerMain)).credits)).toBe(shown.shiny!);
    // A chance already used is not made again by a late quote.
    const used = newTakeoverGrant(TAKER, { basesaveid: outpostId, baseid: OUTPOST }, now());
    await offerTakeoverPrice(used, { resources: 1, shiny: 1 });
    expect(await readTakeoverGrant(outpostId)).toBeNull();
  });

  test("a chance made before the server kept its offer costs what the stored outpost did (review 2, no. 5)", async () => {
    switches("visits");
    await put(outpostId, now() - HOUR, { ...CORE, ...tower(7, { l: 9, cU: 300 }) });
    await sql(`UPDATE bym.save SET damage = 95 WHERE basesaveid = ?`, [outpostId]);
    await grantChance();
    const quote = async (at: number) => {
      const { quoteTakeover } = await import("../maproom/v2/takeoverCost.js");
      const row = await rowOf(outpostId);
      const { buildingsNow } = await import("./yardNow.js");
      return quoteTakeover({ cell: { x: 51, y: 50 }, isWildMonster: false, buildingdata: buildingsNow(row, at), takerHomebase: ["50", "50"], alliancePercent: 0 }).shiny;
    };
    const [was, is] = [await quote(now() - HOUR), await quote(now())];
    expect(is).toBeGreaterThan(was);
    const before = Number((await rowOf(takerMain)).credits);
    await takeOver();
    expect(before - Number((await rowOf(takerMain)).credits)).toBe(was);
  });

  test("a takeover whose commit fails leaves the chance, and tried again it goes through (review 2, no. 8)", async () => {
    await put(outpostId, now(), CORE);
    await sql(`UPDATE bym.save SET damage = 95 WHERE basesaveid = ?`, [outpostId]);
    await grantChance();
    await failing("save", "AFTER UPDATE", `NEW.basesaveid = ${outpostId}`, async () => {
      await expect(takeOver()).rejects.toThrow();
    });
    expect((await rowOf(outpostId)).userid).toBe(OWNER);
    expect(await readTakeoverGrant(outpostId)).not.toBeNull();
    expect((await takeOver()).error).toBe(0);
    expect(await readTakeoverGrant(outpostId)).toBeNull();
    await expect(takeOver()).rejects.toThrow();
  });

  test("the planner's changes are refused on a yard an attack has claimed since they were asked for, switched on or not (review 2, no. 7)", async () => {
    for (const on of [["attacks"], ["attacks", "planner"], []] as Parameters<typeof switches>[]) {
      switches(...on);
      const kept = (await rowOf(ownerMain)).buildingdata;
      await sql(`UPDATE bym.save SET attackid = 0, attacks = '[]' WHERE basesaveid = ?`, [ownerMain]);
      await request(async (em) => {
        const user = await userOf(em, OWNER);
        const claimed = { name: "zz", starttime: now(), asof: now() };
        await sql(`UPDATE bym.save SET attackid = 77, attacks = ?::jsonb WHERE basesaveid = ?`, [JSON.stringify([claimed]), ownerMain]);
        const change = (save: Save) => {
          save.buildingdata = { ...save.buildingdata, "9": { id: 9, t: 20, X: 900, Y: 900, l: 1 } } as never;
        };
        await expect(onPlannerYard(user, {}, change)).rejects.toMatchObject({ name: "ClientSafeError" });
      });
      expect((await rowOf(ownerMain)).buildingdata).toEqual(kept);
    }
  });

  test("two writes that each set a part of a yard's timers never leave a clock of neither (finding 7)", async () => {
    switches("store");
    await put(outpostId, now(), { ...CORE, ...tower(7, { cU: HOUR }) });
    const mine = orm.em.fork();
    const theirs = orm.em.fork();
    const a = await mine.findOneOrFail(Save, { basesaveid: outpostId });
    const b = await theirs.findOneOrFail(Save, { basesaveid: outpostId });
    // Only the buildings, by one; only the second they count from, by the other.
    a.buildingdata = { ...a.buildingdata, ...tower(8, { cU: 2 * HOUR }) } as never;
    b.savetime = Number(b.savetime) - 100;
    await theirs.flush();
    expect((await rowOf(outpostId)).yardclock).not.toBeNull();
    await mine.flush();
    expect((await rowOf(outpostId)).yardclock).toBeNull();
    // The next whole read stores it again, with nothing extra on it.
    const em = orm.em.fork();
    const save = await em.findOneOrFail(Save, { basesaveid: outpostId });
    save.savetime = Number(save.savetime) + 1;
    await em.flush();
    const row = await rowOf(outpostId);
    expect(row.yardclock).toEqual(storedClockOf({ ...row, savetime: Number(row.savetime) }, row.yardclock.w));
  });

  test("a yard never saved gets no clock (finding 8)", async () => {
    switches("store");
    await put(outpostId, 0, CORE);
    const em = orm.em.fork();
    const save = await em.findOneOrFail(Save, { basesaveid: outpostId });
    save.buildingdata = { ...CORE, ...tower(7, { cU: HOUR }) } as never;
    await em.flush();
    expect((await rowOf(outpostId)).yardclock).toBeNull();
  });

  describe("opening the main yard finishes what ended on the outposts (step 6)", () => {
    const openMain = () => request(async (em) => (await tellAway(await userOf(em, OWNER), [])).completed as OutpostJob[]);
    const settledClock = () => request(async (em) => {
      // As the game writes it: the row's own write stores its clock.
      const row = await em.findOneOrFail(Save, { basesaveid: outpostId });
      row.savetime -= 1;
      await em.flush();
    });

    test("paid once, told with its place, and not again when the outpost is opened", async () => {
      switches("attacks", "store", "away");
      await put(outpostId, now() - 100, { ...CORE, ...tower(2, { cU: 40, cL: 400 }), ...tower(3, { cU: 4_000, cL: 4_000 }) });
      await settledClock();
      expect(await finishedUnseen(orm.em.fork() as never, OWNER, now())).toMatchObject([
        { baseid: OUTPOST, type: "outpost", events: [{ kind: "upgrade", id: 2, level: 2 }] },
      ]);
      const before = await points(ownerMain);
      const told = await openMain();
      expect(told).toMatchObject([{ kind: "upgrade", id: "2", t: 20, detail: { level: 2 } }]);
      expect(told[0]!.detail.outpost).toHaveLength(2);
      const paid = await points(ownerMain);
      expect(paid).toBeGreaterThan(before);
      const row = await rowOf(outpostId);
      expect(row.buildingdata["2"].l).toBe(2);
      expect(row.buildingdata["3"].cU).toBeGreaterThan(3_000);

      expect(await openMain()).toEqual([]);
      expect(await open(OWNER)).toEqual([]);
      expect(await points(ownerMain)).toBe(paid);
      expect(await finishedUnseen(orm.em.fork() as never, OWNER, now())).toEqual([]);
    });

    test("two loads at once pay once", async () => {
      switches("attacks", "store", "away");
      await put(outpostId, now() - 100, { ...CORE, ...tower(2, { cU: 40, cL: 400 }) });
      await settledClock();
      const told = await Promise.all([openMain(), openMain()]);
      expect(told.flat()).toHaveLength(1);
    });

    test("one settled and given a new job while the load waited for it: the row never goes back, and the job loses nothing (review 2, no. 4)", async () => {
      switches("attacks", "store", "away");
      await put(outpostId, now() - 100, { ...CORE, ...tower(2, { cU: 40, cL: 400 }) });
      await settledClock();
      let holding = () => {};
      const held = new Promise<void>((resolve) => (holding = resolve));
      let at = 0;
      const other = orm.em.fork().transactional(async (tx) => {
        await tx.execute(`SELECT 1 FROM bym.save WHERE basesaveid = ? FOR UPDATE`, [outpostId]);
        holding();
        await Bun.sleep(2_100);
        at = now();
        await tx.execute(`UPDATE bym.save SET savetime = ?, buildingdata = ?::jsonb WHERE basesaveid = ?`, [
          at,
          JSON.stringify({ ...CORE, ...tower(2, { l: 2, cU: 1_000, cL: 1_000 }) }),
          outpostId,
        ]);
      });
      await held;
      const [told] = await Promise.all([openMain(), other]);
      expect(told).toEqual([]);
      const row = await rowOf(outpostId);
      expect(Number(row.savetime)).toBeGreaterThanOrEqual(at);
      expect(Number(row.savetime) + row.buildingdata["2"].cU).toBe(at + 1_000);
    });

    test("a notice that cannot be written leaves the jobs and the attacks for the next load, which tells each once (review 2, no. 9)", async () => {
      switches("attacks", "store", "away");
      await put(outpostId, now() - 100, { ...CORE, ...tower(2, { cU: 40, cL: 400 }) });
      await settledClock();
      await attacked();
      const before = await points(ownerMain);
      await failing("notification", "AFTER INSERT", `NEW.userid = ${OWNER}`, async () => expect(await openMain()).toEqual([]));
      expect(await points(ownerMain)).toBe(before);
      expect((await rowOf(outpostId)).buildingdata["2"].cU).toBe(40);
      expect((await openMain()).map((job) => job.kind as string)).toEqual(["upgrade", "outpostAttacked"]);
      expect(await points(ownerMain)).toBeGreaterThan(before);
      expect(await openMain()).toEqual([]);
      const rows = await sql(`SELECT jobs FROM bym.notification WHERE userid = ?`, [OWNER]);
      expect(rows).toHaveLength(1);
    });

    test("so does one an attack or a takeover would write: nothing of it happens, and tried again it is told once (review 2, no. 9)", async () => {
      await put(outpostId, now() - HOUR, { ...CORE, ...tower(7, { cU: 60 }) });
      await failing("notification", "AFTER INSERT", `NEW.userid = ${OWNER}`, async () => {
        await expect(attack()).rejects.toThrow();
      });
      expect((await rowOf(outpostId)).attackid).toBe(0);
      expect(await points(ownerMain)).toBe(0);
      await attack();
      expect(await points(ownerMain)).toBeGreaterThan(0);
      expect(await bells(OWNER)).toBe(1);
    });

    test("two loads at once tell an attack once, whatever is switched on (review 2, no. 10)", async () => {
      switches();
      for (let round = 0; round < 10; round++) {
        await sql(`DELETE FROM bym.notification WHERE userid = ?`, [OWNER]);
        await attacked();
        const told = await Promise.all([openMain(), openMain(), openMain()]);
        expect(told.flat()).toHaveLength(1);
        expect(await sql(`SELECT id FROM bym.notification WHERE userid = ?`, [OWNER])).toHaveLength(1);
      }
    });

    test("an outpost under attack is left for later, and off is off", async () => {
      switches("attacks", "store", "away");
      await put(outpostId, now() - 100, { ...CORE, ...tower(2, { cU: 140, cL: 400 }) });
      await settledClock();
      await attack();
      expect(await openMain()).toEqual([]);
      switches("attacks", "store");
      expect(await openMain()).toEqual([]);
    });
  });

  describe("a first count of the achievements beside an outpost nobody opened (finding 6)", () => {
    const BUILT = 3;
    const blocks = Object.fromEntries([11, 12, 13].map((id) => [id, { id, t: 17, X: id * 40, Y: 0, l: 1, cB: 60, cL: 60 }]));
    const counted = async () => (await rowOf(ownerMain)).achievements?.s?.blocksbuilt;
    /** The main yard is opened: the count is made, the outpost's Blocks still unpaid. */
    const countFirst = () =>
      request(async (em) =>
        em.transactional(async (tx) => {
          const { main } = await lockOwnYard(tx, await userOf(tx as EntityManager, OWNER));
          await recordAchievements(tx, main, now());
        })
      );
    const ways: Record<string, () => Promise<unknown>> = {
      opened: () => open(OWNER),
      "finished from the main yard": () => request(async (em) => tellAway(await userOf(em, OWNER), [])),
      attacked: () => attack(),
      "taken over": async () => {
        await sql(`UPDATE bym.save SET damage = 95 WHERE basesaveid = ?`, [outpostId]);
        await grantChance();
        await takeOver();
      },
      "left behind": () =>
        request(async (em) => randomMove({ authUser: await userOf(em, OWNER), request: { body: {} } } as any, (async () => {}) as never)),
    };
    for (const [way, settle] of Object.entries(ways))
      for (const first of [true, false])
        test(`${way}, ${first ? "after" : "as"} the first count: each Block counts once`, async () => {
          switches("attacks", "store", "visits", "away");
          await sql(`UPDATE bym.save SET achievements = NULL WHERE basesaveid = ?`, [ownerMain]);
          await put(outpostId, now() - HOUR, { ...CORE, ...blocks });
          await request(async (em) => {
            (await em.findOneOrFail(Save, { basesaveid: outpostId })).savetime -= 1;
            await em.flush();
          });
          if (first) await countFirst();
          await settle();
          expect(await counted()).toBe(BUILT);
        });
  });
});
