import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, mock, setSystemTime, test } from "bun:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { attackWindowSeconds, LANDING_HOLD_SECONDS } from "./attackWindow.js";
import { withTribeGooBonus } from "./tribeGooBonus.js";
import { RULES_VERSION } from "../defences/rulesVersion.js";
import type { TowerLevelStats } from "../../game-rules/combat/combatStatsData.js";

/**
 * Finishing an attack its attacker left without a save (issue #138).
 *
 * The service runs for real — the replay, the handlers, the checkpoint store —
 * against an in-memory Redis and stand-in rows, so what is asserted is exactly
 * what would be written: the flung monsters gone from the attacker's cells, the
 * bomb charged once, the loot credited, the defender's damage and report, the
 * row freed, and nothing at all the second time.
 */

const SANDBOX = fileURLToPath(new URL("../../../../web/test/fixtures/baseload-sandbox-yard.json", import.meta.url));
const sandbox = JSON.parse(readFileSync(SANDBOX, "utf8"));

const ATTACKER = 2503;
const DEFENDER_OWNER = 1;
const BASESAVEID = 77;
const ATTACK_ID = 4242;
const HOME = "1000239208";
const OUTPOST = "1000240208";

/* ── Redis, in memory ───────────────────────────────────────────────────── */

const store = new Map<string, string>();
const sets = new Map<string, Set<string>>();
const fakeRedis = {
  get: async (key: string) => store.get(key) ?? null,
  mget: async (...keys: string[]) => keys.map((key) => store.get(key) ?? null),
  setex: async (key: string, _ttl: number, value: string) => {
    store.set(key, value);
    return "OK";
  },
  set: async (key: string, value: string, ...options: string[]) => {
    if (options.includes("NX") && store.has(key)) return null;
    store.set(key, value);
    return "OK";
  },
  del: async (key: string) => (store.delete(key) ? 1 : 0),
  sadd: async (key: string, member: string) => {
    const set = sets.get(key) ?? new Set<string>();
    set.add(member);
    sets.set(key, set);
    return 1;
  },
  srem: async (key: string, member: string) => (sets.get(key)?.delete(member) ? 1 : 0),
  smembers: async (key: string) => [...(sets.get(key) ?? [])],
  // Raw commands (`refusedDropsStore.ts`), kept as sent.
  send: async (command: string, args: string[]) => {
    sent.push([command, ...args]);
    return "OK";
  },
};
const sent: string[][] = [];

/* ── Rows ───────────────────────────────────────────────────────────────── */

let defender: Record<string, any>;
let userSave: Record<string, any>;
let outpost: Record<string, any>;
const flush = mock(async () => {});
const upsert = mock(async (_entity: unknown, _row: Record<string, any>) => {});
/** Defence replays written (issue #359). */
const replays: Record<string, any>[] = [];
/** Messages the landing leaves in a mailbox (#187, #361). */
const notices: Record<string, any>[] = [];

/** The dashboard's monster count rows written (`monsterUsage.ts`), or the error the write throws. */
const usage: Record<string, any>[] = [];
let usageFails = false;

const reset = () => {
  sent.length = 0;
  usage.length = 0;
  usageFails = false;
  store.clear();
  sets.clear();
  flush.mockClear();
  upsert.mockClear();
  replays.length = 0;
  notices.length = 0;
  defender = {
    basesaveid: BASESAVEID,
    baseid: "2000241208",
    saveuserid: DEFENDER_OWNER,
    type: "tribe",
    wmid: 0,
    attackid: ATTACK_ID,
    attacks: [],
    protected: 0,
    savetime: Math.floor(Date.now() / 1000) - 60,
    damage: 0,
    buildingdata: structuredClone(sandbox.buildingdata),
    buildinghealthdata: {},
    resources: { r1: 5_000_000, r2: 5_000_000, r3: 5_000_000, r4: 5_000_000 },
  };
  userSave = {
    basesaveid: 5,
    userid: ATTACKER,
    baseid: HOME,
    catapult: 2,
    buildingdata: {},
    resources: { r1: 1_000_000, r2: 1_000_000, r3: 1_000_000, r4: 1_000_000 },
    monsters: { housed: { C1: 200 }, space: 400 },
    academy: { C1: { level: 3 } },
    champion: [{ t: 5, l: 5, hp: 62000, status: 0 }],
    siege: null,
  };
  outpost = { baseid: OUTPOST, saveuserid: ATTACKER, protected: 123, monsters: { housed: { C1: 150 } } };
};
reset();

/** The event counter writes (`services/events/progressStore.ts`), as `[event, amount]`. */
const counted: [string, number][] = [];

const attacker = () => ({ userid: ATTACKER, username: "yardtester", alliance_id: null, save: userSave });

/** The stand-in ORM's entity manager: only it skips the request context. */
const fakeOrmEm = {};

mock.module("../../server.js", () => ({
  redis: fakeRedis,
  postgres: {
    orm: { em: fakeOrmEm },
    em: {
      // `isBot` asks the request's context (bot neighbours, #241).
      global: false,
      getContext() {
        return this;
      },
      findOne: async (entity: { name: string }, where: Record<string, unknown>) => {
        if (entity.name === "User") return where.userid === ATTACKER ? attacker() : null;
        // The attacker's main row, locked with the defender's as the attack lands (audit P1, P2).
        if (where.basesaveid === userSave.basesaveid) return userSave;
        return where.basesaveid === BASESAVEID || where.baseid === defender.baseid ? defender : null;
      },
      find: async (entity: { name: string }, where: { baseid: { $in: string[] } }) =>
        entity.name === "Thread" ? [] : where.baseid.$in.includes(OUTPOST) ? [outpost] : [],
      // The defender's mail: a yard notice's message, its unread count (#361).
      create: (_entity: unknown, data: Record<string, any>) => {
        notices.push(data);
        return data;
      },
      count: async () => 0,
      nativeUpdate: async (_entity: unknown, where: Record<string, unknown>, data: { attackid?: number }) => {
        if (data.attackid !== 0 || where.basesaveid !== BASESAVEID || where.attackid !== defender.attackid) return 0;
        defender.attackid = 0;
        return 1;
      },
      persist: () => {},
      upsert,
      flush,
      // The transaction an attack lands in (audit P1, P2): the stand-in rows change
      // in place, so there is nothing to commit or roll back.
      begin: async () => {},
      commit: async () => {},
      rollback: async () => {},
      getTransactionContext: () => undefined,
      // Only the event counter's SQL is answered; anything else fails as with no database.
      execute: async (sql: string, params: unknown[]) => {
        // The alliance lookups (`allianceBonuses.ts`): nobody here is in one.
        if (sql.includes("bym.alliance")) return [];
        // The defence notice's thread number (`nextThreadId.ts`).
        if (sql.includes("nextval")) return [{ id: "1" }];
        if (!sql.includes("event_progress")) throw new Error("no database");
        counted.push([String(params[1]), Number(params[2])]);
        return [{ counter: params[2] }];
      },
      // A defence replay is written in a context of its own (#359).
      fork() {
        return this;
      },
      // The attacker's main row, locked for an achievement event (#204).
      transactional: async (cb: (tx: unknown) => Promise<unknown>) =>
        cb({
          findOne: async (_entity: unknown, where: Record<string, unknown>) =>
            where.basesaveid === userSave.basesaveid ? userSave : null,
          flush: async () => {},
          // A defence replay's row, and its prune to the newest 20 (#359).
          insert: async (_entity: unknown, row: Record<string, any>) => {
            replays.push(row);
            return replays.length;
          },
          execute: async (sql: string) => (sql.includes("nextval") ? [{ id: "1" }] : []),
        }),
    },
  },
}));

const core = await import("@mikro-orm/core");
// Kept before the stand-in replaces the module in place.
const RealRequestContext = core.RequestContext;
const realCreate = core.RequestContext.create.bind(core.RequestContext);
mock.module("@mikro-orm/core", () => ({
  ...core,
  // Object.create, not a spread: the static getEntityManager is non-enumerable and the
  // DB tests that run later in the same process need it. They need a real request
  // context too (the bot revenge finaliser, `revengeRun.db.test.ts`), so only the
  // stand-in's entity manager skips it.
  RequestContext: Object.assign(Object.create(RealRequestContext), {
    create: (em: unknown, next: () => unknown) => (em === fakeOrmEm ? next() : realCreate(em as never, next as never)),
  }),
}));

mock.module("../../utils/logger.js", () => ({
  logger: { warn: mock(() => {}), error: mock(() => {}), info: mock(() => {}), debug: mock(() => {}) },
}));

// The real replay runner, whatever an earlier file left in its place: bun keeps
// module mocks across files, and a stand-in with a battle canned by another
// suite failed every landing here on CI (run 41459356322). The query makes the
// real module one no mock replaces.
const REAL_RUNNER = "./combat/replayRunner.ts?real";
const realRunner = (await import(REAL_RUNNER)) as typeof import("./combat/replayRunner.js");
/** A replay worker that fails to load (22 Nov 2026), or a replay that fails on its own. */
let replayFails: "load" | "timeout" | "replay" | null = null;
/**
 * The replay on this thread, exactly as the worker runs it (`replayWorker.ts`),
 * for a test that pins combat numbers: a worker has its own copy of the tables.
 */
let replayInThread = false;
/** The last battle asked of the runner. */
let lastReplay: { tick: number; left?: boolean; fightOn?: boolean } | null = null;
/** Replays asked of the runner, failed ones included (patch 9.5's retry wait). */
let replayAsks = 0;
mock.module("./combat/replayRunner.js", () => ({
  ...realRunner,
  replayAbandonedInWorker: async (...args: Parameters<typeof realRunner.replayAbandonedInWorker>) => {
    replayAsks++;
    lastReplay = args[0];
    if (replayFails === "load") throw new realRunner.ReplayWorkerLoadError("SyntaxError: Unexpected keyword 'else'");
    if (replayFails === "timeout") throw new realRunner.ReplayTimeoutError(20_000);
    if (replayFails === "replay") throw new Error("Battle replay failed: a bad log");
    if (replayInThread) return replayAbandonedAttack(args[0]);
    return realRunner.replayAbandonedInWorker(...args);
  },
}));

mock.module("../stats/monsterUsageStore.js", () => ({
  insertUsageRow: async (row: Record<string, any>) => {
    if (usageFails) throw new Error("monster_usage is gone");
    usage.push(row);
  },
}));
/** Lets the landing's write, which it does not wait on, run. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

const {
  finaliseAbandonedAttack,
  finaliseAttacksFor,
  finaliseBeforeLoad,
  finaliseExpiredAttacks,
  finaliseExpiredOnBase,
  landCheckpointedAttack,
  landingRetryKey,
  ROW_RETRY_SECONDS,
  releaseUnfoughtAttackOf,
  unlandedAttackOn,
} = await import("./finaliseAttack.js");
const { watchedHour } = await import("../../testing/clockWatching.js");
const { withClock } = await import("../../testing/clockSwitches.js");
const { storeCheckpoint, acquireFinalLock, releaseFinalLock } = await import("./attackCheckpointStore.js");
const { attackCheckpointKey, MAX_CHECKPOINT_TICK } = await import("./attackCheckpoint.js");
const { attackSessionKey, attackerSessionKey } = await import("./attackSession.js");
const { replayAbandonedAttack } = await import("./combat/abandonedAttack.js");
const { attackLootOf } = await import("./combat/attackLoot.js");
const { foughtLoot } = await import("./combat/battle.js");
const { lootPoints } = await import("./combat/lootPoints.js");
const { championStatWithFood } = await import("../../game-rules/combat/stats.js");
const { BUILDING_HP, TOWER_STATS } = await import("../../game-rules/combat/combatStatsData.js");
const { housingLossOf, housingLossLine } = await import("./combat/housingLoss.js");
const { defenceReplayLoadKey, defenceReplayLoadOf, keepDefenceReplayLoad } = await import(
  "../defences/defenceReplayLoad.js"
);
const { decodeReplay } = await import("../defences/defenceReplayStore.js");
const { dropCheckConfig } = await import("../../config/CombatConfig.js");
const { defenceReplayInput } = await import("../defences/recordDefenceReplay.js");

const LOG = {
  v: 1 as const,
  seed: 1834027731,
  events: [
    { kind: "fling" as const, t: 480, x: -615, y: 115, r: 300, monsters: { C1: 300 }, champion: { t: 5, l: 5 } },
    { kind: "bomb" as const, t: 800, x: 180, y: -480, id: "pb1" },
  ],
};
const TICK = 2400;
/** Late enough in the battle for plenty to be looted. */
const LATE = 20_000;
const now = () => Math.floor(Date.now() / 1000);

/** Every test here runs the combat engine, which is slow under a loaded machine. */
const REPLAY_TIMEOUT_MS = 60_000;

