import { afterAll, beforeAll, beforeEach, describe, expect, mock, test } from "bun:test";
import { type EntityManager, MikroORM } from "@mikro-orm/postgresql";
import type { Context } from "koa";

import ormConfig from "../../../mikro-orm.config.js";
import { User } from "../../../database/models/user.model.js";
import { memoryRedis } from "../../../testing/memoryRedis.js";

/**
 * Loot out of a main yard's producers, against a real Postgres (owner, 22 Dec
 * 2026: `defenderLoss.ts`): it leaves the producers and not the bank, once,
 * whether the attack's own save or the finaliser lands it, and beside the
 * defender collecting them.
 *
 * Opt-in as `baseSave.landing.db.test.ts` is, by the same SAVE_TEST_DB. Its
 * players are `zz_pl_*`, user ids 994_301 and 994_302.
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
const REAL_RUNNER = "../../../services/base/combat/replayRunner.ts?real";
const realRunner = (await import(REAL_RUNNER)) as typeof import("../../../services/base/combat/replayRunner.js");
mock.module("../../../services/base/combat/replayRunner.js", () => ({
  ...realRunner,
  replayAbandonedInWorker: async (...args: Parameters<typeof realRunner.replayAbandonedInWorker>) => {
    const outcome = await realRunner.replayAbandonedInWorker(...args);
    if (duringReplay) await duringReplay();
    return outcome;
  },
}));

const { baseSave } = await import("./baseSave.js");
const { startAttackSession } = await import("../../../services/base/attackSessionStore.js");
const { storeCheckpoint } = await import("../../../services/base/attackCheckpointStore.js");
const { landCheckpointedAttack } = await import("../../../services/base/finaliseAttack.js");
const { runYardAction } = await import("../../yard/yardAction.js");
const { yardBankAction } = await import("../../yard/bank.js");
const { combatConfig } = await import("../../../config/CombatConfig.js");
/** The save's figures are the client's own guess; the battle is the server's either way (C7). */
const MODE = combatConfig.mode;
const setMode = (mode: typeof MODE) => {
  (combatConfig as { mode: typeof MODE }).mode = mode;
};

const ATTACKER = 994_301;
const OWNER = 994_302;
const EVERYONE = [ATTACKER, OWNER];
const LIST = EVERYONE.join(",");
const HOME = `${ATTACKER}00`;
const YARD_ID = `${OWNER}00`;

/** A Town Hall and one full producer of each resource beside the drop. */
const HELD = 700;
const YARD = {
  "0": { id: 0, t: 14, l: 1, X: 0, Y: 0 },
  "1": { id: 1, t: 1, l: 1, X: 200, Y: 200, st: HELD, pr: 0 },
  "2": { id: 2, t: 2, l: 1, X: 200, Y: 100, st: HELD, pr: 0 },
  "3": { id: 3, t: 3, l: 1, X: 100, Y: 200, st: HELD, pr: 0 },
  "4": { id: 4, t: 4, l: 1, X: 100, Y: 300, st: HELD, pr: 0 },
};
const LOG = { v: 1, seed: 5, events: [{ kind: "fling", t: 80, x: 400, y: 400, r: 200, monsters: { C4: 12 } }] };
const ENTRY = { [HOME]: { C4: 12, C1: 4 } };
const CLAIM = { r1: 1e9, r2: 1e9, r3: 1e9, r4: 1e9 };
const LOSS = { r1: -1e9, r2: -1e9, r3: -1e9, r4: -1e9 };
const KEYS = ["r1", "r2", "r3", "r4"] as const;
type Amounts = Record<(typeof KEYS)[number], number>;
const each = (amount: number): Amounts => ({ r1: amount, r2: amount, r3: amount, r4: amount });
const sum = (amounts: Amounts): number => KEYS.reduce((total, key) => total + amounts[key], 0);

