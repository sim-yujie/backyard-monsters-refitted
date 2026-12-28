import { afterAll, beforeAll, beforeEach, describe, expect, mock, test } from "bun:test";
import { type EntityManager, MikroORM } from "@mikro-orm/postgresql";
import type { Context } from "koa";

import ormConfig from "../../../mikro-orm.config.js";
import { User } from "../../../database/models/user.model.js";
import { memoryRedis } from "../../../testing/memoryRedis.js";

/**
 * An attack's result landing, against a real Postgres (audit 2026-10-29, P1
 * and P2): the save that ends it, and the finaliser landing an abandoned one
 * from its checkpoint. Either lands in one transaction with the attack
 * closed, so a failure part-way lands nothing and the next try pays once; and
 * on the rows as they stand when it writes, under their lock, so a change
 * made to them while the battle was replayed is kept.
 *
 * Opt-in: runs only when SAVE_TEST_DB names a throwaway database with the
 * `bym` schema and migrations applied, and refuses the shared `bym`. Its
 * players are `zz_ls_*`, user ids 994_100 and up.
 */
const dbName = process.env.SAVE_TEST_DB;

const redis = { ...memoryRedis(), sadd: async () => 1, srem: async () => 0, smembers: async () => [] as string[] };
const postgres = { em: null as unknown, orm: null as unknown };
mock.module("../../../server.js", () => ({ postgres, redis }));

mock.module("../../../scripts/anticheat/anticheat.js", () => ({
  initAnticheat: async () => {},
  validateSave: async () => {},
}));

/** Runs while the server replays the battle, between its read of the rows and its write. */
let duringReplay: (() => Promise<void>) | null = null;
let replayTimesOut = false;
const REAL_RUNNER = "../../../services/base/combat/replayRunner.ts?real";
const realRunner = (await import(REAL_RUNNER)) as typeof import("../../../services/base/combat/replayRunner.js");
mock.module("../../../services/base/combat/replayRunner.js", () => ({
  ...realRunner,
  replayAbandonedInWorker: async (...args: Parameters<typeof realRunner.replayAbandonedInWorker>) => {
    if (replayTimesOut) throw new realRunner.ReplayTimeoutError(5_000);
    const outcome = await realRunner.replayAbandonedInWorker(...args);
    if (duringReplay) await duringReplay();
    return outcome;
  },
}));

/**
 * A step after the loot is worked out and before the attack is closed fails,
 * as a database blip would: after flushing, as the real notice does
 * (`writeOutpostNotice`), so whatever is pending is written first.
 */
let noticeFails = false;
const REAL_NOTICES = "../../../services/maproom/v2/outpostNotices.ts?real";
const realNotices = (await import(REAL_NOTICES)) as typeof import("../../../services/maproom/v2/outpostNotices.js");
mock.module("../../../services/maproom/v2/outpostNotices.js", () => ({
  ...realNotices,
  noticeOutpostAttack: async (...args: Parameters<typeof realNotices.noticeOutpostAttack>) => {
    if (noticeFails) {
      await args[0].flush();
      throw new Error("connection reset");
    }
    return realNotices.noticeOutpostAttack(...args);
  },
}));

const { baseSave } = await import("./baseSave.js");
const { saveReplays } = await import("../../../services/base/combat/sharedReplay.js");
const { startAttackSession } = await import("../../../services/base/attackSessionStore.js");
const { readCheckpoint, storeCheckpoint } = await import("../../../services/base/attackCheckpointStore.js");
const { landCheckpointedAttack } = await import("../../../services/base/finaliseAttack.js");
const { setRadioOn } = await import("../../../services/radio/state.js");
const { forgetSignals, signalsWaiting } = await import("../../../services/radio/signal.js");
const { combatConfig } = await import("../../../config/CombatConfig.js");
/** The save's figures are the client's own guess; the battle is the server's either way (C7). */
const MODE = combatConfig.mode;
const setMode = (mode: typeof MODE) => {
  (combatConfig as { mode: typeof MODE }).mode = mode;
};