/** The attacker's level the attack load served: past the low-level bonus. */
const LEVEL = 40;
/** The pool the attack load served, and the roster it recorded (#163). */
const SERVED = { r1: 5_000_000, r2: 5_000_000, r3: 5_000_000, r4: 5_000_000 };
const ENTRY_HOUSED = { [HOME]: { C1: 200 }, [OUTPOST]: { C1: 150 } };

/** What the attack load recorded, as the checkpoint keeps a copy of it. */
const facts = (overrides: Record<string, unknown> = {}) => ({
  // Minted under these rules, as `newAttackSession` mints every session now.
  rules: RULES_VERSION,
  entryHoused: ENTRY_HOUSED,
  defenderResources: SERVED,
  attackerlevel: LEVEL,
  ...overrides,
});

const checkpoint = (overrides: Record<string, unknown> = {}) => ({
  attackerid: ATTACKER,
  defenderid: DEFENDER_OWNER,
  attackid: ATTACK_ID,
  startedat: now() - 30,
  at: now() - 5,
  tick: TICK,
  flinglog: LOG,
  sources: [HOME, OUTPOST],
  ...facts(),
  ...overrides,
});

const arm = async (overrides: Record<string, unknown> = {}) => {
  const stored = checkpoint(overrides);
  await storeCheckpoint(BASESAVEID, stored as never);
  store.set(
    attackSessionKey(BASESAVEID),
    JSON.stringify({
      attackerid: ATTACKER,
      attackid: ATTACK_ID,
      startedat: stored.startedat,
      entryHoused: stored.entryHoused,
      defenderResources: stored.defenderResources,
      attackerlevel: stored.attackerlevel,
      rules: stored.rules,
    })
  );
};

type Log = Parameters<typeof replayAbandonedAttack>[0]["log"];

/**
 * The battle the finaliser lands, as the client fought it: over the served
 * pool, at the served level, the checkpoint's log to its tick and no further
 * (owner, 28 Dec 2026).
 */
const landedBattle = (tick = TICK, log: Log = LOG, resources: Record<string, number> = SERVED) =>
  replayAbandonedAttack({
    defender: { type: "tribe", buildingdata: sandbox.buildingdata, buildinghealthdata: {}, resources },
    attacker: { academy: userSave.academy, champion: userSave.champion, siege: null },
    log,
    tick,
    declareWar: false,
    playerLevel: LEVEL,
  });

/** What the attack took from the camp's producers (`defenderLoss.ts`): the rest of its loss is its bank's. */
const takenFromProducers = (yard = defender) => {
  const taken = { r1: 0, r2: 0, r3: 0, r4: 0 };
  for (const [id, building] of Object.entries<Record<string, any>>(sandbox.buildingdata)) {
    if (building.t < 1 || building.t > 4) continue;
    taken[`r${building.t}` as keyof typeof taken] += Number(building.st ?? 0) - Number(yard.buildingdata[id]?.st ?? 0);
  }
  return taken;
};

beforeEach(reset);

