import { afterAll, beforeAll, beforeEach, describe, expect, mock, test } from "bun:test";
import { RequestContext } from "@mikro-orm/core";
import { MikroORM } from "@mikro-orm/postgresql";
import type { Context } from "koa";

import ormConfig from "../../../mikro-orm.config.js";
import { User } from "../../../database/models/user.model.js";
import { memoryRedis } from "../../../testing/memoryRedis.js";

/**
 * Loot off a Map Room 2 camp and off a player's outpost, against a real
 * Postgres (owner, 22 Dec 2026: `defenderLoss.ts`). A camp's producers pay for
 * what was taken from them, once; an outpost pays no more than its owner's
 * bank holds under the landing's lock, shared by all their outposts.
 *
 * Opt-in as `baseSave.landing.db.test.ts` is, by the same SAVE_TEST_DB. Its
 * players are `zz_co_*`, user ids 994_311 to 994_313.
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
/**
 * The last battle fought: what the attacker's loot counter showed at its end,
 * since the page runs the same rules over the same bank (`honestSaves.test.ts`).
 */
let fought: { attackloot: Amounts; defenderDelta: Amounts; buildinghealthdata: Record<string, number> } | null = null;
const REAL_RUNNER = "../../../services/base/combat/replayRunner.ts?real";
const realRunner = (await import(REAL_RUNNER)) as typeof import("../../../services/base/combat/replayRunner.js");
mock.module("../../../services/base/combat/replayRunner.js", () => ({
  ...realRunner,
  replayAbandonedInWorker: async (...args: Parameters<typeof realRunner.replayAbandonedInWorker>) => {
    const outcome = await realRunner.replayAbandonedInWorker(...args);
    fought = outcome;
    if (duringReplay) await duringReplay();
    return outcome;
  },
}));

const { baseSave } = await import("./baseSave.js");
const { startAttackSession } = await import("../../../services/base/attackSessionStore.js");
const { storeCheckpoint } = await import("../../../services/base/attackCheckpointStore.js");
const { landCheckpointedAttack } = await import("../../../services/base/finaliseAttack.js");
const { RULES_VERSION } = await import("../../../services/defences/rulesVersion.js");
const { regrowCamp } = await import("../../../services/maproom/v2/regrowCamp.js");
const { Save } = await import("../../../database/models/save.model.js");
const { combatConfig } = await import("../../../config/CombatConfig.js");
/** The save's figures are the client's own guess; the battle is the server's either way (C7). */
const MODE = combatConfig.mode;
const setMode = (mode: typeof MODE) => {
  (combatConfig as { mode: typeof MODE }).mode = mode;
};

const ONE = 994_311;
const TWO = 994_312;
const OWNER = 994_313;
const EVERYONE = [ONE, TWO, OWNER];
const LIST = EVERYONE.join(",");
const homeOf = (userid: number) => `${userid}00`;
/** Two outposts and a camp, named as Map Room 2 names them (world, x, y). */
const POSTS = ["99431313240208", "99431313241208"] as const;
const CAMP = "99431313242208";