const ATTACKER = 994_101;
const OWNER = 994_102;
const EVERYONE = [ATTACKER, OWNER];
const LIST = EVERYONE.join(",");
const ATTACK_ID = 4242;
const HOME = `${ATTACKER}00`;
const CAMP = "99410299";
/** An outpost of the attacker's, its row older than their main yard's, as one taken from another player can be. */
const OUTPOST = "99410105";

/** A small wild monster camp, so the replay is quick (as `baseSave.attack.test.ts`). */
const YARD = {
  "0": { id: 0, t: 14, l: 1, X: 0, Y: 0 },
  "1": { id: 1, t: 20, l: 1, X: 200, Y: 200 },
};
const LOG = {
  v: 1,
  seed: 5,
  events: [{ kind: "fling", t: 80, x: 400, y: 400, r: 200, monsters: { C4: 12 } }],
};
const ENTRY = { [HOME]: { C4: 12, C1: 4 } };
const CLAIM = { r1: 1e9, r2: 1e9, r3: 1e9, r4: 1e9 };
const START = { r1: 100, r2: 100, r3: 100, r4: 100 };
const CAMP_POOL = { r1: 5000, r2: 0, r3: 0, r4: 0 };

describe.skipIf(!dbName)("an attack's result landing, on a real database (audit P1, P2)", () => {
  let orm: MikroORM;
  let homeSaveId = 0;
  let campSaveId = 0;
  let outpostSaveId = 0;
  const em = () => orm.em.fork();
  const sql = <R = Record<string, any>>(query: string, params: unknown[] = []) => em().execute<R[]>(query, params);

  const rowOf = async (basesaveid: number) => {
    const [row] = await sql(`SELECT resources, attackid, damage, points FROM bym.save WHERE basesaveid = ?`, [basesaveid]);
    return row as { resources: Record<string, number>; attackid: number; damage: number; points: string };
  };
  const addTo = async (basesaveid: number, key: string, amount: number) => {
    const { resources } = await rowOf(basesaveid);
    await sql(`UPDATE bym.save SET resources = ? WHERE basesaveid = ?`, [
      JSON.stringify({ ...resources, [key]: Number(resources[key] ?? 0) + amount }),
      basesaveid,
    ]);
  };

  /** The final save of the attack, as the web client sends it: in a request context of its own. */
  const finalSave = async (more: Record<string, string> = {}) => {
    const context = em();
    postgres.em = context;
    const user = await context.findOneOrFail(User, { userid: ATTACKER });
    const ctx = {
      authUser: user,
      request: {
        body: {
          baseid: CAMP,
          basesaveid: String(campSaveId),
          attackid: String(ATTACK_ID),
          over: "1",
          attackloot: JSON.stringify(CLAIM),
          flinglog: JSON.stringify(LOG),
          ...more,
        },
      },
      ip: "127.0.0.1",
      path: "/base/save",
    } as unknown as Context;
    await baseSave(ctx, async () => {});
    return ctx.body as { lootcredited?: Record<string, number> };
  };

  /** The attack left without a save: its checkpoint, and the finaliser's pass over it. */
  const leaveAttack = () =>
    storeCheckpoint(campSaveId, {
      attackerid: ATTACKER,
      defenderid: OWNER,
      attackid: ATTACK_ID,
      startedat: Math.floor(Date.now() / 1000),
      at: Math.floor(Date.now() / 1000),
      tick: 3200,
      flinglog: LOG,
      sources: [HOME],
      entryHoused: ENTRY,
      defenderResources: CAMP_POOL,
    } as never);
  const finalise = () => {
    // The finaliser opens a context of its own on the global manager.
    postgres.em = orm.em;
    return landCheckpointedAttack(campSaveId, "test");
  };

  const reset = async () => {
    duringReplay = null;
    replayTimesOut = false;
    noticeFails = false;
    redis.clear();
    await sql(
      `UPDATE bym.save SET resources = ?, buildingdata = '{}', buildinghealthdata = '{}', monsters = NULL, champion = '[]',
              savetime = ?, attackid = 0, damage = 0, mapversion = 1, points = '0'
        WHERE basesaveid = ?`,
      [JSON.stringify(START), Math.floor(Date.now() / 1000), homeSaveId]
    );
    await sql(
      `UPDATE bym.save SET resources = ?, buildingdata = ?, buildinghealthdata = '{}', savetime = ?, attackid = ?, damage = 0,
              destroyed = 0, type = 'tribe', wmid = 11
        WHERE basesaveid = ?`,
      [JSON.stringify(CAMP_POOL), JSON.stringify(YARD), Math.floor(Date.now() / 1000), ATTACK_ID, campSaveId]
    );
    await startAttackSession(campSaveId, {
      attackerid: ATTACKER,
      attackid: ATTACK_ID,
      startedat: Math.floor(Date.now() / 1000),
      entryHoused: ENTRY,
      defenderResources: CAMP_POOL,
    } as never);
  };

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("SAVE_TEST_DB must be a throwaway database, not bym");
    setMode("log");
    orm = await MikroORM.init({ ...ormConfig, dbName, debug: false, pool: { min: 0, max: 6 } });
    postgres.orm = orm;
    for (const userid of EVERYONE) {
      const name = `zz_ls_${userid}`;
      await sql(
        `INSERT INTO bym."user" (userid, username, email, password, blocked_users) VALUES (?, ?, ?, 'x', '[]') ON CONFLICT DO NOTHING`,
        [userid, name, `${name}@test.invalid`]
      );
    }
    const insertSave = async (userid: number, baseid: string, type: string) => {
      const [existing] = await sql(`SELECT basesaveid FROM bym.save WHERE baseid = ?`, [baseid]);
      if (existing) return Number(existing.basesaveid);
      const [row] = await sql(
        `INSERT INTO bym.save (userid, saveuserid, baseid, type, points, basevalue, createtime, name, credits, attacks,
                               takeover_date, created_at, lastupdate_at)
         VALUES (?, ?, ?, ?, '0', '0', ?, 'yard', 0, '[]', now(), now(), now()) RETURNING basesaveid`,
        [userid, userid, baseid, type, Math.floor(Date.now() / 1000) - 86_400]
      );
      return Number(row!.basesaveid);
    };
    outpostSaveId = await insertSave(ATTACKER, OUTPOST, "outpost");
    homeSaveId = await insertSave(ATTACKER, HOME, "main");
    campSaveId = await insertSave(OWNER, CAMP, "tribe");
    await sql(`UPDATE bym."user" SET save_basesaveid = ? WHERE userid = ?`, [homeSaveId, ATTACKER]);
  });

  beforeEach(reset);

  afterAll(async () => {
    setMode(MODE);
    if (!orm) return;
    await sql(`UPDATE bym."user" SET save_basesaveid = NULL WHERE userid IN (${LIST})`);
    await sql(`DELETE FROM bym.save WHERE userid IN (${LIST})`);
    await sql(`DELETE FROM bym."user" WHERE userid IN (${LIST})`);
    await orm.close(true);
  });

  test("a save that fails after its loot is worked out lands nothing, and sent again it pays once (P1)", async () => {
    noticeFails = true;
    await expect(finalSave()).rejects.toThrow("connection reset");

    // Nothing of it landed: the attack is still open, and nobody was paid.
    expect((await rowOf(homeSaveId)).resources).toEqual(START);
    expect((await rowOf(homeSaveId)).points).toBe("0");
    const open = await rowOf(campSaveId);
    expect(open.attackid).toBe(ATTACK_ID);
    expect(open.resources).toEqual(CAMP_POOL);

    // The same save again (the page-close copy, or the client's retry) lands it, once.
    noticeFails = false;
    const answer = await finalSave();
    const credited = answer.lootcredited!;
    expect(credited.r1).toBeGreaterThan(0);
    expect((await rowOf(homeSaveId)).resources).toEqual({ ...START, r1: START.r1 + credited.r1 });
    // One point per resource looted, with the loot (patch 7.7.2).
    expect((await rowOf(homeSaveId)).points).toBe(String(credited.r1));
    const closed = await rowOf(campSaveId);
    expect(closed.attackid).toBe(0);
    expect(closed.resources.r1).toBeLessThan(CAMP_POOL.r1);

    // And once more: the attack has landed, so the copy is told it is saved
    // (patch 10.2, a late or repeated final save) and pays nothing more.
    const again = (await finalSave()) as { alreadysaved?: number; lootcredited?: Record<string, number> };
    expect(again.alreadysaved).toBe(1);
    expect(again.lootcredited).toEqual(credited);
    expect((await rowOf(homeSaveId)).resources).toEqual({ ...START, r1: START.r1 + credited.r1 });
    expect((await rowOf(homeSaveId)).points).toBe(String(credited.r1));
    expect((await rowOf(campSaveId)).resources).toEqual(closed.resources);
  });

  test("a change to either row while the battle is replayed is kept beside the loot (P2)", async () => {
    // A gift collected by the attacker, and something added to the camp, both
    // written by other requests after this save read the rows.
    duringReplay = async () => {
      await addTo(homeSaveId, "r2", 777);
      await addTo(campSaveId, "r3", 55);
    };

    const answer = await finalSave();
    const credited = answer.lootcredited!;
    expect(credited.r1).toBeGreaterThan(0);

    expect((await rowOf(homeSaveId)).resources).toEqual({ ...START, r1: START.r1 + credited.r1, r2: START.r2 + 777 });
    const camp = await rowOf(campSaveId);
    expect(camp.attackid).toBe(0);
    expect(camp.resources.r3).toBe(55);
    expect(camp.resources.r1).toBeLessThan(CAMP_POOL.r1);
  });

  test("a finaliser pass that fails after its loot is worked out lands nothing, and the next pays once (P1)", async () => {
    await leaveAttack();
    noticeFails = true;
    await expect(finalise()).rejects.toThrow("connection reset");

    // Nothing landed, and the checkpoint is kept for the next pass.
    expect((await rowOf(homeSaveId)).resources).toEqual(START);
    expect((await rowOf(homeSaveId)).points).toBe("0");
    const open = await rowOf(campSaveId);
    expect(open.attackid).toBe(ATTACK_ID);
    expect(open.resources).toEqual(CAMP_POOL);
    expect(await readCheckpoint(campSaveId)).not.toBeNull();

    noticeFails = false;
    const landed = await finalise();
    expect(landed.status).toBe("finalised");
    const credited = landed.landed!.credited;
    expect(credited.r1).toBeGreaterThan(0);
    expect((await rowOf(homeSaveId)).resources).toEqual({ ...START, r1: START.r1 + credited.r1 });
    expect((await rowOf(homeSaveId)).points).toBe(String(credited.r1));
    const closed = await rowOf(campSaveId);
    expect(closed.attackid).toBe(0);
    expect(closed.resources.r1).toBeLessThan(CAMP_POOL.r1);

    // A third pass finds nothing to land.
    expect((await finalise()).status).toBe("none");
    expect((await rowOf(homeSaveId)).resources).toEqual({ ...START, r1: START.r1 + credited.r1 });
    expect((await rowOf(homeSaveId)).points).toBe(String(credited.r1));
  });

  test("a save whose replay is put off lands its own battle, not the last checkpoint's, once (28 Dec 2026)", async () => {
    // What the finished battle is worth, saved the ordinary way.
    const tick = "3200";
    const whole = (await finalSave({ tick })).lootcredited!;
    const { damage } = await rowOf(campSaveId);
    expect(whole.r1).toBeGreaterThan(0);

    await reset();
    // Forty seconds in: the last checkpoint stands at its fling, the battle was fought to its end.
    const startedat = Math.floor(Date.now() / 1000) - 40;
    const facts = { attackerid: ATTACKER, attackid: ATTACK_ID, startedat, entryHoused: ENTRY, defenderResources: CAMP_POOL };
    await startAttackSession(campSaveId, facts as never);
    await storeCheckpoint(campSaveId, { ...facts, defenderid: OWNER, at: startedat, tick: 100, flinglog: LOG, sources: [HOME] } as never);
    // The first save's battle, kept for a copy of it, would answer this one.
    saveReplays.clear();
    replayTimesOut = true;
    await expect(finalSave({ tick })).rejects.toMatchObject({ data: { reason: "replayTimeout" } });
    expect((await rowOf(homeSaveId)).resources).toEqual(START);
    expect((await rowOf(campSaveId)).attackid).toBe(ATTACK_ID);

    replayTimesOut = false;
    const landed = await finalise();
    expect(landed.status).toBe("finalised");
    expect(landed.landed!.credited).toEqual(whole as never);
    expect((await rowOf(campSaveId)).damage).toBe(damage);

    // The page's save sent again: saved, and nothing more is paid.
    expect(await finalSave({ tick })).toMatchObject({ alreadysaved: 1, lootcredited: whole, landedbattle: { saved: 1 } });
    expect((await rowOf(homeSaveId)).resources).toEqual({ ...START, r1: START.r1 + whole.r1! });
  });

  test("an attack its save landed gives its loot points once, whatever the finaliser finds after (patch 7.7.2)", async () => {
    // Left with a checkpoint, then the page-close save lands it after all.
    await leaveAttack();
    const credited = (await finalSave()).lootcredited!;
    expect(credited.r1).toBeGreaterThan(0);
    expect((await rowOf(homeSaveId)).points).toBe(String(credited.r1));

    // The finaliser's pass over the checkpoint lands nothing more.
    expect((await finalise()).status).not.toBe("finalised");
    expect((await rowOf(homeSaveId)).points).toBe(String(credited.r1));
    expect((await rowOf(homeSaveId)).resources).toEqual({ ...START, r1: START.r1 + credited.r1 });
  });

  test("a change to either row while the finaliser replays the battle is kept beside the loot (P2)", async () => {
    await leaveAttack();
    duringReplay = async () => {
      await addTo(homeSaveId, "r2", 777);
      await addTo(campSaveId, "r3", 55);
    };

    const landed = await finalise();
    expect(landed.status).toBe("finalised");
    const credited = landed.landed!.credited;
    expect(credited.r1).toBeGreaterThan(0);

    expect((await rowOf(homeSaveId)).resources).toEqual({ ...START, r1: START.r1 + credited.r1, r2: START.r2 + 777 });
    const camp = await rowOf(campSaveId);
    expect(camp.attackid).toBe(0);
    expect(camp.resources.r3).toBe(55);
  });

  test("a landing spends an outpost's monsters while its owner uses that outpost: neither deadlocks (review 2, no. 2)", async () => {
    expect(outpostSaveId).toBeLessThan(homeSaveId);
    const housed = { housed: { C4: 12 }, saved: Math.floor(Date.now() / 1000) };
    for (const land of ["finaliser", "save"] as const) {
      await reset();
      await sql(`UPDATE bym.save SET monsters = ?::jsonb WHERE basesaveid = ?`, [JSON.stringify(housed), outpostSaveId]);
      const entryHoused = { [OUTPOST]: { C4: 12 } };
      const attack = { attackerid: ATTACKER, attackid: ATTACK_ID, startedat: Math.floor(Date.now() / 1000), entryHoused, defenderResources: CAMP_POOL };
      await startAttackSession(campSaveId, attack as never);
      if (land === "finaliser")
        await storeCheckpoint(campSaveId, { ...attack, defenderid: OWNER, at: attack.startedat, tick: 3200, flinglog: LOG, sources: [OUTPOST] } as never);

      let holding = () => {};
      const held = new Promise<void>((resolve) => (holding = resolve));
      // A yard action on the outpost: it, then the main yard, in the one order.
      const action = orm.em.fork().transactional(async (tx) => {
        await tx.execute(`SELECT 1 FROM bym.save WHERE basesaveid = ? FOR UPDATE`, [outpostSaveId]);
        holding();
        await Bun.sleep(1_500);
        await tx.execute(`SELECT 1 FROM bym.save WHERE basesaveid = ? FOR UPDATE`, [homeSaveId]);
        await tx.execute(`UPDATE bym.save SET flinger = 3 WHERE basesaveid = ?`, [outpostSaveId]);
      });
      await held;
      const [acted, landed] = await Promise.allSettled([action, land === "finaliser" ? finalise() : finalSave({ monsterupdate: JSON.stringify([{ baseid: OUTPOST, m: { housed: {} } }]) })]);
      expect([acted.status, landed.status], `${land}: ${(landed as PromiseRejectedResult).reason}`).toEqual(["fulfilled", "fulfilled"]);
      expect((await rowOf(campSaveId)).attackid).toBe(0);
      const [source] = await sql(`SELECT monsters, flinger FROM bym.save WHERE basesaveid = ?`, [outpostSaveId]);
      expect(source!.monsters.housed.C4 ?? 0, land).toBe(0);
      expect(source!.flinger, land).toBe(3);
    }
  }, 30_000);

  test("an outpost used while the battle is replayed keeps its Hatchery's second: nothing hatches twice (review 3, no. 1)", async () => {
    const second = () => Math.floor(Date.now() / 1000);
    for (const land of ["finaliser", "save"] as const) {
      await reset();
      const entryHoused = { [OUTPOST]: { C4: 12 } };
      const buildings = { "1": { id: 1, t: 15, X: 0, Y: 0, l: 5 }, "7": { id: 7, t: 13, X: 200, Y: 0, l: 3 } };
      const queue = (saved: number, left: number) => ({ housed: { C4: 12 }, h: [["C1", left, [["C1", 20, 1]]]], hid: [7], hstage: [1], hcc: [], saved });
      const write = (monsters: object) =>
        sql(`UPDATE bym.save SET monsters = ?::jsonb, buildingdata = ?::jsonb, buildinghealthdata = '{}', savetime = ? WHERE basesaveid = ?`, [
          JSON.stringify(monsters), JSON.stringify(buildings), second(), outpostSaveId,
        ]);
      await write(queue(second(), 5_000));
      const attack = { attackerid: ATTACKER, attackid: ATTACK_ID, startedat: second(), entryHoused, defenderResources: CAMP_POOL };
      await startAttackSession(campSaveId, attack as never);
      if (land === "finaliser")
        await storeCheckpoint(campSaveId, { ...attack, defenderid: OWNER, at: attack.startedat, tick: 3200, flinglog: LOG, sources: [OUTPOST] } as never);
      let used = 0;
      // The owner opens the outpost, seconds into the replay.
      duringReplay = async () => {
        duringReplay = null;
        await Bun.sleep(2_100);
        used = second();
        await write(queue(used, 4_998));
      };
      await (land === "finaliser" ? finalise() : finalSave({ monsterupdate: JSON.stringify([{ baseid: OUTPOST, m: { housed: {} } }]) }));
      expect((await rowOf(campSaveId)).attackid).toBe(0);
      const [source] = await sql(`SELECT monsters FROM bym.save WHERE basesaveid = ?`, [outpostSaveId]);
      expect(source!.monsters.housed.C4 ?? 0, land).toBe(0);
      expect(used, land).toBeGreaterThan(0);
      expect(Number(source!.monsters.saved), land).toBeGreaterThanOrEqual(used);
    }
  }, 30_000);

  /**
   * The finaliser called inside a transaction that already holds the
   * attacker's row, as a bot's revenge lands inside the bot sweep's job
   * (`sweep.ts`, `revengeRun.ts`): the landing nests in it rather than
   * waiting on it, and leaves it the caller's. One that waits on the caller's
   * lock would wait for ever: it fails instead, and the rollback frees it.
   */
  const inCallersTransaction = (work: (tx: EntityManager) => Promise<void>) =>
    orm.em.fork().transactional(async (tx) => {
      await tx.execute(`SELECT 1 FROM bym.save WHERE basesaveid = ? FOR UPDATE`, [homeSaveId]);
      let timer: ReturnType<typeof setTimeout> | undefined;
      const stuck = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("the landing waited on its caller's lock")), 10_000);
      });
      try {
        await Promise.race([work(tx), stuck]);
      } finally {
        clearTimeout(timer);
      }
    });

  test("a finaliser landing inside a caller's transaction nests in it, and rolls back with it", async () => {
    await leaveAttack();
    await expect(
      inCallersTransaction(async (tx) => {
        const landed = await finalise();
        expect(landed.status).toBe("finalised");
        expect(landed.landed!.credited.r1).toBeGreaterThan(0);
        // Still the caller's transaction after the landing's commit.
        await tx.execute(`UPDATE bym.save SET damage = 7 WHERE basesaveid = ?`, [homeSaveId]);
        throw new Error("the job failed");
      })
    ).rejects.toThrow("the job failed");

    // The caller's write and the landing went with its rollback.
    const home = await rowOf(homeSaveId);
    expect(home.resources).toEqual(START);
    expect(home.damage).toBe(0);
    expect((await rowOf(campSaveId)).attackid).toBe(ATTACK_ID);
  }, 30_000);

  test("a finaliser landing that fails inside a caller's transaction rolls back only itself", async () => {
    await leaveAttack();
    noticeFails = true;
    await inCallersTransaction(async (tx) => {
      await expect(finalise()).rejects.toThrow("connection reset");
      await tx.execute(`UPDATE bym.save SET damage = 7 WHERE basesaveid = ?`, [homeSaveId]);
    });

    // Nothing of the attack landed; the caller's own write committed.
    const home = await rowOf(homeSaveId);
    expect(home.resources).toEqual(START);
    expect(home.damage).toBe(7);
    const open = await rowOf(campSaveId);
    expect(open.attackid).toBe(ATTACK_ID);
    expect(open.resources).toEqual(CAMP_POOL);
    expect(await readCheckpoint(campSaveId)).not.toBeNull();

    // The next pass, on its own, pays once.
    noticeFails = false;
    const landed = await finalise();
    expect(landed.status).toBe("finalised");
    expect((await rowOf(homeSaveId)).resources).toEqual({ ...START, r1: START.r1 + landed.landed!.credited.r1 });
  }, 30_000);

  // The Radio Tower's alert is made from the notice after the commit (docs/design/radio-tower.md).
  for (const [how, land] of [
    ["its save", async () => (await finalSave()).lootcredited!],
    ["the finaliser", async () => (await finalise()).landed!.credited],
  ] as const) {
    test(`an outpost attack landed by ${how} lands once and at once, though the Radio Tower's tables are held or gone`, async () => {
      const notices = async () => Number((await sql(`SELECT count(*) AS n FROM bym.message WHERE targetid = ? AND messagetype = 'outpostattacked'`, [OWNER]))[0]!.n);
      setRadioOn(true);
      try {
        for (const trouble of ["held", "gone"] as const) {
          await reset();
          forgetSignals();
          await sql(`UPDATE bym.save SET type = 'outpost', wmid = 0 WHERE basesaveid = ?`, [campSaveId]);
          await leaveAttack();
          const before = await notices();
          let credited: Record<string, number> | undefined;
          if (trouble === "held") {
            await em().transactional(async (tx) => {
              await tx.execute(`LOCK TABLE bym.radio_tower, bym.radio_alert, bym.radio_noted IN ACCESS EXCLUSIVE MODE`);
              credited = await Promise.race([land(), Bun.sleep(3000).then(() => undefined)]);
            });
          } else {
            await sql(`ALTER TABLE bym.radio_alert RENAME TO radio_alert_gone`);
            try {
              credited = await land();
            } finally {
              await sql(`ALTER TABLE bym.radio_alert_gone RENAME TO radio_alert`);
            }
          }
          expect(credited).toBeDefined();
          const landed = await rowOf(campSaveId);
          expect(landed.attackid).toBe(0);
          expect(landed.damage).toBeGreaterThan(0);
          expect([(await notices()) - before, signalsWaiting()]).toEqual([1, 1]);
        }
      } finally {
        setRadioOn(false);
        forgetSignals();
        await sql(`DELETE FROM bym.message WHERE targetid = ?`, [OWNER]);
        await sql(`DELETE FROM bym.thread WHERE targetid = ?`, [OWNER]);
      }
    }, 20_000);
  }
});