describe("finaliseAbandonedAttack", () => {
  test("writes the attack as its save would have: monsters spent, bomb charged, damage kept", async () => {
    await arm();
    // The checkpoint's log to its tick, never fought on (owner, 28 Dec 2026).
    const expected = landedBattle();
    expect(expected.tick).toBe(TICK);

    expect(await finaliseAbandonedAttack(BASESAVEID, "test")).toBe("finalised");

    // The attacker: 300 Pokeys out of 200 at home and 150 at the outpost.
    // Each cell is caught up first (nothing to hatch here), then spent.
    expect(userSave.monsters).toMatchObject({ housed: { C1: 0 } });
    expect(outpost.monsters).toMatchObject({ housed: { C1: 50 } });
    expect(outpost.protected).toBe(0);
    // The pebble bomb's 100,000 charged. With no silo the attacker's cap is
    // 13,000 (Krallen's raise included), so a million already holds more than
    // it may take: whatever Krallen loots first (issue #222) is not credited.
    expect(userSave.resources.r1).toBe(1_000_000);
    // Pebbles likewise: Krallen's pebble loot (none before patch 7.10 walked
    // her up to the building) is over the cap too, so only the bomb counts.
    expect(userSave.resources.r2).toBe(1_000_000 - 100_000);
    expect(userSave.champion[0].hp).toBe(expected.attackerchampion![0]!.hp);
    // Its loot points (patch 7.7.2) land on the main save, never the outpost
    // that sent half the army: an outpost's points are its owner's.
    expect(Number(userSave.points)).toBeGreaterThan(0);
    expect(outpost.points).toBeUndefined();

    // The defender.
    expect(defender.attackid).toBe(0);
    // Stored whole and cut down, as the attack's own save stores it (#72).
    expect(defender.damage).toBe(Math.trunc(expected.damage));
    expect(defender.damage).toBeGreaterThan(0);
    expect(defender.destroyed).toBe(expected.destroyed!);
    expect(defender.buildinghealthdata).toEqual(expected.buildinghealthdata);
    expect(defender.resources.r1 - takenFromProducers().r1).toBe(5_000_000 + expected.defenderDelta.r1);
    expect(defender.attackreport).toContain("Left the attack");
    expect(flush).toHaveBeenCalledTimes(1);

    // Nothing left to finish from, and the row is free.
    expect(store.has(attackCheckpointKey(BASESAVEID))).toBe(false);
    expect(store.has(attackSessionKey(BASESAVEID))).toBe(false);
  }, REPLAY_TIMEOUT_MS);

  // Desk card pvp-war1 (owner, 15 Dec 2026): only a cell that flung loses its shield.
  test("a shielded outpost the main yard covered for keeps its monsters and its shield, whatever order the client sent", async () => {
    const shield = now() + 8 * 3600;
    outpost.protected = shield;
    const log = { ...LOG, events: [{ ...LOG.events[0]!, monsters: { C1: 150 } }, LOG.events[1]!] };
    await arm({ flinglog: log, sources: [OUTPOST, HOME] });

    expect(await finaliseAbandonedAttack(BASESAVEID, "test")).toBe("finalised");

    expect(userSave.monsters).toMatchObject({ housed: { C1: 50 } });
    expect(outpost.monsters).toMatchObject({ housed: { C1: 150 } });
    expect(outpost.protected).toBe(shield);
  }, REPLAY_TIMEOUT_MS);

  test("a shielded outpost is spent last, and loses its shield once it gave a monster", async () => {
    outpost.protected = now() + 8 * 3600;
    await arm({ sources: [OUTPOST, HOME] });

    expect(await finaliseAbandonedAttack(BASESAVEID, "test")).toBe("finalised");

    expect(userSave.monsters).toMatchObject({ housed: { C1: 0 } });
    expect(outpost.monsters).toMatchObject({ housed: { C1: 50 } });
    expect(outpost.protected).toBe(0);
  }, REPLAY_TIMEOUT_MS);

  test("a Repeat attack's checkpoint ends where a hand-played attack would, whoever lands it (bug #77)", async () => {
    // As `autoAttack.ts` writes it: the longest tick as the cap, and the word
    // that it fights on. The sweep lands it with no options of its own. One
    // Pokey against two Cannon Towers, dead long before the countdown runs out.
    defender.buildingdata = {
      "1": { id: 1, t: 20, l: 1, X: 0, Y: 0 },
      "2": { id: 2, t: 20, l: 1, X: 200, Y: 200 },
      "3": { id: 3, t: 14, l: 1, X: -200, Y: 100 },
    };
    const few: Log = { ...LOG, events: [{ kind: "fling", t: 80, x: -400, y: 100, r: 100, monsters: { C1: 1 } }] };
    await arm({ fightOn: true, tick: MAX_CHECKPOINT_TICK, flinglog: few });
    const fought = replayAbandonedAttack({
      defender: { type: "tribe", buildingdata: defender.buildingdata, buildinghealthdata: {}, resources: SERVED },
      attacker: { academy: userSave.academy, champion: userSave.champion, siege: null },
      log: few,
      tick: MAX_CHECKPOINT_TICK,
      declareWar: false,
      playerLevel: LEVEL,
      fightOn: true,
    });
    // It ends where the army fell, not at the countdown as a plain replay to the cap would.
    expect(fought.tick).toBeLessThan(300 * 80);
    const plain = replayAbandonedAttack({
      defender: { type: "tribe", buildingdata: defender.buildingdata, buildinghealthdata: {}, resources: SERVED },
      attacker: { academy: userSave.academy, champion: userSave.champion, siege: null },
      log: few,
      tick: MAX_CHECKPOINT_TICK,
      declareWar: false,
      playerLevel: LEVEL,
    });
    expect(plain.tick).toBeGreaterThanOrEqual(300 * 80);

    const landed = await landCheckpointedAttack(BASESAVEID, "sweep");
    expect(landed.status).toBe("finalised");
    expect(landed.landed!.tick).toBe(fought.tick);
    expect(defender.buildinghealthdata).toEqual(fought.buildinghealthdata);
  }, REPLAY_TIMEOUT_MS);

  test("the defender's caged champion keeps the healing savetime moves past", async () => {
    await arm();
    // A level 1 Fomor stored at 1,200 two hours ago is full (15,000) an hour later.
    defender.savetime = now() - 2 * 3_600;
    defender.champion = [{ t: 3, l: 1, hp: 1_200, fd: 0, fb: 0, pl: 1, ft: now() + 3_600, status: 0 }];
    // The finaliser takes its "now" before the replay, which can run past a
    // second under a busy test run: compare with the clock read before it.
    const before = now();

    expect(await finaliseAbandonedAttack(BASESAVEID, "test")).toBe("finalised");

    expect(defender.champion[0].hp).toBe(15_000);
    expect(defender.savetime).toBeGreaterThanOrEqual(before);
    expect(defender.savetime).toBeLessThanOrEqual(now());
  }, REPLAY_TIMEOUT_MS);

  test("monsters hatched during the attack stay: the flung are taken from the caught-up yard", async () => {
    await arm();
    // Home hatches Pokeys (8 s each at academy level 3) from a queue, with
    // room for 16 more beside the 200 (4 × 540 housing).
    userSave.buildingdata = {
      "1": { id: 1, t: 15, l: 6 },
      "2": { id: 2, t: 15, l: 6 },
      "3": { id: 3, t: 15, l: 6 },
      "4": { id: 4, t: 15, l: 6 },
      "9": { id: 9, t: 13, l: 3 },
    };
    userSave.savetime = now() - 80;
    userSave.monsters = {
      saved: now() - 80,
      housed: { C1: 200 },
      h: [["", 0, [["C1", 20, 3]]]],
      hid: [9],
      hstage: [0],
      hcc: [],
    };

    expect(await finaliseAbandonedAttack(BASESAVEID, "test")).toBe("finalised");

    // 300 flung: home gives everything it houses now (200 + what hatched), the
    // outpost the rest, so the outpost keeps 50 plus what hatched at home.
    const hatched = 20 - (userSave.monsters.h[0][2][0]?.[1] ?? 0) - (userSave.monsters.h[0][0] ? 1 : 0);
    expect(hatched).toBeGreaterThanOrEqual(9);
    expect(userSave.monsters.housed).toEqual({ C1: 0 });
    expect(outpost.monsters.housed).toEqual({ C1: 50 + hatched });
  }, REPLAY_TIMEOUT_MS);

  test("the attacker keeps only what fits in their storage, Krallen's raise included (#166)", async () => {
    const tick = LATE;
    await arm({ tick });
    // No silos: a cap of 10,000, raised to 13,000 by the level 5 Krallen the log flings.
    userSave.resources = { r1: 0, r2: 1_000_000, r3: 12_000, r4: 13_000 };
    const expected = landedBattle(LATE);
    expect(expected.attackloot.r1).toBeGreaterThan(13_000);

    expect(await finaliseAbandonedAttack(BASESAVEID, "test")).toBe("finalised");

    // r2 is charged the pebble bomb and stays over the cap, so takes nothing.
    expect(userSave.resources).toEqual({ r1: 13_000, r2: 900_000, r3: 13_000, r4: 13_000 });
    // Its points are the whole take, as Flash's loot report held it (patch 7.7.2):
    // far more than the 13,000 that fitted.
    expect(Number(userSave.points)).toBeGreaterThanOrEqual(expected.attackloot.r1);
    // The defender still loses the whole loot.
    expect(defender.resources.r1 - takenFromProducers().r1).toBe(5_000_000 + expected.defenderDelta.r1);
    expect(-expected.defenderDelta.r1).toBeGreaterThanOrEqual(expected.attackloot.r1);
  }, REPLAY_TIMEOUT_MS);

  test("credits what the attack's own final save would have, at its last checkpoint (#163, #165)", async () => {
    await arm({ tick: LATE });
    // An honest client that played the battle that far reports its engine's
    // figures, which are this replay's; the save's loot rule lands them.
    const client = landedBattle(LATE);
    const save = attackLootOf({
      sent: client.attackloot,
      reported: client.defenderDelta,
      flinglog: LOG,
      session: { attackerid: ATTACKER, attackid: ATTACK_ID, startedat: now() - 30, ...facts() },
      defender: { type: "tribe", buildingdata: sandbox.buildingdata, buildinghealthdata: {}, resources: defender.resources },
      attacker: structuredClone(userSave),
      mapRoom3: false,
      // The save's own battle, to the same end: the client's engine's figures.
      fought: foughtLoot(client),
    });
    userSave.resources = { r1: 0, r2: 0, r3: 0, r4: 0 };
    userSave.buildingdata = { "1": { id: 1, t: 6, l: 10 }, "2": { id: 2, t: 6, l: 10 } };
    expect(save.credit.r1).toBeGreaterThan(0);

    expect(await finaliseAbandonedAttack(BASESAVEID, "test")).toBe("finalised");

    // The r2 bomb's 100,000 comes off an empty pool first.
    // A wild tribe: more Goo (patch 6.9; steps down from 9.1, read at banking).
    const r4WithBonus = withTribeGooBonus(save.credit, true, now()).r4;
    expect(userSave.resources).toEqual({ r1: save.credit.r1, r2: save.credit.r2, r3: save.credit.r3, r4: r4WithBonus });
    // One point per resource looted, on the attacker's main save, as the save gives them (patch 7.7.2).
    expect(userSave.points).toBe(String(lootPoints(withTribeGooBonus(save.credit, true, now()))));
    const taken = takenFromProducers();
    expect(taken.r1).toBeGreaterThan(0);
    expect(defender.resources).toEqual({
      r1: 5_000_000 + save.defenderDelta.r1 + taken.r1,
      r2: 5_000_000 + save.defenderDelta.r2 + taken.r2,
      r3: 5_000_000 + save.defenderDelta.r3 + taken.r3,
      r4: 5_000_000 + save.defenderDelta.r4 + taken.r4,
    });
  }, REPLAY_TIMEOUT_MS);

  test("the pool moving while the attack ran changes nothing it credits (#163)", async () => {
    const creditWith = async (stored: Record<string, number>) => {
      reset();
      userSave.resources = { r1: 0, r2: 0, r3: 0, r4: 0 };
      userSave.buildingdata = { "1": { id: 1, t: 6, l: 10 }, "2": { id: 2, t: 6, l: 10 } };
      defender.resources = { ...stored };
      await arm({ tick: LATE });
      expect(await finaliseAbandonedAttack(BASESAVEID, "test")).toBe("finalised");
      return { credited: userSave.resources, left: defender.resources };
    };

    const asServed = await creditWith(SERVED);
    // Autobanked income, or another attack's loss, since the attack load served its pool.
    const grown = await creditWith({ r1: 9_000_000, r2: 9_000_000, r3: 9_000_000, r4: 9_000_000 });
    const drained = await creditWith({ r1: 1_000, r2: 1_000, r3: 1_000, r4: 1_000 });

    expect(asServed.credited.r1).toBeGreaterThan(0);
    expect(grown.credited).toEqual(asServed.credited);
    expect(drained.credited).toEqual(asServed.credited);
    // The loss lands on the pool as it stands, and never below nothing.
    expect(drained.left).toEqual({ r1: 0, r2: 0, r3: 0, r4: 0 });
  }, REPLAY_TIMEOUT_MS);

  test("never credits more than the served pool allows, whatever the pool holds now (#163)", async () => {
    const served = { r1: 2_000, r2: 2_000, r3: 2_000, r4: 2_000 };
    await arm({ tick: LATE, defenderResources: served });
    userSave.resources = { r1: 0, r2: 0, r3: 0, r4: 0 };
    userSave.buildingdata = { "1": { id: 1, t: 6, l: 10 }, "2": { id: 2, t: 6, l: 10 } };
    // The stored pool is far larger than the one the attack was served, and
    // would have given far more.
    const fromStored = landedBattle(LATE, LOG, defender.resources).attackloot.r1;
    const fromServed = landedBattle(LATE, LOG, served).attackloot.r1;
    expect(fromStored).toBeGreaterThan(fromServed);

    expect(await finaliseAbandonedAttack(BASESAVEID, "test")).toBe("finalised");

    expect(userSave.resources.r1).toBe(fromServed);
  }, REPLAY_TIMEOUT_MS);

  test("monsters the attacker never housed at entry fight for nothing (#163)", async () => {
    // The roster held 20 Pokeys, however many the checkpointed log flings.
    const housed = { [HOME]: { C1: 20 } };
    await arm({ tick: LATE, entryHoused: housed });
    userSave.resources = { r1: 0, r2: 0, r3: 0, r4: 0 };
    userSave.buildingdata = { "1": { id: 1, t: 6, l: 10 }, "2": { id: 2, t: 6, l: 10 } };
    const fightable: Log = {
      ...LOG,
      events: [
        { kind: "fling", t: 480, x: -615, y: 115, r: 300, monsters: { C1: 20 }, champion: { t: 5, l: 5 } },
        LOG.events[1]!,
      ],
    };
    const total = (log?: Log) => {
      const loot = landedBattle(LATE, log).attackloot;
      return loot.r1 + loot.r2 + loot.r3 + loot.r4;
    };
    expect(total()).toBeGreaterThan(total(fightable));

    expect(await finaliseAbandonedAttack(BASESAVEID, "test")).toBe("finalised");

    expect(userSave.resources.r1).toBe(landedBattle(LATE, fightable).attackloot.r1);
  }, REPLAY_TIMEOUT_MS);

  test("its record of the attack load outlives the session (#163)", async () => {
    await arm({ tick: LATE });
    // The session is gone a minute after the attack's window; the sweep or
    // the attacker's next load finishes the attack later than that.
    store.delete(attackSessionKey(BASESAVEID));
    userSave.resources = { r1: 0, r2: 0, r3: 0, r4: 0 };
    userSave.buildingdata = { "1": { id: 1, t: 6, l: 10 }, "2": { id: 2, t: 6, l: 10 } };

    expect(await finaliseAbandonedAttack(BASESAVEID, "test")).toBe("finalised");

    expect(userSave.resources.r1).toBe(landedBattle(LATE).attackloot.r1);
    expect(userSave.resources.r1).toBeGreaterThan(0);
  }, REPLAY_TIMEOUT_MS);

  test("a checkpoint with no record of the attack load credits nothing, as the save would not", async () => {
    await arm({ tick: LATE, entryHoused: undefined, defenderResources: undefined, attackerlevel: undefined });
    store.delete(attackSessionKey(BASESAVEID));
    userSave.resources = { r1: 0, r2: 1_000_000, r3: 0, r4: 0 };

    expect(await finaliseAbandonedAttack(BASESAVEID, "test")).toBe("finalised");

    expect(userSave.resources).toEqual({ r1: 0, r2: 900_000, r3: 0, r4: 0 });
    expect(defender.resources).toEqual(SERVED);
    expect(defender.damage).toBeGreaterThan(0);
  }, REPLAY_TIMEOUT_MS);

  describe("a fallen bunker's garrison (issue #130)", () => {
    // Three hundred Pokeys dropped among the sandbox's four Monster Bunkers, where
    // enough get past the Railguns' beams (issue #261) to bring both stocked ones down.
    // The sandbox's two Black Spurtz Cannons fight on Flash's level 1 numbers,
    // pinned here: since beta 10 each has one level at a fixed strength (owner,
    // 30 Nov 2026), whose range reaches the drop. The replay runs on this thread
    // so it reads the pinned tables.
    const BLACK_SPURTZ = 137;
    const towers = TOWER_STATS as Record<number, readonly TowerLevelStats[]>;
    const health = BUILDING_HP as Record<number, readonly number[]>;
    const saved = { towers: towers[BLACK_SPURTZ], health: health[BLACK_SPURTZ] };
    beforeAll(() => {
      replayInThread = true;
      towers[BLACK_SPURTZ] = [{ range: 300, damage: 330, rate: 72, speed: 11, splash: 35, shots: 15 }];
      health[BLACK_SPURTZ] = [16_500];
    });
    afterAll(() => {
      replayInThread = false;
      if (saved.towers) towers[BLACK_SPURTZ] = saved.towers;
      if (saved.health) health[BLACK_SPURTZ] = saved.health;
    });

    const RAID = {
      v: 1 as const,
      seed: 1834027731,
      events: [{ kind: "fling" as const, t: 480, x: 450, y: -350, r: 300, monsters: { C1: 300 } }],
    };

    const stock = () => {
      defender.buildingdata["83"].m = { C1: 5 };
      defender.buildingdata["84"].m = { C3: 2 };
    };

    test("goes with a bunker the server's replay brought down", async () => {
      stock();
      await arm({ tick: LATE, flinglog: RAID });

      expect(await finaliseAbandonedAttack(BASESAVEID, "test")).toBe("finalised");

      expect(defender.buildinghealthdata["83"]).toBe(0);
      expect(defender.buildingdata["83"].m).toBeUndefined();
      expect(defender.buildingdata["84"].m).toBeUndefined();
      expect(defender.buildingdata["83"]).toMatchObject({ id: 83, t: 22 });
    }, REPLAY_TIMEOUT_MS);

    test("stays with a bunker still standing when the attacker retreated", async () => {
      stock();
      // A Retreat ends the battle at its own tick, fought on or not.
      await arm({ tick: 500, flinglog: { ...RAID, events: [...RAID.events, { kind: "retreat" as const, t: 500 }] } });

      expect(await finaliseAbandonedAttack(BASESAVEID, "test")).toBe("finalised");

      expect(defender.buildinghealthdata["83"] ?? 1).toBeGreaterThan(0);
      expect(defender.buildingdata["83"].m).toEqual({ C1: 5 });
      expect(defender.buildingdata["84"].m).toEqual({ C3: 2 });
    }, REPLAY_TIMEOUT_MS);
  });

  describe("a fallen Housing's monsters (issue #160)", () => {
    // Three hundred Pokeys dropped among the sandbox's four level 6 Housings, where
    // enough get past the Railguns' beams (issue #261) to bring Housings down.
    const RAID = {
      v: 1 as const,
      seed: 1834027731,
      events: [{ kind: "fling" as const, t: 480, x: 650, y: 50, r: 300, monsters: { C1: 300 } }],
    };
    const HOUSINGS = ["82", "584", "585", "586"];

    const asMainYard = () => {
      Object.assign(defender, { type: "main", mapversion: 2, attacks: [] });
      defender.monsters = { housed: { C1: 40, C3: 8, C5: 1 }, space: 2160 };
    };

    test("go with it when the server finishes the attack, and the report says so", async () => {
      asMainYard();
      await arm({ tick: LATE, flinglog: RAID });

      expect(await finaliseAbandonedAttack(BASESAVEID, "test")).toBe("finalised");

      const fallen = HOUSINGS.filter((id) => defender.buildinghealthdata[id] === 0).length;
      expect(fallen).toBeGreaterThan(0);
      const expected = housingLossOf({
        buildingdata: sandbox.buildingdata,
        before: {},
        after: defender.buildinghealthdata,
        housed: { C1: 40, C3: 8, C5: 1 },
        levels: {},
        expansion: false,
      })!;
      expect(expected.fallen).toBe(fallen);
      expect(defender.monsters).toEqual({ housed: expected.housed, space: 2160 });
      expect(defender.attackreport).toContain(housingLossLine(expected)!);
    }, REPLAY_TIMEOUT_MS);

    test("stay when every Housing still stands as the attacker retreated", async () => {
      asMainYard();
      // A Retreat ends the battle at its own tick, fought on or not.
      await arm({ tick: 500, flinglog: { ...RAID, events: [...RAID.events, { kind: "retreat" as const, t: 500 }] } });

      expect(await finaliseAbandonedAttack(BASESAVEID, "test")).toBe("finalised");

      expect(HOUSINGS.every((id) => (defender.buildinghealthdata[id] ?? 1) > 0)).toBe(true);
      expect(defender.monsters.housed).toEqual({ C1: 40, C3: 8, C5: 1 });
      expect(defender.attackreport).not.toContain("Housing");
    }, REPLAY_TIMEOUT_MS);
  });

  test("a champion healed by Vorgs comes home at the replay's health, as the save stores it", async () => {
    // Fomor at 5% with six housed Vorgs: they heal it in the battle (FIREBALL.as:150-159).
    const full = championStatWithFood("G3", "health", 4, 0);
    const low = Math.floor(full * 0.05);
    const fomor = { t: 3, l: 4, hp: low, ft: 0, fd: 0, fb: 0, pl: 0, status: 0 };
    userSave.champion = [fomor];
    userSave.monsters = { housed: { C16: 6 }, space: 400 };
    const vorgLog = {
      v: 1 as const,
      seed: LOG.seed,
      events: [{ kind: "fling" as const, t: 480, x: -615, y: 115, r: 300, monsters: { C16: 6 }, champion: { t: 3, l: 4 } }],
    };
    await arm({ flinglog: vorgLog, sources: [HOME], entryHoused: { [HOME]: { C16: 6 } }, championHealth: { "3": low } });
    // The same battle, the champion sent out at its frozen health.
    const healed = landedBattle(TICK, {
      ...vorgLog,
      events: [{ ...vorgLog.events[0]!, champion: { t: 3, l: 4, hp: low } }],
    }).attackerchampion![0]!.hp;
    expect(healed).toBeGreaterThan(low);

    expect(await finaliseAbandonedAttack(BASESAVEID, "test")).toBe("finalised");

    expect(userSave.champion[0].hp).toBe(healed);
  }, REPLAY_TIMEOUT_MS);

  test("is idempotent: a second finalisation finds nothing and charges nothing", async () => {
    await arm();
    await finaliseAbandonedAttack(BASESAVEID, "test");
    const after = structuredClone(userSave);
    // Its loot points (patch 7.7.2) are given once too.
    expect(Number(after.points)).toBeGreaterThan(0);

    expect(await finaliseAbandonedAttack(BASESAVEID, "test")).toBe("none");
    expect(userSave).toEqual(after);
    expect(flush).toHaveBeenCalledTimes(1);
  }, REPLAY_TIMEOUT_MS);

  test("waits out a save that holds the lock", async () => {
    await arm();
    await acquireFinalLock(BASESAVEID);

    expect(await finaliseAbandonedAttack(BASESAVEID, "test")).toBe("busy");
    expect(defender.attackid).toBe(ATTACK_ID);
    expect(userSave.monsters.housed.C1).toBe(200);
  }, REPLAY_TIMEOUT_MS);

  test("a row that moved on is left alone and the checkpoint dropped", async () => {
    await arm();
    defender.attackid = 999;

    expect(await finaliseAbandonedAttack(BASESAVEID, "test")).toBe("stale");
    expect(userSave.monsters.housed.C1).toBe(200);
    // Nor are any loot points given (patch 7.7.2).
    expect(userSave.points).toBeUndefined();
    expect(store.has(attackCheckpointKey(BASESAVEID))).toBe(false);
  }, REPLAY_TIMEOUT_MS);
});