const HELD = 700;
const PRODUCERS = {
  "1": { id: 1, t: 1, l: 1, X: 200, Y: 200, st: HELD, pr: 0 },
  "2": { id: 2, t: 2, l: 1, X: 200, Y: 100, st: HELD, pr: 0 },
  "3": { id: 3, t: 3, l: 1, X: 100, Y: 200, st: HELD, pr: 0 },
  "4": { id: 4, t: 4, l: 1, X: 100, Y: 300, st: HELD, pr: 0 },
};
/** Producers alone within reach, so what the attacker gets is what they gave. */
const CAMP_YARD = { "0": { id: 0, t: 14, l: 1, X: 0, Y: 0 }, ...PRODUCERS };
const POST_YARD = { "0": { id: 0, t: 112, l: 1, X: 0, Y: 0 }, ...PRODUCERS };
/** The same with a silo in the army's way, whose hits draw on the bank at random. */
const SILO_YARD = { ...POST_YARD, "6": { id: 6, t: 6, l: 1, X: 280, Y: 280 } };
/** Room for all an attacker is paid, so what it is told is what it was paid. */
const SILOS = Object.fromEntries([1, 2, 3].map((id) => [id, { id, t: 6, l: 10, X: 0, Y: id * 100 }]));
const LOG = { v: 1, seed: 5, events: [{ kind: "fling", t: 80, x: 400, y: 400, r: 200, monsters: { C4: 12 } }] };
/** Each attacker's own battle: the server fights two saves' equal battles as one (`sharedReplay.ts`). */
const logOf = (attacker: number) => ({ ...LOG, seed: LOG.seed + attacker - ONE });
const CLAIM = { r1: 1e9, r2: 1e9, r3: 1e9, r4: 1e9 };
const LOSS = { r1: -1e9, r2: -1e9, r3: -1e9, r4: -1e9 };
const KEYS = ["r1", "r2", "r3", "r4"] as const;
type Amounts = Record<(typeof KEYS)[number], number>;
const each = (amount: number): Amounts => ({ r1: amount, r2: amount, r3: amount, r4: amount });
const by = (make: (key: (typeof KEYS)[number]) => number) =>
  Object.fromEntries(KEYS.map((key) => [key, make(key)])) as Amounts;
const sum = (amounts: Amounts): number => KEYS.reduce((total, key) => total + amounts[key], 0);