describe.skipIf(!dbName)("loot out of a main yard's producers, on a real database", () => {
  let orm: MikroORM;
  let homeSaveId = 0;
  let yardSaveId = 0;
  let attackid = 4300;
  const em = () => orm.em.fork();
  const sql = <R = Record<string, any>>(query: string, params: unknown[] = []) => em().execute<R[]>(query, params);
  const now = () => Math.floor(Date.now() / 1000);

  const bankOf = async (basesaveid: number): Promise<Amounts> => {
    const [row] = await sql(`SELECT resources FROM bym.save WHERE basesaveid = ?`, [basesaveid]);
    return Object.fromEntries(KEYS.map((key) => [key, Number(row!.resources[key] ?? 0)])) as Amounts;
  };
  const heldNow = async (): Promise<Amounts> => {
    const [row] = await sql(`SELECT buildingdata FROM bym.save WHERE basesaveid = ?`, [yardSaveId]);
    return Object.fromEntries(KEYS.map((key, at) => [key, Number(row!.buildingdata[String(at + 1)].st)])) as Amounts;
  };

  /** The next attack on the yard as it stands, whole again and its bank as it is. */
  const startAttack = async (startedat = now()) => {
    attackid += 1;
    await sql(
      `UPDATE bym.save SET attackid = ?, attacks = ?, buildinghealthdata = '{}', damage = 0, protected = 0, savetime = ? WHERE basesaveid = ?`,
      [attackid, JSON.stringify([{ name: "zz", starttime: startedat }]), now(), yardSaveId]
    );
    await startAttackSession(yardSaveId, {
      attackerid: ATTACKER,
      attackid,
      startedat,
      entryHoused: ENTRY,
      defenderResources: await bankOf(yardSaveId),
    } as never);
  };

  /**
   * The final save of the attack, as the web client sends it. By tick 450 the
   * battle has emptied the Twig Snapper alone; by 3,200 the yard has fallen.
   */
  const finalSave = async (tick = 450) => {
    const context = em();
    postgres.em = context;
    const user = await context.findOneOrFail(User, { userid: ATTACKER });
    const ctx = {
      authUser: user,
      request: {
        body: {
          baseid: YARD_ID,
          basesaveid: String(yardSaveId),
          attackid: String(attackid),
          over: "1",
          tick: String(tick),
          attackloot: JSON.stringify(CLAIM),
          resources: JSON.stringify(LOSS),
          flinglog: JSON.stringify(LOG),
        },
      },
      ip: "127.0.0.1",
      path: "/base/save",
    } as unknown as Context;
    await baseSave(ctx, async () => {});
    return ctx.body as { lootcredited: Amounts; alreadysaved?: number };
  };

  /** The attack left without a save, and the finaliser's pass over its checkpoint. */
  const leaveAttack = async (startedat = now()) =>
    storeCheckpoint(yardSaveId, {
      attackerid: ATTACKER,
      defenderid: OWNER,
      attackid,
      startedat,
      at: now(),
      tick: 3200,
      flinglog: LOG,
      sources: [HOME],
      entryHoused: ENTRY,
      defenderResources: await bankOf(yardSaveId),
    } as never);
  const finalise = () => {
    postgres.em = orm.em;
    return landCheckpointedAttack(yardSaveId, "test");
  };

  /** The defender's Collect all, through the real route's wrapper. */
  const collectAll = async () => {
    const context = em();
    const user = await context.findOneOrFail(User, { userid: OWNER }, { populate: ["save"] });
    return runYardAction(context as EntityManager as never, user, yardBankAction, { all: "1" });
  };

  const reset = async (bank: number) => {
    duringReplay = null;
    redis.clear();
    await sql(
      `UPDATE bym.save SET resources = ?, buildingdata = '{}', buildinghealthdata = '{}', monsters = NULL, champion = '[]',
              savetime = ?, attackid = 0, damage = 0, mapversion = 1, points = '0' WHERE basesaveid = ?`,
      [JSON.stringify(each(0)), now(), homeSaveId]
    );
    await sql(
      `UPDATE bym.save SET resources = ?, buildingdata = ?, mapversion = 1, champion = '[]', points = '0', tutorialstage = 205
        WHERE basesaveid = ?`,
      [JSON.stringify(each(bank)), JSON.stringify(YARD), yardSaveId]
    );
    await startAttack();
  };

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("SAVE_TEST_DB must be a throwaway database, not bym");
    setMode("log");
    orm = await MikroORM.init({ ...ormConfig, dbName, debug: false, pool: { min: 0, max: 6 } });
    postgres.orm = orm;
    postgres.em = orm.em;
    for (const userid of EVERYONE) {
      const name = `zz_pl_${userid}`;
      await sql(
        `INSERT INTO bym."user" (userid, username, email, password, blocked_users) VALUES (?, ?, ?, 'x', '[]') ON CONFLICT DO NOTHING`,
        [userid, name, `${name}@test.invalid`]
      );
      const baseid = `${userid}00`;
      const [existing] = await sql(`SELECT basesaveid FROM bym.save WHERE baseid = ?`, [baseid]);
      const [row] = existing
        ? [existing]
        : await sql(
            `INSERT INTO bym.save (userid, saveuserid, baseid, type, points, basevalue, createtime, name, credits, attacks,
                                   takeover_date, created_at, lastupdate_at)
             VALUES (?, ?, ?, 'main', '0', '0', ?, 'yard', 0, '[]', now(), now(), now()) RETURNING basesaveid`,
            [userid, userid, baseid, now() - 86_400]
          );
      const id = Number(row!.basesaveid);
      if (userid === ATTACKER) homeSaveId = id;
      else yardSaveId = id;
      await sql(`UPDATE bym."user" SET save_basesaveid = ? WHERE userid = ?`, [id, userid]);
    }
  });

  beforeEach(() => reset(0));

  afterAll(async () => {
    setMode(MODE);
    if (!orm) return;
    await sql(`UPDATE bym."user" SET save_basesaveid = NULL WHERE userid IN (${LIST})`);
    await sql(`DELETE FROM bym.save WHERE userid IN (${LIST})`);
    await sql(`DELETE FROM bym."user" WHERE userid IN (${LIST})`);
    await orm.close(true);
  });

  test("an empty bank: the attacker is paid exactly what left the producers, and a second attack finds only the rest", async () => {
    const first = (await finalSave()).lootcredited;
    expect(sum(first)).toBeGreaterThan(0);
    const left = await heldNow();
    expect(left).toEqual(Object.fromEntries(KEYS.map((key) => [key, HELD - first[key]])) as Amounts);
    expect(await bankOf(yardSaveId)).toEqual(each(0));

    expect(sum(left)).toBeGreaterThan(0);

    await startAttack();
    const second = (await finalSave(3_200)).lootcredited;
    expect(sum(second)).toBeGreaterThan(0);
    expect(await heldNow()).toEqual(Object.fromEntries(KEYS.map((key) => [key, left[key] - second[key]])) as Amounts);
    expect(await bankOf(homeSaveId)).toEqual(
      Object.fromEntries(KEYS.map((key) => [key, first[key] + second[key]])) as Amounts
    );
    for (const key of KEYS) expect(first[key] + second[key]).toBeLessThanOrEqual(HELD);
  });

  for (const [name, bank] of [["a full", 9_000], ["a part-full", 60]] as const) {
    test(`${name} bank pays only for what did not come out of the producers`, async () => {
      await reset(bank);
      const { lootcredited } = await finalSave(3_200);
      const held = await heldNow();
      const kept = await bankOf(yardSaveId);
      // The yard fell: every producer was emptied, and the Town Hall gave a share of the bank.
      expect(held).toEqual(each(0));
      expect(sum(kept)).toBeLessThan(4 * bank);
      for (const key of KEYS) {
        const fromProducer = HELD - held[key];
        const fromBank = bank - kept[key];
        // Storage hands the attacker at most what it gives up; a producer, all of it.
        expect(fromProducer + fromBank).toBeGreaterThanOrEqual(lootcredited[key]);
        expect(fromBank).toBeLessThanOrEqual(bank);
        expect(lootcredited[key]).toBeGreaterThanOrEqual(fromProducer);
      }
    });
  }

  test("an abandoned attack empties the producers too, once", async () => {
    await leaveAttack();
    const landed = await finalise();
    expect(landed.status).toBe("finalised");
    const { credited } = landed.landed!;
    expect(sum(credited)).toBeGreaterThan(0);
    const left = Object.fromEntries(KEYS.map((key) => [key, HELD - credited[key]])) as Amounts;
    expect(await heldNow()).toEqual(left);

    expect((await finalise()).status).toBe("none");
    expect(await heldNow()).toEqual(left);
    expect(await bankOf(homeSaveId)).toEqual(credited);
  });

  test("one the server could not land in its two minutes: the defender loses nothing, the monsters flung are spent once (owner, 28 Dec 2026)", async () => {
    const past = now() - 600;
    await reset(500);
    await sql(`UPDATE bym.save SET monsters = ? WHERE basesaveid = ?`, [JSON.stringify({ housed: { C4: 12, C1: 4 } }), homeSaveId]);
    await startAttack(past);
    await leaveAttack(past);
    const outcomes = [(await finalise()).status, (await finalise()).status];
    expect(outcomes).toEqual(["stale", "none"]);

    const [yard] = await sql(`SELECT attackid, damage, buildinghealthdata FROM bym.save WHERE basesaveid = ?`, [yardSaveId]);
    expect(yard).toEqual({ attackid: 0, damage: 0, buildinghealthdata: {} });
    expect(await heldNow()).toEqual(each(HELD));
    expect(await bankOf(yardSaveId)).toEqual(each(500));
    expect(await bankOf(homeSaveId)).toEqual(each(0));
    const [home] = await sql(`SELECT monsters FROM bym.save WHERE basesaveid = ?`, [homeSaveId]);
    expect(home!.monsters.housed).toEqual({ C4: 0, C1: 4 });
    // The page's own save, back too late, lands nothing and is told.
    const late = await finalSave(3_200);
    expect(late).toMatchObject({ alreadysaved: 1, landedbattle: { calledoff: 1, sent: 12, lost: 12 } });
    expect(await bankOf(yardSaveId)).toEqual(each(500));
    // The owner may use the yard again at once.
    expect((await collectAll()).status).toBe(200);
  });

  test("the same save sent twice, at once and again later, empties them once", async () => {
    const [one] = await Promise.allSettled([finalSave(), finalSave()]);
    const again = await finalSave();
    expect(again.alreadysaved).toBe(1);
    if (one.status === "fulfilled") expect(one.value.lootcredited).toEqual(again.lootcredited);
    expect(await heldNow()).toEqual(
      Object.fromEntries(KEYS.map((key) => [key, HELD - again.lootcredited[key]])) as Amounts
    );
    expect(await bankOf(homeSaveId)).toEqual(again.lootcredited);
  });

  test("the defender cannot collect during the attack, and collects only what is left after it", async () => {
    const during = await collectAll();
    expect(during.status).toBe(409);
    const { lootcredited } = await finalSave();
    expect(sum(lootcredited)).toBeGreaterThan(0);
    expect(sum(lootcredited)).toBeLessThan(4 * HELD);
    // Whole again, so Collect all takes every producer.
    await sql(`UPDATE bym.save SET buildinghealthdata = '{}' WHERE basesaveid = ?`, [yardSaveId]);
    const after = await collectAll();
    expect(after.status).toBe(200);
    expect(await bankOf(yardSaveId)).toEqual(
      Object.fromEntries(KEYS.map((key) => [key, HELD - lootcredited[key]])) as Amounts
    );
    expect(await heldNow()).toEqual(each(0));
  });

  test("collected between the battle and its landing (the window over): the bank pays, nothing is made or lost", async () => {
    // An attack whose window has closed no longer locks the yard; it has two minutes more to land.
    await startAttack(now() - 500);
    await leaveAttack(now() - 500);
    duringReplay = async () => {
      expect((await collectAll()).status).toBe(200);
      expect(await bankOf(yardSaveId)).toEqual(each(HELD));
      expect(await heldNow()).toEqual(each(0));
    };
    const { credited } = (await finalise()).landed!;
    expect(sum(credited)).toBeGreaterThan(0);
    expect(await heldNow()).toEqual(each(0));
    expect(await bankOf(yardSaveId)).toEqual(
      Object.fromEntries(KEYS.map((key) => [key, HELD - credited[key]])) as Amounts
    );
  });

  test("collected at the same moment as the landing: whichever is first, nothing is made or lost", async () => {
    for (let round = 0; round < 4; round += 1) {
      await reset(0);
      await startAttack(now() - 500);
      await leaveAttack(now() - 500);
      let collecting: Promise<unknown> = Promise.resolve();
      duringReplay = async () => {
        collecting = collectAll();
      };
      const { credited } = (await finalise()).landed!;
      await collecting;
      const bank = await bankOf(yardSaveId);
      const held = await heldNow();
      expect(sum(bank) + sum(held) + sum(credited)).toBe(4 * HELD);
    }
  });
});