describe("the Krallen Hunt's loot when the server finishes the attack", () => {
  const FORCED = process.env.EVENTS_FORCE_ON;
  beforeEach(() => {
    counted.length = 0;
    // A day no hunt runs on its own; the forced one starts that midnight.
    setSystemTime(new Date("2026-10-20T12:00:00Z"));
    process.env.EVENTS_FORCE_ON = "krallen-2026-11";
  });
  afterEach(() => {
    setSystemTime();
    if (FORCED === undefined) delete process.env.EVENTS_FORCE_ON;
    else process.env.EVENTS_FORCE_ON = FORCED;
  });

  test("counts the credit before the cap, once", async () => {
    await arm({ tick: LATE });
    const client = landedBattle(LATE);
    const save = attackLootOf({
      sent: client.attackloot,
      reported: client.defenderDelta,
      flinglog: LOG,
      session: { attackerid: ATTACKER, attackid: ATTACK_ID, startedat: now() - 30, ...facts() },
      defender: { type: "tribe", buildingdata: sandbox.buildingdata, buildinghealthdata: {}, resources: defender.resources },
      attacker: structuredClone(userSave),
      mapRoom3: false,
      fought: foughtLoot(client),
    });
    // Town Hall 6 and no silo: most of it does not fit, all of it counts.
    userSave.buildingdata = { "0": { id: 0, t: 14, l: 6, X: 0, Y: 0 } };
    const total = save.credit.r1 + save.credit.r2 + save.credit.r3 + save.credit.r4;
    expect(total).toBeGreaterThan(13_000);

    expect(await finaliseAbandonedAttack(BASESAVEID, "test")).toBe("finalised");
    expect(counted).toEqual([["krallen-2026-11", total]]);

    // A second finalisation finds nothing, so counts nothing.
    expect(await finaliseAbandonedAttack(BASESAVEID, "test")).toBe("none");
    expect(counted).toHaveLength(1);
  }, REPLAY_TIMEOUT_MS);

  test("below Town Hall 6 nothing counts", async () => {
    await arm({ tick: LATE });
    userSave.buildingdata = { "0": { id: 0, t: 14, l: 5, X: 0, Y: 0 } };
    expect(await finaliseAbandonedAttack(BASESAVEID, "test")).toBe("finalised");
    expect(counted).toEqual([]);
  }, REPLAY_TIMEOUT_MS);
});

describe("the plan an abandoned camp attack leaves (issue #221)", () => {
  const asKozuCamp = () => Object.assign(defender, { wmid: 11, level: 35 });

  test("an attack played by hand on a Map Room 2 camp becomes the plan, to the tick its attacker left at", async () => {
    asKozuCamp();
    await arm();

    expect(await finaliseAbandonedAttack(BASESAVEID, "test")).toBe("finalised");

    expect(upsert).toHaveBeenCalledTimes(1);
    const row = upsert.mock.calls[0]![1];
    expect(row).toMatchObject({ userid: ATTACKER, wmid: 11, level: 35, slot: "last", baseid: defender.baseid });
    expect(row.plan).toEqual({ v: 1, tick: landedBattle().tick, events: LOG.events });
  }, REPLAY_TIMEOUT_MS);

  test("an auto-attack's landing never does, and its report does not say the attacker left", async () => {
    asKozuCamp();
    await arm();

    const landed = await landCheckpointedAttack(BASESAVEID, "auto-attack", { left: false, recordPlan: false });

    expect(landed.status).toBe("finalised");
    expect(landed.landed?.damageAfter).toBe(defender.damage);
    expect(landed.landed?.fought.events).toEqual(LOG.events);
    expect(defender.attackreport).not.toContain("Left the attack");
    expect(upsert).not.toHaveBeenCalled();
  }, REPLAY_TIMEOUT_MS);

  test("a camp already damaged before the attack keeps the old plan (patch 8.2)", async () => {
    asKozuCamp();
    // One building below full health before the attack began.
    defender.buildinghealthdata = { "1": 1 };
    await arm();

    expect(await finaliseAbandonedAttack(BASESAVEID, "test")).toBe("finalised");
    expect(upsert).not.toHaveBeenCalled();
  }, REPLAY_TIMEOUT_MS);

  test("an attack on anything but a camp leaves no plan", async () => {
    await arm();
    expect(await finaliseAbandonedAttack(BASESAVEID, "test")).toBe("finalised");
    expect(upsert).not.toHaveBeenCalled();
  }, REPLAY_TIMEOUT_MS);
});

describe("the Kozu Town Hall an abandoned attack brings down (issue #204)", () => {
  /** A Kozu camp of nothing but its Town Hall, which 300 Pokeys flatten. */
  const asKozuHall = () =>
    Object.assign(defender, {
      wmid: 11,
      level: 35,
      buildingdata: { "0": structuredClone(sandbox.buildingdata["0"]) },
      achievements: null,
    });
  const kozuCrusher = () => (userSave.achievements as { c?: Record<string, unknown> } | undefined)?.c?.["10"];

  test("counts towards the attacker's Kozu Crusher", async () => {
    asKozuHall();
    userSave.achievements = { v: 1, s: {}, c: {}, backfilledAt: 1 };
    await arm({ tick: LATE });

    expect(await finaliseAbandonedAttack(BASESAVEID, "test")).toBe("finalised");

    expect(defender.buildinghealthdata["0"]).toBe(0);
    expect(kozuCrusher()).toMatchObject({ shiny: 10 });
  }, REPLAY_TIMEOUT_MS);

  test("an auto-attack's landing counts too", async () => {
    asKozuHall();
    userSave.achievements = { v: 1, s: {}, c: {}, backfilledAt: 1 };
    await arm({ tick: LATE });

    const landed = await landCheckpointedAttack(BASESAVEID, "auto-attack", { left: false, recordPlan: false });

    expect(landed.status).toBe("finalised");
    expect(kozuCrusher()).toMatchObject({ shiny: 10 });
  }, REPLAY_TIMEOUT_MS);

  test("another tribe's camp counts nothing", async () => {
    asKozuHall();
    defender.wmid = 21;
    userSave.achievements = { v: 1, s: {}, c: {}, backfilledAt: 1 };
    await arm({ tick: LATE });

    expect(await finaliseAbandonedAttack(BASESAVEID, "test")).toBe("finalised");

    expect(kozuCrusher()).toBeUndefined();
  }, REPLAY_TIMEOUT_MS);
});

describe("when finalisation runs", () => {
  test("the sweep recovers the last checkpoint after ten-second progress updates stop", async () => {
    setSystemTime(new Date("2026-11-29T04:00:00Z"));
    try {
      const startedat = now();
      for (const [elapsed, tick] of [[10, 800], [20, 1600], [37, TICK]] as const) {
        setSystemTime(new Date((startedat + elapsed) * 1000));
        await arm({ startedat, at: now(), tick });
      }
      const expected = landedBattle();

      // Silence does not expire a live attack. Recovery waits for the full
      // window and lands the last received log to its tick, however much
      // longer the window ran: never a second the wall time might have added.
      setSystemTime(new Date((startedat + attackWindowSeconds() - 1) * 1000));
      expect(await finaliseExpiredAttacks()).toBe(0);
      expect(defender.attackid).toBe(ATTACK_ID);
      setSystemTime(new Date((startedat + attackWindowSeconds()) * 1000));
      expect(await finaliseExpiredAttacks()).toBe(1);
      expect(defender.damage).toBe(Math.trunc(expected.damage));
      expect(defender.buildinghealthdata).toEqual(expected.buildinghealthdata);
      const seconds = Math.floor(expected.tick / 80);
      expect(defender.attackreport).toContain(`${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")} Left the attack`);
      expect(userSave.monsters.housed).toEqual({ C1: 0 });
      expect(outpost.monsters.housed).toEqual({ C1: 50 });
      expect(userSave.resources.r2).toBe(1_000_000 - 100_000);
      expect(defender.attackid).toBe(0);
      expect(store.has(attackCheckpointKey(BASESAVEID))).toBe(false);
      expect(await finaliseExpiredAttacks()).toBe(0);
    } finally {
      setSystemTime();
    }
  }, REPLAY_TIMEOUT_MS);

  test("the attacker's own load finishes their attack, window or not", async () => {
    await arm();
    expect(await finaliseAttacksFor(ATTACKER, "build")).toBe(1);
    expect(defender.attackid).toBe(0);
  }, REPLAY_TIMEOUT_MS);

  test("the attacker's reload waits for the save their leaving page sent, then never serves the attack undone", async () => {
    await arm();
    // The keepalive save holds the lock while it lands; it lets go 300 ms later.
    await acquireFinalLock(BASESAVEID);
    const started = Date.now();
    setTimeout(() => void releaseFinalLock(BASESAVEID), 300);

    await finaliseBeforeLoad(ATTACKER, "build");

    // It waited rather than skip the attack as busy, and by the time it read
    // the rows the attack was landed (here by the load itself, the stand-in
    // save having written nothing): the monsters spent, the row freed.
    expect(Date.now() - started).toBeGreaterThanOrEqual(250);
    expect(defender.attackid).toBe(0);
    expect(userSave.monsters.housed.C1).toBeLessThan(200);
  }, REPLAY_TIMEOUT_MS);

  test("the defender's load waits for the attacker's window to close", async () => {
    await arm();
    expect(await finaliseAttacksFor(DEFENDER_OWNER, "build")).toBe(0);
    expect(defender.attackid).toBe(ATTACK_ID);

    store.clear();
    sets.clear();
    await arm({ startedat: now() - attackWindowSeconds() });
    expect(await finaliseAttacksFor(DEFENDER_OWNER, "build")).toBe(1);
  }, REPLAY_TIMEOUT_MS);

  test("a stranger's load touches nothing", async () => {
    await arm({ startedat: now() - attackWindowSeconds() });
    expect(await finaliseAttacksFor(31337, "build")).toBe(0);
  }, REPLAY_TIMEOUT_MS);

  test("a new attack on the row finishes the expired one first", async () => {
    await arm();
    await finaliseExpiredOnBase(defender.baseid);
    expect(defender.attackid).toBe(ATTACK_ID);

    await arm({ startedat: now() - attackWindowSeconds() });
    await finaliseExpiredOnBase(defender.baseid);
    expect(defender.attackid).toBe(0);
  }, REPLAY_TIMEOUT_MS);
});

describe("a new attack over one that could not land yet (22 Nov 2026)", () => {
  test.each(["load", "timeout", "replay"] as const)("a landing that fails (%s) holds the row until one lands", async (how) => {
    await arm({ startedat: now() - attackWindowSeconds() });
    replayFails = how;
    try {
      // The next attacker's load.
      await finaliseExpiredOnBase(defender.baseid);
    } finally {
      replayFails = null;
    }
    expect(defender.attackid).toBe(ATTACK_ID);
    expect(await unlandedAttackOn(defender as never)).toMatchObject({ attackid: ATTACK_ID });

    await finaliseExpiredOnBase(defender.baseid);
    expect(defender.attackid).toBe(0);
    expect(await unlandedAttackOn(defender as never)).toBeNull();
  }, REPLAY_TIMEOUT_MS);

  test("a camp being fought now is held too: its row lists no attacks to tell by", async () => {
    await arm();
    expect(await unlandedAttackOn(defender as never)).toMatchObject({ attackid: ATTACK_ID });
  });
});