describe.skipIf(!dbName)("loot off camps and outposts, on a real database", () => {
  let orm: MikroORM;
  let attackid = 4400;
  const ids: Record<string, number> = {};
  const attacks: Record<string, { attacker: number; attackid: number }> = {};
  const sql = <R = Record<string, any>>(query: string, params: unknown[] = []) =>
    orm.em.fork().execute<R[]>(query, params);
  const now = () => Math.floor(Date.now() / 1000);

  const rowOf = async (baseid: string) => {
    const [row] = await sql(`SELECT resources, buildingdata, points FROM bym.save WHERE basesaveid = ?`, [ids[baseid]]);
    return row as { resources: Record<string, number>; buildingdata: Record<string, { st: number }>; points: string };
  };
  const bankOf = async (baseid: string) => {
    const { resources } = await rowOf(baseid);
    return by((key) => Number(resources[key] ?? 0));
  };
  const heldNow = async (baseid: string) => {
    const { buildingdata } = await rowOf(baseid);
    return by((key) => Number(buildingdata[key.slice(1)]!.st));
  };
  const setBank = (baseid: string, bank: Amounts) =>
    sql(`UPDATE bym.save SET resources = ? WHERE basesaveid = ?`, [JSON.stringify(bank), ids[baseid]]);

  /** An attack on the yard as it stands, whole again; its battle draws on `bankid`'s bank as it is now. */
  const startAttack = async (baseid: string, attacker: number, bankid = baseid, level?: number, rules = RULES_VERSION) => {
    attackid += 1;
    attacks[baseid] = { attacker, attackid };
    await sql(
      `UPDATE bym.save SET attackid = ?, attacks = ?, buildinghealthdata = '{}', damage = 0, destroyed = 0, protected = 0, savetime = ?
        WHERE basesaveid = ?`,
      [attackid, JSON.stringify([{ name: "zz", starttime: now() }]), now(), ids[baseid]]
    );
    await startAttackSession(ids[baseid]!, {
      attackerid: attacker,
      attackid,
      startedat: now(),
      rules,
      entryHoused: { [homeOf(attacker)]: { C4: 12 } },
      defenderResources: await bankOf(bankid),
      ...(level !== undefined && { attackerlevel: level }),
    } as never);
  };

  const finalSave = (baseid: string, tick = 3_200) =>
    RequestContext.create(orm.em, async () => {
      const attack = attacks[baseid]!;
      const user = await orm.em.findOneOrFail(User, { userid: attack.attacker });
      const ctx = {
        authUser: user,
        request: {
          body: {
            baseid,
            basesaveid: String(ids[baseid]),
            attackid: String(attack.attackid),
            over: "1",
            tick: String(tick),
            attackloot: JSON.stringify(CLAIM),
            resources: JSON.stringify(LOSS),
            flinglog: JSON.stringify(logOf(attack.attacker)),
          },
        },
        ip: "127.0.0.1",
        path: "/base/save",
      } as unknown as Context;
      await baseSave(ctx, async () => {});
      return (ctx.body as { lootcredited: Amounts }).lootcredited;
    });

  /** The attack landed by the server from its checkpoint: left behind, or a Repeat's. */
  const finalise = async (baseid: string, bankid = baseid, repeat = false) => {
    const attack = attacks[baseid]!;
    await storeCheckpoint(ids[baseid]!, {
      attackerid: attack.attacker,
      defenderid: OWNER,
      attackid: attack.attackid,
      startedat: now(),
      at: now(),
      rules: RULES_VERSION,
      tick: 3200,
      flinglog: logOf(attack.attacker),
      sources: [homeOf(attack.attacker)],
      entryHoused: { [homeOf(attack.attacker)]: { C4: 12 } },
      defenderResources: await bankOf(bankid),
      ...(repeat && { fightOn: true }),
    } as never);
    const landed = await landCheckpointedAttack(
      ids[baseid]!,
      "test",
      repeat ? { left: false, recordPlan: false, repeat: true } : {}
    );
    expect(landed.status).toBe("finalised");
    return landed.landed!.credited;
  };

  /** What the owner was told each attack took. */
  const noticed = async (): Promise<Partial<Amounts>[]> =>
    (await sql(`SELECT attackstats FROM bym.message WHERE targetid = ? AND attackstats IS NOT NULL`, [OWNER])).map(
      (row) => row.attackstats.loot
    );

  const reset = async () => {
    duringReplay = null;
    redis.clear();
    await sql(`DELETE FROM bym.message WHERE targetid = ?`, [OWNER]);
    for (const userid of EVERYONE) {
      await sql(
        `UPDATE bym.save SET resources = ?, buildingdata = ?, buildinghealthdata = '{}', monsters = NULL, champion = '[]',
                savetime = ?, attackid = 0, damage = 0, mapversion = 2, points = '0' WHERE basesaveid = ?`,
        [JSON.stringify(each(0)), JSON.stringify(userid === OWNER ? {} : SILOS), now(), ids[homeOf(userid)]]
      );
    }
    for (const [baseid, yard] of [[POSTS[0], POST_YARD], [POSTS[1], POST_YARD], [CAMP, CAMP_YARD]] as const) {
      await sql(`UPDATE bym.save SET resources = ?, buildingdata = ?, monsters = NULL, champion = '[]', mapversion = 2 WHERE basesaveid = ?`, [
        JSON.stringify(each(0)),
        JSON.stringify(yard),
        ids[baseid],
      ]);
    }
  };

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("SAVE_TEST_DB must be a throwaway database, not bym");
    setMode("log");
    orm = await MikroORM.init({ ...ormConfig, dbName, debug: false, pool: { min: 0, max: 8 } });
    postgres.orm = orm;
    postgres.em = orm.em;
    const insert = async (userid: number, baseid: string, type: string) => {
      const [existing] = await sql(`SELECT basesaveid FROM bym.save WHERE baseid = ?`, [baseid]);
      const [row] = existing
        ? [existing]
        : await sql(
            `INSERT INTO bym.save (userid, saveuserid, baseid, type, points, basevalue, createtime, name, credits, attacks,
                                   takeover_date, created_at, lastupdate_at)
             VALUES (?, ?, ?, ?, '0', '0', ?, 'yard', 0, '[]', now(), now(), now()) RETURNING basesaveid`,
            [userid, userid, baseid, type, now() - 86_400]
          );
      ids[baseid] = Number(row!.basesaveid);
    };
    for (const userid of EVERYONE) {
      const name = `zz_co_${userid}`;
      await sql(
        `INSERT INTO bym."user" (userid, username, email, password, blocked_users) VALUES (?, ?, ?, 'x', '[]') ON CONFLICT DO NOTHING`,
        [userid, name, `${name}@test.invalid`]
      );
      await insert(userid, homeOf(userid), "main");
      await sql(`UPDATE bym."user" SET save_basesaveid = ? WHERE userid = ?`, [ids[homeOf(userid)], userid]);
    }
    for (const post of POSTS) await insert(OWNER, post, "outpost");
    await insert(OWNER, CAMP, "tribe");
  });

  beforeEach(reset);

  afterAll(async () => {
    setMode(MODE);
    if (!orm) return;
    await sql(`UPDATE bym."user" SET save_basesaveid = NULL WHERE userid IN (${LIST})`);
    await sql(`DELETE FROM bym.message WHERE targetid IN (${LIST})`);
    await sql(`DELETE FROM bym.save WHERE saveuserid IN (${LIST})`);
    await sql(`DELETE FROM bym."user" WHERE userid IN (${LIST})`);
    await orm.close(true);
  });

  describe("a Map Room 2 camp", () => {
    test("a hand attack empties what it robbed, and a second one finds only the rest", async () => {
      // By tick 450 the battle has emptied the Twig Snapper alone.
      await startAttack(CAMP, ONE);
      const first = await finalSave(CAMP, 450);
      expect(first.r1).toBeGreaterThan(0);
      const left = await heldNow(CAMP);
      expect(left).toEqual({ r1: 0, r2: HELD, r3: HELD, r4: HELD });

      await startAttack(CAMP, ONE);
      const second = await finalSave(CAMP);
      expect(second.r1).toBe(0);
      expect(second.r2).toBeGreaterThan(0);
      expect(await heldNow(CAMP)).toEqual(each(0));
      expect(await bankOf(CAMP)).toEqual(each(0));
    });

    test("the camp's bank does not pay for the producers' part", async () => {
      await setBank(CAMP, each(9_000));
      await startAttack(CAMP, ONE);
      await finalSave(CAMP, 450);
      expect(await heldNow(CAMP)).toEqual({ r1: 0, r2: HELD, r3: HELD, r4: HELD });
      expect((await bankOf(CAMP)).r1).toBe(9_000);
    });

    for (const [name, repeat] of [["an abandoned", false], ["a Repeat", true]] as const) {
      test(`${name} attack empties them the same`, async () => {
        await startAttack(CAMP, ONE);
        expect(sum(await finalise(CAMP, CAMP, repeat))).toBeGreaterThan(0);
        expect(await heldNow(CAMP)).toEqual(each(0));
        await startAttack(CAMP, ONE);
        expect(await finalise(CAMP, CAMP, repeat)).toEqual(each(0));
      });
    }

    test("a regrown camp's producers are its fresh yard's again", async () => {
      await startAttack(CAMP, ONE);
      await finalSave(CAMP);
      await RequestContext.create(orm.em, async () => {
        const camp = await orm.em.findOneOrFail(Save, { basesaveid: ids[CAMP] });
        await regrowCamp(camp, camp.savetime, now());
      });
      const { buildingdata } = (await rowOf(CAMP)) as unknown as { buildingdata: Record<string, { t: number; st?: number }> };
      const stocks = Object.values(buildingdata).filter(({ t }) => t >= 1 && t <= 4).map(({ st }) => Number(st ?? 0));
      expect(stocks.some((st) => st > 0)).toBe(true);
    });
  });

  describe("a player's outpost", () => {
    const BANK = homeOf(OWNER);
    const lostFrom = async (bank: Amounts) => {
      const kept = await bankOf(BANK);
      return by((key) => bank[key] - kept[key]);
    };

    for (const [name, land] of [
      ["the attack's own save", (post: string) => finalSave(post, 6_000)],
      ["the server's landing", (post: string) => finalise(post, homeOf(OWNER))],
    ] as const) {
      for (const [place, yard] of [["producers", POST_YARD], ["producers and a silo", SILO_YARD]] as const) {
        for (const [size, bank] of [["a full", each(1_000_000)], ["a low", { r1: 40, r2: 0, r3: 25, r4: 1_000_000 }], ["an empty", each(0)]] as const) {
          test(`${name}, ${place}, ${size} bank: the counter, the pay, the owner's loss, the notice and the points are one figure`, async () => {
            await sql(`UPDATE bym.save SET buildingdata = ? WHERE basesaveid = ?`, [JSON.stringify(yard), ids[POSTS[0]]]);
            await setBank(BANK, bank);
            await startAttack(POSTS[0], ONE, BANK);
            const paid = await land(POSTS[0]);
            const lost = await lostFrom(bank);
            expect(paid).toEqual(fought!.attackloot);
            expect(paid).toEqual(lost);
            expect(by((key) => Math.abs(fought!.defenderDelta[key]))).toEqual(lost);
            if (yard === SILO_YARD) expect(fought!.buildinghealthdata["6"]).toBeDefined();
            for (const key of KEYS) {
              expect(lost[key]).toBeLessThanOrEqual(bank[key]);
              if (bank[key] >= 1_000_000) expect(lost[key]).toBeGreaterThan(0);
            }
            expect(await bankOf(homeOf(ONE))).toEqual(paid);
            expect(Number((await rowOf(homeOf(ONE))).points)).toBe(sum(lost));
            const [told] = await noticed();
            expect(told).toBeDefined();
            expect(by((key) => told?.[key] ?? 0)).toEqual(lost);
          });
        }
      }
    }

    test("an attack open across the release, whose counter ran past the bank, still lands and is held to it", async () => {
      await setBank(BANK, each(50));
      await startAttack(POSTS[0], ONE, BANK, undefined, "360e219400be7aa3");
      expect(await finalSave(POSTS[0])).toEqual(each(50));
      for (const key of KEYS) expect(fought!.attackloot[key]).toBeGreaterThan(50);
      expect(await bankOf(BANK)).toEqual(each(0));
    });

    test("a low-level attacker's bonus is on what the owner really lost", async () => {
      await setBank(BANK, each(100));
      await startAttack(POSTS[0], ONE, BANK, 10);
      expect(await finalSave(POSTS[0])).toEqual(each(130));
      expect(await bankOf(BANK)).toEqual(each(0));
    });

    test("the owner spends while the battle is worked out: only what is left is paid", async () => {
      await setBank(BANK, each(1_000_000));
      await startAttack(POSTS[0], ONE, BANK);
      duringReplay = async () => {
        await setBank(BANK, each(15));
      };
      expect(await finalSave(POSTS[0])).toEqual(each(15));
      expect(await bankOf(BANK)).toEqual(each(0));
    });

    test("two attacks at once on two outposts of one owner share one bank", async () => {
      for (const land of [(post: string) => finalSave(post), (post: string) => finalise(post, BANK)]) {
        await reset();
        // What one attack takes from a bank that can pay it, then a bank worth one and a half of them.
        await setBank(BANK, each(1_000_000));
        await startAttack(POSTS[0], ONE, BANK);
        const alone = await finalSave(POSTS[0]);
        await reset();
        const bank = by((key) => Math.floor(alone[key] * 1.5));
        await setBank(BANK, bank);
        await startAttack(POSTS[0], ONE, BANK);
        await startAttack(POSTS[1], TWO, BANK);
        // Both battles are over before either lands.
        let waiting = 0;
        let open = () => {};
        const both = new Promise<void>((resolve) => (open = resolve));
        duringReplay = async () => {
          waiting += 1;
          if (waiting === 2) open();
          await both;
        };
        const [first, second] = await Promise.all([land(POSTS[0]), land(POSTS[1])]);
        expect(waiting).toBe(2);
        const kept = await bankOf(BANK);
        for (const key of KEYS) {
          expect(first[key] + second[key] + kept[key]).toBe(bank[key]);
          expect(Math.max(first[key], second[key])).toBeGreaterThan(0);
        }
        expect(sum(first) + sum(second)).toBeGreaterThan(sum(alone));
        expect(sum(first) + sum(second)).toBeLessThan(2 * sum(alone));
      }
    });
  });
});