describe("an attack the server cannot land in two minutes past its window (owner, 28 Dec 2026)", () => {
  const LAST_CHANCE = attackWindowSeconds() + LANDING_HOLD_SECONDS;
  const asYard = (type: string, mapversion: number) => Object.assign(defender, { type, mapversion });

  test.each([
    ["a Map Room 2 main yard", "main", 2],
    ["a Map Room 1 main yard", "main", 1],
    ["an outpost", "outpost", 2],
  ])("%s: the defender loses nothing and has the yard back, the monsters flung stay spent", async (_name, type, mapversion) => {
    asYard(type, mapversion);
    replayFails = "timeout";
    try {
      const startedat = now() - LAST_CHANCE + 5;
      await arm({ startedat });
      expect(await finaliseExpiredAttacks()).toBe(0);
      expect(defender.attackid).toBe(ATTACK_ID);
      const before = structuredClone(defender);
      // The wait after a missed deadline never outlasts it.
      setSystemTime(new Date((startedat + LAST_CHANCE) * 1000));
      await finaliseExpiredAttacks();

      expect(defender).toEqual({ ...before, attackid: 0 });
    } finally {
      replayFails = null;
      setSystemTime();
    }
    // 300 flung: home's 200 and 100 of the outpost's 150. The bomb is charged, nothing is won.
    expect(userSave.monsters.housed).toEqual({ C1: 0 });
    expect(outpost.monsters.housed).toEqual({ C1: 50 });
    expect(userSave.resources).toEqual({ r1: 1_000_000, r2: 900_000, r3: 1_000_000, r4: 1_000_000 });
    expect(userSave.points).toBeUndefined();
    expect(store.has(attackCheckpointKey(BASESAVEID))).toBe(false);
    expect(store.has(attackSessionKey(BASESAVEID))).toBe(false);

    // Once: nothing left to spend them again. The page, back too late, is told.
    expect(await finaliseAbandonedAttack(BASESAVEID, "test")).toBe("none");
    const late = await lateYardAnswer(
      attacker() as never,
      { baseid: defender.baseid, basesaveid: BASESAVEID, over: 1, attackid: String(ATTACK_ID) } as never,
      BASESAVEID,
      attackNotBoundErr("no-session")
    );
    expect(late).toMatchObject({ alreadysaved: 1, landedbattle: { calledoff: 1, sent: 300, lost: 300 } });
    expect(outpost.monsters.housed).toEqual({ C1: 50 });
  }, REPLAY_TIMEOUT_MS);

  test("a camp, which no owner waits for, still lands when it can", async () => {
    await arm({ startedat: now() - LAST_CHANCE });
    expect(await finaliseExpiredAttacks()).toBe(1);
    expect(defender.damage).toBeGreaterThan(0);
    expect(outpost.monsters.housed).toEqual({ C1: 50 });
  }, REPLAY_TIMEOUT_MS);

  test("a camp whose replay fails even then is given up, its monsters spent", async () => {
    await arm({ startedat: now() - LAST_CHANCE });
    replayFails = "replay";
    try {
      expect(await finaliseAbandonedAttack(BASESAVEID, "test")).toBe("stale");
    } finally {
      replayFails = null;
    }
    expect(defender).toMatchObject({ attackid: 0, damage: 0 });
    expect(outpost.monsters.housed).toEqual({ C1: 50 });
  }, REPLAY_TIMEOUT_MS);
});

describe("a landing that ran past its deadline is not retried on every load (patch 9.5)", () => {
  beforeEach(() => {
    replayAsks = 0;
  });

  test("the attacker's next loads leave it until the wait is over, then land it", async () => {
    await arm();
    replayFails = "timeout";
    try {
      await finaliseBeforeLoad(ATTACKER, "build");
    } finally {
      replayFails = null;
    }
    expect(replayAsks).toBe(1);
    const mark = store.get(landingRetryKey(BASESAVEID));
    expect(mark?.split(":").slice(0, 2)).toEqual([String(ATTACK_ID), "1"]);

    // Reload after reload: no new 20 s replay, the checkpoint stays for later.
    await finaliseBeforeLoad(ATTACKER, "build");
    expect(await finaliseAttacksFor(ATTACKER, "build", false)).toBe(0);
    expect(replayAsks).toBe(1);
    expect(store.has(attackCheckpointKey(BASESAVEID))).toBe(true);
    expect(defender.attackid).toBe(ATTACK_ID);

    // The wait over, the next load lands it, as the finaliser always did.
    store.set(landingRetryKey(BASESAVEID), `${ATTACK_ID}:1:${now() - 1}`);
    expect(await finaliseAttacksFor(ATTACKER, "build", false)).toBe(1);
    expect(replayAsks).toBe(2);
    expect(defender.attackid).toBe(0);
  }, REPLAY_TIMEOUT_MS);

  test("an attack about to start still tries it first, so its monsters are spent before they are counted", async () => {
    await arm();
    replayFails = "timeout";
    try {
      await finaliseBeforeLoad(ATTACKER, "build");
    } finally {
      replayFails = null;
    }
    expect(replayAsks).toBe(1);
    // An attack load (and a Repeat, `ownAttacks.ts`) does not wait.
    await finaliseAttacksFor(ATTACKER, "attack");
    expect(replayAsks).toBe(2);
    expect(defender.attackid).toBe(0);
    expect(userSave.monsters.housed.C1).toBeLessThan(200);
  }, REPLAY_TIMEOUT_MS);

  test("the sweep waits too, never as long as the two minutes the server has", async () => {
    await arm({ startedat: now() - attackWindowSeconds() });
    replayFails = "timeout";
    try {
      expect(await finaliseExpiredAttacks()).toBe(0);
      expect(replayAsks).toBe(1);
      expect(await finaliseExpiredAttacks()).toBe(0);
      expect(replayAsks).toBe(1);
      store.set(landingRetryKey(BASESAVEID), `${ATTACK_ID}:1:${now() - 1}`);
      expect(await finaliseExpiredAttacks()).toBe(0);
      expect(replayAsks).toBe(2);
    } finally {
      replayFails = null;
    }
    const [, timeouts, notBefore] = (store.get(landingRetryKey(BASESAVEID)) ?? "").split(":").map(Number);
    expect(timeouts).toBe(2);
    expect(notBefore! - now()).toBeLessThanOrEqual(ROW_RETRY_SECONDS);
    expect(ROW_RETRY_SECONDS).toBeLessThan(LANDING_HOLD_SECONDS);
  }, REPLAY_TIMEOUT_MS);

  test("a worker that failed to load, or another attack on the row, is not held back", async () => {
    await arm();
    replayFails = "load";
    try {
      await finaliseBeforeLoad(ATTACKER, "build");
    } finally {
      replayFails = null;
    }
    expect(store.has(landingRetryKey(BASESAVEID))).toBe(false);
    // A wait marked for an older attack on the row does not hold this one.
    store.set(landingRetryKey(BASESAVEID), `${ATTACK_ID - 1}:3:${now() + 600}`);
    expect(await finaliseAttacksFor(ATTACKER, "build", false)).toBe(1);
    expect(replayAsks).toBe(2);
  }, REPLAY_TIMEOUT_MS);
});

describe("an attack left with nothing fought", () => {
  /** An open attack by `attackerid` with no checkpoint: nothing was dropped (#79). */
  const open = (attackerid = ATTACKER, attackid = ATTACK_ID) => {
    store.set(
      attackSessionKey(BASESAVEID),
      JSON.stringify({ attackerid, attackid, startedat: now() - 30, entryHoused: {} })
    );
    store.set(attackerSessionKey(attackerid), String(BASESAVEID));
  };

  test("the attacker's next load frees the target at once and ends the session", async () => {
    open();
    await finaliseBeforeLoad(ATTACKER, "build");
    expect(defender.attackid).toBe(0);
    expect(store.has(attackSessionKey(BASESAVEID))).toBe(false);
    expect(store.has(attackerSessionKey(ATTACKER))).toBe(false);
  });

  test("an attack with a checkpoint is the finaliser's, never released unwritten", async () => {
    await arm();
    store.set(attackerSessionKey(ATTACKER), String(BASESAVEID));
    expect(await releaseUnfoughtAttackOf(ATTACKER)).toBe(false);
    expect(defender.attackid).toBe(ATTACK_ID);
    expect(store.has(attackSessionKey(BASESAVEID))).toBe(true);
  });

  test("a newer attack on the row by someone else keeps its attackid", async () => {
    open();
    defender.attackid = ATTACK_ID + 1;
    expect(await releaseUnfoughtAttackOf(ATTACKER)).toBe(true);
    expect(defender.attackid).toBe(ATTACK_ID + 1);
  });

  test("a session that names another attacker is left alone", async () => {
    open(31337);
    store.set(attackerSessionKey(ATTACKER), String(BASESAVEID));
    expect(await releaseUnfoughtAttackOf(ATTACKER)).toBe(false);
    expect(defender.attackid).toBe(ATTACK_ID);
    expect(store.has(attackSessionKey(BASESAVEID))).toBe(true);
    expect(store.has(attackerSessionKey(ATTACKER))).toBe(false);
  });

  test("waits out a save that holds the lock", async () => {
    open();
    expect(await acquireFinalLock(BASESAVEID)).toBe(true);
    expect(await releaseUnfoughtAttackOf(ATTACKER)).toBe(false);
    expect(defender.attackid).toBe(ATTACK_ID);
  });

  test("a player with no attack of their own touches nothing", async () => {
    expect(await releaseUnfoughtAttackOf(ATTACKER)).toBe(false);
    expect(defender.attackid).toBe(ATTACK_ID);
    expect(flush).not.toHaveBeenCalled();
  });
});


describe("the champion's learning brain (issue #219)", () => {
  // A Gorgo with twenty Pokeys: Krallen's loot-first stage leaves a brain little to choose.
  const FROZEN = { "1": { tower: 0, loot: 120, finish: 0, focus: 60, threat: 0 } };
  const FORGED = { tower: 200, loot: -200, finish: 200, focus: -200, threat: -200 };
  const gorgoLog = (b?: Record<string, number>): Log => ({
    v: 1,
    seed: LOG.seed,
    events: [
      {
        kind: "fling",
        t: 480,
        x: -615,
        y: 115,
        r: 300,
        monsters: { C1: 20 },
        champion: { t: 1, l: 5, ...(b && { b }) },
      },
    ],
  });
  const gorgo = (extra: Record<string, unknown> = {}) => ({ t: 1, l: 5, hp: 150_000, status: 0, ...extra });

  test("the champion that fought learns from the server's battle, once", async () => {
    const { learnHabits } = await import("../../game-rules/combat/index.js");
    userSave.champion = [gorgo({ b: FROZEN["1"], bs: { n: 4, hyb: 0.2 } })];
    await arm({ tick: LATE, championBrains: FROZEN, flinglog: gorgoLog() });
    const expected = landedBattle(LATE, gorgoLog(FROZEN["1"]));
    const lesson = expected.lessons!.find((one) => one.t === 1)!;
    expect(lesson.picks).toBeGreaterThan(0);
    // Gorgo has habits (champion modes round 2): its old brain goes, its count stays.
    const learned = learnHabits(undefined, undefined, lesson, "hybrid", { n: 4, hyb: 0.2 });

    expect(await finaliseAbandonedAttack(BASESAVEID, "test")).toBe("finalised");
    expect(userSave.champion[0]).toMatchObject({ t: 1, l: 5, h: learned.book, hs: learned.stats });
    expect(userSave.champion[0].hs.n).toBe(5);
    expect(userSave.champion[0].b).toBeUndefined();
    expect(userSave.champion[0].bs).toBeUndefined();

    // A second landing finds nothing, so nothing is learned twice.
    const after = structuredClone(userSave.champion);
    expect(await finaliseAbandonedAttack(BASESAVEID, "test")).toBe("none");
    expect(userSave.champion).toEqual(after);
  }, REPLAY_TIMEOUT_MS);

  test("the battle is fought with the brain frozen at launch, never the log's or the live one", async () => {
    // The live brain moved on since launch, and the log claims another.
    userSave.champion = [gorgo({ b: { tower: -200, loot: -200, finish: 0, focus: 0, threat: 0 } })];
    await arm({ tick: LATE, championBrains: FROZEN, flinglog: gorgoLog(FORGED) });
    const frozen = landedBattle(LATE, gorgoLog(FROZEN["1"]));
    const forged = landedBattle(LATE, gorgoLog(FORGED));
    // The test means something only if the brains fight differently.
    expect(forged.buildinghealthdata).not.toEqual(frozen.buildinghealthdata);

    expect(await finaliseAbandonedAttack(BASESAVEID, "test")).toBe("finalised");
    expect(defender.buildinghealthdata).toEqual(frozen.buildinghealthdata);
  }, REPLAY_TIMEOUT_MS);

  test("an attack launched before brains existed replays with none and still counts", async () => {
    userSave.champion = [gorgo()];
    await arm({ tick: LATE, flinglog: gorgoLog(FORGED) });
    const plain = landedBattle(LATE, gorgoLog());

    expect(await finaliseAbandonedAttack(BASESAVEID, "test")).toBe("finalised");
    expect(defender.buildinghealthdata).toEqual(plain.buildinghealthdata);
    // Its first attack in a Mode only sets the baseline: no habit yet.
    expect(userSave.champion[0].h).toEqual({});
    expect(userSave.champion[0].hs).toMatchObject({ n: 1, hyb: { n: 1 } });
  }, REPLAY_TIMEOUT_MS);
});

describe("the defence replay an abandoned attack lands (issue #359)", () => {
  /** The defender as another player's Map Room 2 main yard, its attack load kept. */
  const asPlayerYard = async ({ keepLoad = true } = {}) => {
    Object.assign(defender, { type: "main", mapversion: 2, damage: 4 });
    if (keepLoad) await keepDefenceReplayLoad(BASESAVEID, ATTACK_ID, defenceReplayLoadOf(sandbox));
  };

  test("is recorded once, as left, to the moment the attacker left", async () => {
    await asPlayerYard();
    await arm();

    expect(await finaliseAbandonedAttack(BASESAVEID, "test")).toBe("finalised");

    expect(replays).toHaveLength(1);
    const row = replays[0]!;
    expect(row).toMatchObject({
      defender_userid: DEFENDER_OWNER,
      baseid: defender.baseid,
      map_version: 2,
      attacker_userid: ATTACKER,
      attacker_username: "yardtester",
      damage_before: 4,
      damage_after: defender.damage,
      attacker_left: true,
    });
    const payload = decodeReplay(row.replay);
    expect(payload).toMatchObject({ seed: LOG.seed, levels: { C1: 3 } });
    expect(payload.tick).toBe(TICK);
    expect(payload.load.attackerlevel).toBe(LEVEL);
    expect(payload.load.basename).toBe(sandbox.basename);
    expect(payload.load).not.toHaveProperty("credits");

    // Played again from what was stored, it is the battle that landed.
    const again = replayAbandonedAttack(defenceReplayInput(payload));
    expect(Math.trunc(again.damage)).toBe(defender.damage);
    expect(again.buildinghealthdata).toEqual(defender.buildinghealthdata);

    // The kept load goes with the checkpoint, and a second pass records nothing.
    expect(store.has(defenceReplayLoadKey(BASESAVEID))).toBe(false);
    expect(await finaliseAbandonedAttack(BASESAVEID, "test")).toBe("none");
    expect(replays).toHaveLength(1);
  }, REPLAY_TIMEOUT_MS);

  test("its owner is told once, as a Map Room 1 player is, the notice carrying the replay (#361)", async () => {
    await asPlayerYard();
    await arm();

    expect(await finaliseAbandonedAttack(BASESAVEID, "test")).toBe("finalised");
    expect(await finaliseAbandonedAttack(BASESAVEID, "test")).toBe("none");

    expect(notices).toEqual([
      expect.objectContaining({
        userid: 0,
        targetid: DEFENDER_OWNER,
        messagetype: "yardattacked",
        subject: "yardtester attacked your yard",
        coords: null,
        baseid: defender.baseid,
        replayid: 1,
      }),
    ]);
  }, REPLAY_TIMEOUT_MS);

  test("after Redis lost the kept load, the row is written with no replay", async () => {
    await asPlayerYard({ keepLoad: false });
    await arm();

    expect(await finaliseAbandonedAttack(BASESAVEID, "test")).toBe("finalised");

    expect(replays).toHaveLength(1);
    expect(replays[0]).toMatchObject({ replay: null, replay_bytes: 0, attacker_left: true });
  }, REPLAY_TIMEOUT_MS);

  test("a load kept for another attack on the yard is not this one's", async () => {
    await asPlayerYard({ keepLoad: false });
    await keepDefenceReplayLoad(BASESAVEID, ATTACK_ID + 1, defenceReplayLoadOf(sandbox));
    await arm();

    expect(await finaliseAbandonedAttack(BASESAVEID, "test")).toBe("finalised");

    expect(replays[0]).toMatchObject({ replay: null });
  }, REPLAY_TIMEOUT_MS);

  // The stand-in rows change in place and cannot roll back, so the next pass,
  // which lands it once, is `baseSave.landing.db.test.ts`'s, on a real database.
  test("a landing that fails before its commit records none, and tells nobody", async () => {
    await asPlayerYard();
    await arm();
    // The landing's write fails: it rolls back, and nothing of it may stay.
    flush.mockImplementationOnce(async () => {
      throw new Error("connection reset");
    });

    await expect(finaliseAbandonedAttack(BASESAVEID, "test")).rejects.toThrow("connection reset");
    expect(replays).toEqual([]);
    expect(notices).toEqual([]);
  }, REPLAY_TIMEOUT_MS);

  // Map Room 1, outposts and own yards are refused by the same gate on the
  // save's landing (`baseSave.attack.test.ts`) and in `recordDefenceReplay.test.ts`.
  test("a camp is not recorded", async () => {
    await arm();
    expect(await finaliseAbandonedAttack(BASESAVEID, "test")).toBe("finalised");

    expect(replays).toEqual([]);
  }, REPLAY_TIMEOUT_MS);
});

describe("a countdown the attack's catch-up finishes", () => {
  test("a finished Flinger upgrade raises the yard's flinger level and drops its owner's cached sight", async () => {
    Object.assign(defender, { type: "main", mapversion: 2, attacks: [], userid: DEFENDER_OWNER, flinger: 3 });
    // Saved 60 s ago with 30 s of a level 3 to 4 upgrade left: done by the time the attack lands.
    defender.buildingdata["594"] = { ...defender.buildingdata["594"], l: 3, cU: 30, cL: 32_400 };
    store.set(`sight:${DEFENDER_OWNER}`, JSON.stringify({ sources: [], revealed: [] }));
    await arm();

    expect(await withClock([], () => finaliseAbandonedAttack(BASESAVEID, "test"))).toBe("finalised");

    expect(defender.buildingdata["594"].l).toBe(4);
    expect(defender.flinger).toBe(4);
    expect(store.has(`sight:${DEFENDER_OWNER}`)).toBe(false);
  }, REPLAY_TIMEOUT_MS);

  // The faults W1 and W2 of `docs/design/yard-clock.md` §6, with YARD_CLOCK_ATTACKS off and on.
  test("off: a repair that ran while nobody had the outpost open is lost when an attack lands (W1)", async () => {
    Object.assign(defender, { type: "outpost", mapversion: 2, savetime: now() - 2 * 3_600 });
    // Any repair takes an hour at most, so this one was over an hour ago.
    defender.buildingdata["594"] = { ...defender.buildingdata["594"], l: 3, cU: 900, hp: 1, rE: 1 };
    defender.buildinghealthdata = { "594": 1 };
    await arm();

    expect(await withClock([], () => finaliseAbandonedAttack(BASESAVEID, "test"))).toBe("finalised");

    // Still at most at the health it had two hours ago, its upgrade not a second further.
    expect(defender.buildinghealthdata["594"]).toBeLessThanOrEqual(1);
    expect(defender.buildingdata["594"]).toMatchObject({ l: 3, cU: 900, rE: 1 });
  }, REPLAY_TIMEOUT_MS);

  test("off: an upgrade the landing finishes pays its owner no points (W2)", async () => {
    Object.assign(defender, { type: "main", mapversion: 2, points: "0" });
    defender.buildingdata["594"] = { ...defender.buildingdata["594"], l: 3, cU: 30 };
    await arm();

    expect(await withClock([], () => finaliseAbandonedAttack(BASESAVEID, "test"))).toBe("finalised");

    expect(defender.buildingdata["594"].l).toBe(4);
    expect(defender.points).toBe("0");
  }, REPLAY_TIMEOUT_MS);

  // How it lands is in the attack's own entry: a restart with the switch turned, either way, changes nothing for it.
  test.each([[["attacks"]], [[]]] as const)("settled at its start, the switch now %p: the landing finishes nothing, so the owner's next load does and is paid; a building that was hit keeps its time (W1, W2)", async (on) => {
    // Attacked at the moment it was caught up, landed past its window, its two minutes not yet over: every job below was.
    const start = now() - 560;
    Object.assign(defender, { type: "main", mapversion: 2, points: "0", savetime: start, storedata: {}, attacks: [{ name: "a", starttime: start, asof: start }] });
    for (const building of Object.values<Record<string, any>>(defender.buildingdata)) {
      if (Number(building.l) > 0 && !building.cB && !building.cF && building.t !== 14) {
        // A level below, so that every upgrade is one the game knows, with its points.
        Object.assign(building, { l: Math.max(1, building.l - 1), cU: 500 });
      }
    }
    const levels = Object.fromEntries(Object.entries<Record<string, any>>(defender.buildingdata).map(([id, one]) => [id, one.l]));
    await arm({ startedat: start });

    expect(await withClock(on, () => finaliseAbandonedAttack(BASESAVEID, "test"))).toBe("finalised");

    expect(defender.savetime).toBe(start);
    expect(defender.points).toBe("0");
    const jobs = Object.entries<Record<string, any>>(defender.buildingdata).filter(([, one]) => one.cU);
    const hit = jobs.filter(([id]) => id in defender.buildinghealthdata);
    expect(hit.length).toBeGreaterThan(0);
    expect(jobs.length).toBeGreaterThan(hit.length);
    for (const [id, one] of jobs) expect(one).toMatchObject({ cU: 500, l: levels[id] });

    const { catchUpYard } = await import("../yard/catchUp.js");
    const done = catchUpYard(defender as never, now()).filter((job) => job.kind === "upgrade");
    expect(done).toHaveLength(jobs.length - hit.length);
    expect(Number(defender.points)).toBeGreaterThan(0);
    for (const [id] of hit) expect(defender.buildingdata[id]).toMatchObject({ cU: 500, l: levels[id] });
  }, REPLAY_TIMEOUT_MS);

  test("started before the switch was turned on: lands the old way", async () => {
    Object.assign(defender, { type: "main", mapversion: 2, points: "0", attacks: [{ name: "a", starttime: now() - 60 }] });
    defender.buildingdata["594"] = { ...defender.buildingdata["594"], l: 3, cU: 30 };
    await arm();
    expect(await withClock(["attacks"], () => finaliseAbandonedAttack(BASESAVEID, "test"))).toBe("finalised");
    expect(defender.buildingdata["594"].l).toBe(4);
    expect(defender.savetime).toBeGreaterThanOrEqual(now() - 2);
  }, REPLAY_TIMEOUT_MS);

  test("the owner has used the yard since: nothing of the attack lands, and the yard is let go", async () => {
    const start = now() - 7_200;
    const used = now() - 600;
    Object.assign(defender, { type: "main", mapversion: 2, points: "77", savetime: used, storedata: {}, attacks: [{ name: "a", starttime: start, asof: start, fought: true }] });
    // Started after the battle: a late landing used to pause it with 6,600 s more than it takes.
    defender.buildingdata["594"] = { ...defender.buildingdata["594"], cU: 3_600 };
    const before = structuredClone(defender);
    await arm({ startedat: start });
    // Switched off or on by then: the row says how it lands.
    for (const on of [["attacks"], []] as const) {
      expect(await withClock(on, () => finaliseAbandonedAttack(BASESAVEID, "test"))).toBe(on.length ? "stale" : "none");
    }
    expect(defender).toEqual({ ...before, attackid: 0 });
    expect(store.has(attackCheckpointKey(BASESAVEID))).toBe(false);
  }, REPLAY_TIMEOUT_MS);

  test("on: a wild camp lands as before, its 12 hours to regrow counted from the landing", async () => {
    await arm();
    expect(await withClock(["attacks", "store"], () => finaliseAbandonedAttack(BASESAVEID, "test"))).toBe("finalised");
    expect(defender.savetime).toBeGreaterThanOrEqual(now() - 2);
  }, REPLAY_TIMEOUT_MS);

  test("the silent comparison sees both, by their causes", async () => {
    Object.assign(defender, { type: "outpost", mapversion: 2, savetime: now() - 2 * 3_600 });
    defender.buildingdata["594"] = { ...defender.buildingdata["594"], l: 3, cU: 900, hp: 1, rE: 1 };
    defender.buildinghealthdata = { "594": 1 };
    await arm();
    const { points, failed } = await watchedHour(() => finaliseAbandonedAttack(BASESAVEID, "test"));
    expect(failed).toBe(0);
    expect(points.landing).toMatchObject({ compared: 1, unexplained: 0, causes: { D2: 1 } });
  }, REPLAY_TIMEOUT_MS);

  test("a wild camp's flinger column is left alone", async () => {
    defender.flinger = 7;
    await arm();

    expect(await finaliseAbandonedAttack(BASESAVEID, "test")).toBe("finalised");

    expect(defender.flinger).toBe(7);
  }, REPLAY_TIMEOUT_MS);
});

describe("the hatch quest when the server finishes the attack (patch 7.8)", () => {
  /** A daily set holding one "hatch N of `monster`" quest at 0, for today. */
  const hatchQuest = (monster: string, need: number) => ({
    v: 1,
    daily: {
      period: new Date(now() * 1000).toISOString().slice(0, 10),
      swaps: 0,
      bonus: false,
      quests: [{ slot: 0, kind: "hatchMonster", variant: monster, need, have: 0, claimed: false, rewards: [] }],
    },
  });
  const hatchHave = () => (userSave.dailyquests as { daily: { quests: { have: number }[] } }).daily.quests[0].have;

  test("monsters that finish hatching during the attack count once, and no later catch-up counts them again", async () => {
    const { catchUpYard } = await import("../yard/catchUp.js");
    const { jobQuestEvents } = await import("../quests/hooks.js");
    // The attack began two minutes ago, the yard caught up as it began; a
    // queue of 4 Pokeys (8 s each at academy level 3) all hatch while it runs.
    await arm({ startedat: now() - 120 });
    userSave.type = "main";
    userSave.dailyquests = hatchQuest("C1", 50);
    userSave.buildingdata = {
      "1": { id: 1, t: 15, l: 6 },
      "2": { id: 2, t: 15, l: 6 },
      "3": { id: 3, t: 15, l: 6 },
      "4": { id: 4, t: 15, l: 6 },
      "9": { id: 9, t: 13, l: 3 },
    };
    userSave.savetime = now() - 120;
    userSave.monsters = {
      saved: now() - 120,
      housed: { C1: 200 },
      h: [["", 0, [["C1", 4, 3]]]],
      hid: [9],
      hstage: [0],
      hcc: [],
    };

    expect(await finaliseAbandonedAttack(BASESAVEID, "test")).toBe("finalised");

    // All four hatched and were flung with the rest (300 flung: home's 204, the outpost's 96).
    expect(userSave.monsters.housed).toEqual({ C1: 0 });
    expect(outpost.monsters.housed).toEqual({ C1: 54 });
    expect(hatchHave()).toBe(4);
    // The landing moved the production clock, so the owner's next catch-up finds none of them.
    expect(userSave.monsters.saved).toBeGreaterThanOrEqual(now() - 1);
    expect(jobQuestEvents(catchUpYard(userSave as never, now()))).toEqual({});

    // A second finalisation finds nothing and counts nothing.
    expect(await finaliseAbandonedAttack(BASESAVEID, "test")).toBe("none");
    expect(hatchHave()).toBe(4);
  }, REPLAY_TIMEOUT_MS);
});

describe("the dashboard's monster counts (owner, 23 Nov 2026)", () => {
  const asKozuCamp = () => Object.assign(defender, { wmid: 11, level: 35 });

  test("an abandoned attack is counted once, from the finaliser's replay", async () => {
    asKozuCamp();
    userSave.mapversion = 2;
    await arm();
    const expected = landedBattle();

    expect(await finaliseAbandonedAttack(BASESAVEID, "test")).toBe("finalised");
    expect(await finaliseAbandonedAttack(BASESAVEID, "test")).toBe("none");
    await settle();

    expect(usage).toHaveLength(1);
    const pokeys = expected.attackers!.find((row) => row.monsterId === "C1")!;
    expect(usage[0]).toMatchObject({
      attackerUserid: ATTACKER,
      attackId: ATTACK_ID,
      mode: "camp",
      arena: "mr2",
      tribe: "kozu",
      campLevel: 35,
      repeat: false,
      defenderUserid: null,
      monsters: { C1: { l: 3, f: 300, x: pokeys.lost } },
      champions: [{ c: "G5", l: 5 }],
      damageBefore: 0,
      damageAfter: defender.damage,
      replayed: true,
      assumed: false,
    });
  }, REPLAY_TIMEOUT_MS);

  test("a Repeat attack is marked as one", async () => {
    asKozuCamp();
    userSave.mapversion = 2;
    await arm();

    await landCheckpointedAttack(BASESAVEID, "auto-attack", { left: false, recordPlan: false, repeat: true });
    await settle();

    expect(usage).toHaveLength(1);
    expect(usage[0]).toMatchObject({ repeat: true, mode: "camp" });
  }, REPLAY_TIMEOUT_MS);

  test("a replay past its deadline counts nothing; the pass that lands it counts it once", async () => {
    await arm({ startedat: now() - attackWindowSeconds() });
    replayFails = "timeout";
    try {
      await finaliseExpiredOnBase(defender.baseid);
    } finally {
      replayFails = null;
    }
    await settle();
    expect(usage).toHaveLength(0);

    expect(await finaliseAbandonedAttack(BASESAVEID, "test")).toBe("finalised");
    await settle();
    expect(usage).toHaveLength(1);
  }, REPLAY_TIMEOUT_MS);

  test("a count that fails to write costs the landing nothing", async () => {
    usageFails = true;
    await arm();

    expect(await finaliseAbandonedAttack(BASESAVEID, "test")).toBe("finalised");
    await settle();

    expect(defender.attackid).toBe(0);
    expect(store.has(attackCheckpointKey(BASESAVEID))).toBe(false);
    expect(usage).toHaveLength(0);
  }, REPLAY_TIMEOUT_MS);

  test("an attack on a player's yard names its owner", async () => {
    Object.assign(defender, { type: "main" });
    await arm();

    expect(await finaliseAbandonedAttack(BASESAVEID, "test")).toBe("finalised");
    await settle();

    expect(usage[0]).toMatchObject({ mode: "player", arena: "mr1", defenderUserid: DEFENDER_OWNER, baseType: "main" });
  }, REPLAY_TIMEOUT_MS);
});

const { lateYardAnswer } = await import("./lateYardSave.js");
const { landedResultKey } = await import("./landedResult.js");
const { attackNotBoundErr } = await import("../../errors/errors.js");

describe("a page that comes back after its attack landed (owner, 28 Dec 2026)", () => {
  const lateSave = (attackid = ATTACK_ID) => ({ baseid: defender.baseid, basesaveid: BASESAVEID, over: 1, attackid: String(attackid) });
  /** The woken phone's late save, as `baseSave.ts` hands it over after the binding refused it. */
  const answer = (reason: string, attackid = ATTACK_ID) =>
    lateYardAnswer(attacker() as never, lateSave(attackid) as never, BASESAVEID, attackNotBoundErr(reason));
  const pastWindow = (startedat: number) => setSystemTime(new Date((startedat + attackWindowSeconds() + 1) * 1000));
  const landedState = () => structuredClone({ attacker: userSave, outpost, defender });

  test("the sweep lands the battle to its last checkpoint and keeps what a late save is told; the late save lands nothing more", async () => {
    try {
      const startedat = now();
      await arm({ startedat });
      pastWindow(startedat);
      expect(await finaliseExpiredAttacks()).toBe(1);
      const cut = landedBattle();
      expect(defender.buildinghealthdata).toEqual(cut.buildinghealthdata);
      expect(cut.buildinghealthdata).not.toEqual(landedBattle(LATE).buildinghealthdata);

      const kept = JSON.parse(store.get(landedResultKey("yard", ATTACKER, BASESAVEID))!);
      expect(kept.attackid).toBe(ATTACK_ID);
      expect(kept.answer.lootcredited.r1).toBeGreaterThanOrEqual(0);
      const landed = landedState();
      const flushes = flush.mock.calls.length;

      const body = await answer("no-session");
      expect(body).toMatchObject({
        error: 0,
        alreadysaved: 1,
        basesaveid: BASESAVEID,
        lootcredited: kept.answer.lootcredited,
        destroyed: defender.destroyed,
        // What really landed, for the end window: not the page's own battle.
        landedbattle: { damage: cut.damage, sent: 300, loot: cut.attackloot },
      });
      expect(landedState()).toEqual(landed);
      expect(flush.mock.calls.length).toBe(flushes);
    } finally {
      setSystemTime();
    }
  }, REPLAY_TIMEOUT_MS);

  test("a late save that beats the sweep lands the last checkpoint itself, then is told so", async () => {
    try {
      const startedat = now();
      await arm({ startedat });
      pastWindow(startedat);

      const body = await answer("expired");
      expect(body).toMatchObject({ alreadysaved: 1 });
      expect(defender.attackid).toBe(0);
      expect(defender.buildinghealthdata).toEqual(landedBattle().buildinghealthdata);
      expect(store.has(attackCheckpointKey(BASESAVEID))).toBe(false);
      expect(await finaliseExpiredAttacks()).toBe(0);
    } finally {
      setSystemTime();
    }
  }, REPLAY_TIMEOUT_MS);

  test("a late save inside the window, naming another attack, or another player's, keeps its refusal", async () => {
    await arm();
    // The attack is still live: only the sweep or its own save lands it.
    await expect(answer("stale-attack")).rejects.toMatchObject({ data: { reason: "stale-attack" } });
    expect(defender.attackid).toBe(ATTACK_ID);

    await finaliseAbandonedAttack(BASESAVEID, "load");
    await expect(answer("no-session", ATTACK_ID + 1)).rejects.toMatchObject({ data: { reason: "no-session" } });
    await expect(
      lateYardAnswer({ ...attacker(), userid: ATTACKER + 1 } as never, lateSave() as never, BASESAVEID, attackNotBoundErr("wrong-attacker"))
    ).rejects.toMatchObject({ data: { reason: "wrong-attacker" } });
  }, REPLAY_TIMEOUT_MS);

  test("a Repeat attack's landing keeps nothing for a late save: nobody saves it", async () => {
    await arm({ fightOn: true, tick: MAX_CHECKPOINT_TICK });
    const landed = await landCheckpointedAttack(BASESAVEID, "auto-attack", { left: false, recordPlan: false, repeat: true });
    expect(landed.status).toBe("finalised");
    expect(store.has(landedResultKey("yard", ATTACKER, BASESAVEID))).toBe(false);
  }, REPLAY_TIMEOUT_MS);
});

describe("a drop on a building (patch 11.4, owner's fix 1 on desk card sec-audit)", () => {
  beforeEach(() => {
    dropCheckConfig.on = true;
  });
  afterEach(() => {
    dropCheckConfig.on = false;
  });

  /** The sandbox yard's Town Hall, as the audit's crafted request aimed at one. */
  const hall = Object.values(sandbox.buildingdata as Record<string, { t: number; X: number; Y: number }>).find(
    (building) => building.t === 14
  )!;
  /** One Pokey on open ground, as the game takes it. */
  const open = { kind: "fling" as const, t: 80, x: -700, y: 300, r: 100, monsters: { C1: 1 } };
  /** A hundred on the Town Hall, which the game never sends. */
  const onHall = { kind: "fling" as const, t: 120, x: hall.X, y: hall.Y, r: 100, monsters: { C1: 100 } };
  const housedLeft = () =>
    Number((userSave.monsters as { housed: { C1: number } }).housed.C1) +
    Number((outpost.monsters as { housed: { C1: number } }).housed.C1);

  test("checkpointed, then left: the finaliser fights the battle without it, spends it, and notes it", async () => {
    await arm({ flinglog: { ...LOG, events: [open, onHall] } });
    expect(await finaliseAbandonedAttack(BASESAVEID, "test")).toBe("finalised");

    // The battle the open-ground drop alone fights, and the report tells only of it.
    const fought = landedBattle(TICK, { ...LOG, events: [open] });
    expect(defender.buildinghealthdata).toEqual(fought.buildinghealthdata);
    expect(defender.damage).toBe(Math.trunc(fought.damage));
    expect(defender.attackreport).not.toContain(`(${hall.X}, ${hall.Y})`);
    // The monsters sent are spent all the same, as the page spent them.
    expect(housedLeft()).toBe(350 - 101);
    // One refused drop for this attack, in the Suspicious play report's counts.
    const day = new Date().toISOString().slice(0, 10);
    expect(sent).toContainEqual(["HSET", `refused-drops:day:${day}`, `${ATTACKER}:${ATTACK_ID}`, "1"]);
  }, REPLAY_TIMEOUT_MS);

  test("a drop on open ground only: nothing refused, nothing noted", async () => {
    await arm({ flinglog: { ...LOG, events: [open] } });
    expect(await finaliseAbandonedAttack(BASESAVEID, "test")).toBe("finalised");
    expect(defender.buildinghealthdata).toEqual(landedBattle(TICK, { ...LOG, events: [open] }).buildinghealthdata);
    expect(sent.filter(([, key]) => key?.startsWith("refused-drops:"))).toEqual([]);
  }, REPLAY_TIMEOUT_MS);

  test("COMBAT_DROP_CHECK=off: the drop is fought, as before patch 11.4 (the way back)", async () => {
    dropCheckConfig.on = false;
    await arm({ flinglog: { ...LOG, events: [open, onHall] } });
    expect(await finaliseAbandonedAttack(BASESAVEID, "test")).toBe("finalised");
    expect(defender.buildinghealthdata).toEqual(landedBattle(TICK, { ...LOG, events: [open, onHall] }).buildinghealthdata);
    expect(sent).toEqual([]);
  }, REPLAY_TIMEOUT_MS);
});

const { leaveAttack, startOnceLanded, attackStartKey } = await import("./ownAttacks.js");
const { landedBattleKey } = await import("./landedBattle.js");
const { readRowlessSession, storeRowlessCheckpoint, rowlessCheckpointKey } = await import("./rowlessCheckpoint.js");
const { mr1TribeSessionKey } = await import("../maproom/v1/mr1TribeSession.js");
const { eventYardSessionKey } = await import("../events/yards/eventYardSession.js");
const { descentSessionKey } = await import("../inferno/descentSession.js");
const { infernoTribeSessionKey } = await import("../inferno/infernoTribeSession.js");
const { INFERNO_PLAYER_ATTACKS, infernoPlayerFinalLockKey, infernoPlayerSessionKey } = await import("../inferno/infernoPlayerSession.js");
const { wastelandSessionKey, wastelandFactsKey } = await import("../wasteland/wastelandSession.js");
const { wastelandYardLockKey } = await import("../wasteland/wastelandFight.js");
const { WASTELAND_SLOTS } = await import("../../game-data/events/wastelandMap.js");
const { pitBaseidOf } = await import("../inferno/pit.js");
const { MR1_TRIBE_IDS } = await import("../../game-data/tribes/v1/index.js");

const TRIBE = String([...MR1_TRIBE_IDS][0]);
const PIT_FLOOR = pitBaseidOf(1);
const WASTELAND_YARD = WASTELAND_SLOTS[0]!.baseid;
/** A yard of every kind that has no row, and where its session is kept. */
const ROWLESS = [
  ["a Map Room 1 tribe", "mr1", TRIBE, mr1TribeSessionKey(ATTACKER, TRIBE), true],
  ["an event yard", "event", "906", eventYardSessionKey(ATTACKER, "906"), true],
  ["a Descent yard", "descent", "203", descentSessionKey(ATTACKER), false],
  ["a Moloch tribe", "inferno-tribe", "217", infernoTribeSessionKey(ATTACKER), false],
  ["a Wasteland yard", "wasteland", WASTELAND_YARD, wastelandSessionKey(ATTACKER), false],
] as const;

const sessionFor = (over: Record<string, unknown> = {}) => ({
  attackerid: ATTACKER,
  attackid: ATTACK_ID,
  startedat: now() - 30,
  entryHoused: {},
  ...over,
});
const openRowless = (key: string, baseid: string, perYard: boolean, over: Record<string, unknown> = {}) =>
  store.set(key, JSON.stringify(perYard ? sessionFor(over) : { baseid, flingerCapacity: 500, session: JSON.stringify(sessionFor(over)) }));
const openRow = () => {
  store.set(attackSessionKey(BASESAVEID), JSON.stringify(sessionFor()));
  store.set(attackerSessionKey(ATTACKER), String(BASESAVEID));
};
const REFUSED = {
  message: "Your last attack is still being worked out. Try again in a minute.",
  data: { reason: "lastAttackLanding" },
};

const wastelandFacts = () =>
  store.set(
    wastelandFactsKey(ATTACKER, WASTELAND_YARD, ATTACK_ID),
    JSON.stringify({ ownerId: DEFENDER_OWNER, runStart: 1, served: {}, krampusHp: null })
  );
/** The tests run with the Inferno off; its yards count too. */
const withInferno = () => {
  beforeEach(() => {
    process.env.INFERNO_ENABLED = "on";
  });
  afterEach(() => {
    process.env.INFERNO_ENABLED = "off";
  });
};

describe("the same monsters never fight twice (owner, 28 Dec 2026)", () => {
  withInferno();

  test.each(["load", "timeout", "replay"] as const)("a new attack waits while the last cannot land (%s), and starts once it has", async (how) => {
    await arm();
    const start = mock(async () => structuredClone(userSave.monsters.housed));
    replayFails = how;
    try {
      await expect(startOnceLanded(ATTACKER, "attack", start)).rejects.toMatchObject(REFUSED);
    } finally {
      replayFails = null;
    }
    expect(start).not.toHaveBeenCalled();
    expect(store.has(attackStartKey(ATTACKER))).toBe(false);

    // The start sees the last attack's monsters gone.
    expect(await startOnceLanded(ATTACKER, "attack", start)).toEqual({ C1: 0 });
    expect(defender.attackid).toBe(0);
  }, REPLAY_TIMEOUT_MS);

  test("never held past the server's two minutes: the last attack is given up, its monsters spent, and the next starts", async () => {
    Object.assign(defender, { type: "main", mapversion: 2 });
    await arm({ startedat: now() - attackWindowSeconds() - LANDING_HOLD_SECONDS });
    replayFails = "replay";
    try {
      expect(await startOnceLanded(ATTACKER, "attack", async () => userSave.monsters.housed)).toEqual({ C1: 0 });
    } finally {
      replayFails = null;
    }
  }, REPLAY_TIMEOUT_MS);

  test("two attacks started at once: only one goes ahead", async () => {
    let release = () => {};
    const first = startOnceLanded(ATTACKER, "attack", () => new Promise<string>((resolve) => (release = () => resolve("first"))));
    await settle();
    await settle();
    await expect(startOnceLanded(ATTACKER, "auto-attack", async () => "second")).rejects.toMatchObject(REFUSED);
    // Another player's is not held.
    expect(await startOnceLanded(ATTACKER + 1, "attack", async () => "theirs")).toBe("theirs");
    release();
    expect(await first).toBe("first");
    expect(await startOnceLanded(ATTACKER, "attack", async () => "next")).toBe("next");
  });

  test("a check that fails refuses the attack rather than let it start unchecked", async () => {
    const { mget } = fakeRedis;
    fakeRedis.mget = async () => {
      throw new Error("redis is gone");
    };
    const start = mock(async () => "started");
    try {
      await expect(startOnceLanded(ATTACKER, "attack", start)).rejects.toThrow();
    } finally {
      fakeRedis.mget = mget;
    }
    expect(start).not.toHaveBeenCalled();
  });

  test.each(ROWLESS)("%s left unlanded holds up an attack on any other yard", async (_name, kind, baseid, key, perYard) => {
    openRowless(key, baseid, perYard);
    wastelandFacts();
    await storeRowlessCheckpoint({ kind, userid: ATTACKER, baseid, flingerCapacity: 500, checkpoint: checkpoint() } as never);
    replayFails = "load";
    try {
      await expect(startOnceLanded(ATTACKER, "attack", async () => "started")).rejects.toMatchObject(REFUSED);
    } finally {
      replayFails = null;
    }
    expect(store.has(rowlessCheckpointKey({ kind, userid: ATTACKER, baseid }))).toBe(true);
  });

  test("an Inferno player's yard left unlanded holds one up too", async () => {
    store.set(infernoPlayerSessionKey(808), JSON.stringify({ baseid: "808", flingerCapacity: 500, session: JSON.stringify(sessionFor()) }));
    sets.set(INFERNO_PLAYER_ATTACKS, new Set(["808"]));
    // Landing this moment.
    store.set(infernoPlayerFinalLockKey(808), "1");
    await expect(startOnceLanded(ATTACKER, "attack", async () => "started")).rejects.toMatchObject(REFUSED);
  });

  test.each(ROWLESS)("%s left with nothing dropped is over: an old page can no longer save it", async (_name, kind, baseid, key, perYard) => {
    openRowless(key, baseid, perYard);
    expect(await startOnceLanded(ATTACKER, "attack", async () => "started")).toBe("started");
    expect(await readRowlessSession({ kind, userid: ATTACKER, baseid })).toBeNull();
  });
});

describe("a left attack stops at its last checkpoint, on every kind of yard (owner, 28 Dec 2026)", () => {
  withInferno();

  // The Map Room 1 tribes and event yards have theirs in `scaledMR1Tribes.test.ts` and `eventYardLanding.test.ts`.
  test.each([...ROWLESS.filter(([, , , , perYard]) => !perYard), ["a pit floor", "inferno-tribe", PIT_FLOOR, infernoTribeSessionKey(ATTACKER), false] as const])(
    "%s: the server fights to the tick the attacker was last seen at, never on",
    async (_name, kind, baseid, key, perYard) => {
      openRowless(key, baseid, perYard);
      wastelandFacts();
      await storeRowlessCheckpoint({ kind, userid: ATTACKER, baseid, flingerCapacity: 500, checkpoint: checkpoint() } as never);
      lastReplay = null;
      replayFails = "load";
      try {
        await leaveAttack(ATTACKER, { basesaveid: 0, baseid, attackid: ATTACK_ID });
      } finally {
        replayFails = null;
      }
      expect(lastReplay).toMatchObject({ tick: TICK, left: true });
      expect(lastReplay!.fightOn).toBeUndefined();
    }
  );
});

describe("an attack its page says it has left (owner, 28 Dec 2026)", () => {
  const left = (over = {}) => ({ basesaveid: BASESAVEID, baseid: defender.baseid, attackid: ATTACK_ID, ...over });

  test.each([
    ["a camp", "tribe", 2],
    ["a Map Room 2 main yard", "main", 2],
    ["an outpost", "outpost", 2],
    ["a Map Room 1 main yard", "main", 1],
  ])("%s with nothing dropped is free at once, and nothing else is written", async (_name, type, mapversion) => {
    Object.assign(defender, { type, mapversion });
    openRow();
    const before = structuredClone({ defender, userSave, outpost });
    expect(await leaveAttack(ATTACKER, left())).toBe(true);
    expect({ defender, userSave, outpost }).toEqual({ ...before, defender: { ...before.defender, attackid: 0 } });
    expect(store.has(attackSessionKey(BASESAVEID))).toBe(false);
    // Said again, it changes nothing.
    expect(await leaveAttack(ATTACKER, left())).toBe(false);
  });

  test("with monsters dropped it lands at its last checkpoint, there and then", async () => {
    await arm();
    expect(await leaveAttack(ATTACKER, left())).toBe(true);
    expect(defender).toMatchObject({ attackid: 0, buildinghealthdata: landedBattle().buildinghealthdata });
    expect(outpost.monsters.housed).toEqual({ C1: 50 });
    expect(store.has(landedBattleKey(ATTACKER, ATTACK_ID))).toBe(true);
    expect(await leaveAttack(ATTACKER, left())).toBe(false);
  }, REPLAY_TIMEOUT_MS);

  test("only the caller's own attack, and only the one named", async () => {
    openRow();
    expect(await leaveAttack(ATTACKER + 1, left())).toBe(false);
    expect(await leaveAttack(ATTACKER, left({ attackid: ATTACK_ID - 1 }))).toBe(false);
    expect(defender.attackid).toBe(ATTACK_ID);
    await arm();
    expect(await leaveAttack(ATTACKER + 1, left())).toBe(false);
    expect(await leaveAttack(ATTACKER, left({ attackid: ATTACK_ID - 1 }))).toBe(false);
    expect(defender.attackid).toBe(ATTACK_ID);
  });

  test.each(ROWLESS)("%s with nothing dropped is over at once", async (_name, _kind, baseid, key, perYard) => {
    openRowless(key, baseid, perYard);
    expect(await leaveAttack(ATTACKER, left({ basesaveid: 0, baseid, attackid: ATTACK_ID + 1 }))).toBe(false);
    expect(store.has(key)).toBe(true);
    expect(await leaveAttack(ATTACKER, left({ basesaveid: 0, baseid }))).toBe(true);
    expect(store.has(key)).toBe(false);
  });

  test("a friend's Wasteland yard is let go for the others at once, and not twice", async () => {
    const lock = wastelandYardLockKey(DEFENDER_OWNER, WASTELAND_YARD);
    openRowless(wastelandSessionKey(ATTACKER), WASTELAND_YARD, false);
    wastelandFacts();
    store.set(lock, String(ATTACKER));
    expect(await leaveAttack(ATTACKER, left({ basesaveid: 0, baseid: WASTELAND_YARD }))).toBe(true);
    expect(store.has(lock)).toBe(false);
    store.set(lock, String(ATTACKER + 1));
    await leaveAttack(ATTACKER, left({ basesaveid: 0, baseid: WASTELAND_YARD }));
    expect(store.get(lock)).toBe(String(ATTACKER + 1));
  });
});
