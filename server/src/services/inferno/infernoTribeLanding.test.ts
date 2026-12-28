import { afterEach, beforeEach, describe, expect, mock, setSystemTime, test } from "bun:test";
import { afterPlaying } from "../../testing/afterPlaying.js";
import type { Context } from "koa";

import type { AbandonedInput, AbandonedOutcome } from "../base/combat/abandonedAttack.js";

/**
 * The Moloch tribe landing (WP 2.8, `docs/design/inferno.md` §2.7): the
 * `/base/save` that ends a tribe attack lands the server's own battle, once,
 * for the attack `POST /bm/inferno/attack/start` minted. The Under Hall's fall
 * wins and wrecks the tribe for an hour; the monsters that fought leave the
 * Inferno yard's Housing Bunkers; the loot, capped by what the tribe holds,
 * goes into the Inferno purse up to its caps. What the client says is only
 * compared, and a save with no attack behind it lands nothing.
 */

const ATTACKER = 3401;
const MAIN_BASEID = "5000";
const INFERNO_BASEID = "6000";
const ATTACK_ID = 6161;
const ARMY = { IC1: 30, IC2: 5 };
const FORCES = { bunkers: {}, defenderLevels: {}, defenderChampions: [] };

const store = new Map<string, string>();
/** A Redis delete this picks fails, as if the server died right there. */
let crashOn: ((key: string) => boolean) | null = null;
const sets = new Map<string, Set<string>>();
let userSave: Record<string, unknown>;
let inferno: Record<string, unknown>;
let maproom: Record<string, unknown> | null;
let flushes = 0;
let transactions = 0;

const em = {
  populate: async (user: Record<string, unknown>) => {
    user.save = userSave;
  },
  findOne: async (entity: { name: string }, where: Record<string, unknown>) => {
    if (entity.name === "InfernoMaproom") return maproom;
    // The finaliser loads the attacker with their row.
    if (entity.name === "User") return { userid: ATTACKER, username: "raider", save: userSave };
    if (where.basesaveid !== undefined) return where.basesaveid === userSave.basesaveid ? userSave : null;
    return String(where.baseid) === INFERNO_BASEID ? inferno : null;
  },
  create: (entity: new () => object, data: object) => Object.assign(new entity(), data),
  persist: (entity: unknown) => {
    if ((entity as { constructor?: { name?: string } })?.constructor?.name === "InfernoMaproom") {
      maproom = entity as Record<string, unknown>;
    }
  },
  flush: async () => {
    flushes += 1;
  },
  transactional: async (run: (tx: unknown) => Promise<unknown>) => {
    transactions += 1;
    return run(em);
  },
};

/** The stand-in ORM's entity manager: only it skips the request context (the finaliser's own). */
const fakeOrmEm = {};

mock.module("../../server.js", () => ({
  postgres: { em, orm: { em: fakeOrmEm } },
  redis: {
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
    del: async (key: string) => {
      if (crashOn?.(key)) throw new Error("the server stopped here");
      return store.delete(key) ? 1 : 0;
    },
    sadd: async (key: string, member: string) => {
      const set = sets.get(key) ?? new Set<string>();
      sets.set(key, set);
      if (set.has(member)) return 0;
      set.add(member);
      return 1;
    },
    srem: async (key: string, member: string) => (sets.get(key)?.delete(member) ? 1 : 0),
    smembers: async (key: string) => [...(sets.get(key) ?? [])],
  },
}));

const warn = mock((..._args: unknown[]) => {});
mock.module("../../utils/logger.js", () => ({
  logger: { warn, error: mock(() => {}), info: mock(() => {}), debug: mock(() => {}) },
}));

mock.module("../base/reportManager.js", () => ({
  logReport: async () => {},
  logAttackViolation: async () => {},
  logBanReport: async () => {},
}));

// The real replay runner, unless a test hands the battle in (`canned`) or
// asks for one that times out. Bun keeps module mocks across files, so it is
// left delegating to the real runner.
const REAL_RUNNER = "../base/combat/replayRunner.ts?real";
const realRunner = (await import(REAL_RUNNER)) as typeof import("../base/combat/replayRunner.js");
let canned: Partial<AbandonedOutcome> | null = null;
let replayTimesOut = false;
const inputs: AbandonedInput[] = [];
mock.module("../base/combat/replayRunner.js", () => ({
  ...realRunner,
  replayAbandonedInWorker: async (...args: Parameters<typeof realRunner.replayAbandonedInWorker>) => {
    inputs.push(args[0]);
    if (replayTimesOut) throw new realRunner.ReplayTimeoutError(5_000);
    if (canned) return outcome(canned);
    return realRunner.replayAbandonedInWorker(...args);
  },
}));

const core = await import("@mikro-orm/core");
// Kept before the stand-in replaces the module in place. Object.create keeps the
// static getEntityManager the DB tests that run later need, and any other
// entity manager still gets a real request context.
const RealRequestContext = core.RequestContext;
const realCreate = core.RequestContext.create.bind(core.RequestContext);
mock.module("@mikro-orm/core", () => ({
  ...core,
  RequestContext: Object.assign(Object.create(RealRequestContext), {
    create: (em: unknown, next: () => unknown) => (em === fakeOrmEm ? next() : realCreate(em as never, next as never)),
  }),
}));

/** The dashboard's monster count rows written (`monsterUsage.ts`). */
const usage: Record<string, any>[] = [];
mock.module("../stats/monsterUsageStore.js", () => ({
  insertUsageRow: async (row: Record<string, any>) => {
    usage.push(row);
  },
}));
/** Lets the landing's write, which it does not wait on, run. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

const { baseSave } = await import("../../controllers/base/save/baseSave.js");
const { attackCheckpoint } = await import("../../controllers/base/attackCheckpoint.js");
const { finaliseRowlessAttacksOf } = await import("../base/finaliseRowlessAttack.js");
const { ROWLESS_CHECKPOINT_INDEX, rowlessCheckpointKey } = await import("../base/rowlessCheckpoint.js");
const { combatConfig } = await import("../../config/CombatConfig.js");
const MODE = combatConfig.mode;
const { serialiseAttackSession } = await import("../base/attackSession.js");
const { infernoTribeFinalLockKey, infernoTribeSessionKey } = await import("./infernoTribeSession.js");
const { infernoTribeYardOf } = await import("./infernoTribes.js");
const { infernoStartBuildingData } = await import("./infernoYard.js");
const { infernoStorageCap } = await import("./infernoLoad.js");
const { mr1TribePool } = await import("../maproom/v1/mr1TribeRules.js");
const { LOOT_GAIN_RATIO, bucketCost } = await import("../../game-rules/combat/index.js");
const { BaseType } = await import("../../enums/Base.js");
const { MAX_CHECKPOINT_TICK } = await import("../base/attackCheckpoint.js");
const { finaliseExpiredRowlessAttacks } = await import("../base/finaliseRowlessAttack.js");
const { attackWindowSeconds } = await import("../base/attackWindow.js");
const { replayAbandonedAttack } = await import("../base/combat/abandonedAttack.js");

/** A whole battle outcome, with `part` over a quiet default. */
const outcome = (part: Partial<AbandonedOutcome>): AbandonedOutcome => ({
  tick: 2_400,
  buildinghealthdata: {},
  damage: 0,
  destroyed: 0,
  firedTraps: [],
  attackloot: { r1: 0, r2: 0, r3: 0, r4: 0 },
  defenderDelta: { r1: 0, r2: 0, r3: 0, r4: 0 },
  flung: { IC1: 6 },
  attackerchampion: undefined,
  championsFlung: [],
  attackersiege: undefined,
  attackreport: "",
  bunkerLosses: {},
  bunkerGarrisons: {},
  defenderChampions: [],
  ...part,
});

const now = () => Math.floor(Date.now() / 1000);

/** The tribe attack the start mints, on `baseid`. */
const startSession = (baseid = "214", capacity = 780, forces: unknown = FORCES, attackid = ATTACK_ID) =>
  store.set(
    infernoTribeSessionKey(ATTACKER),
    JSON.stringify({
      baseid,
      flingerCapacity: capacity,
      session: serialiseAttackSession({
        attackerid: ATTACKER,
        attackid,
        startedat: now(),
        entryHoused: { [INFERNO_BASEID]: { ...ARMY } },
        defenderForces: forces as never,
        attackerAcademy: {},
      }),
    })
  );

/** Six Spurtz flung at the edge of the yard. */
const SCRATCH = { v: 1, seed: 7, events: [{ kind: "fling", t: 40, x: 300, y: 150, r: 100, monsters: { IC1: 6 } }] };

const ctxFor = (body: Record<string, string>) =>
  ({
    authUser: { userid: ATTACKER, username: "raider" },
    request: { body: { baseid: "214", basesaveid: "0", ...body } },
    ip: "127.0.0.1",
    path: "/base/save",
  }) as unknown as Context & { body: { tribe?: Record<string, any> } };

/** The save that ends the attack, on `baseid`. */
const finalSave = (baseid = "214", extra: Record<string, string> = {}) =>
  ctxFor({
    baseid,
    over: "1",
    attackid: String(ATTACK_ID),
    tick: "2400",
    flinglog: JSON.stringify(SCRATCH),
    ...extra,
  });

const run = async (ctx: Context): Promise<{ data?: { reason?: string } } | null> => {
  try {
    await baseSave(ctx, async () => {});
    return null;
  } catch (caught) {
    return caught as { data?: { reason?: string } };
  }
};

/** The stored state of `baseid`. */
const tribeState = (baseid = "214") =>
  (maproom?.tribedata as Record<string, any>[] | undefined)?.find((tribe) => tribe.baseid === baseid);

const hallOf = (baseid: string): string => {
  const rows = infernoTribeYardOf(baseid)!.buildingdata as Record<string, { t: number; id: number }>;
  return String(Object.values(rows).find((row) => row.t === 14)!.id);
};

const savedSwitch = process.env.INFERNO_ENABLED;

beforeEach(() => {
  usage.length = 0;
  crashOn = null;
  process.env.INFERNO_ENABLED = "on";
  (combatConfig as { mode: typeof MODE }).mode = "log";
  canned = null;
  replayTimesOut = false;
  inputs.length = 0;
  store.clear();
  flushes = 0;
  transactions = 0;
  warn.mockClear();
  userSave = {
    userid: ATTACKER,
    baseid: MAIN_BASEID,
    basesaveid: 9,
    baseid_inferno: INFERNO_BASEID,
    worldid: "w1",
    resources: { r1: 100, r2: 100, r3: 100, r4: 100 },
    iresources: { r1: 9_000, r2: 0, r3: 0, r4: 0, r1max: 10_000, r2max: 10_000, r3max: 10_000, r4max: 10_000 },
    savetime: now(),
    buildingdata: {},
    storedata: {},
    academy: {},
    champion: [],
    monsters: { housed: { C1: 10 } },
  };
  inferno = {
    baseid: INFERNO_BASEID,
    basesaveid: 60,
    type: BaseType.INFERNO,
    userid: ATTACKER,
    saveuserid: ATTACKER,
    attackid: 0,
    buildingdata: { ...infernoStartBuildingData(), "50": { t: 128, id: 50, l: 4, X: 200, Y: 200 } },
    buildinghealthdata: {},
    academy: {},
    monsters: { housed: { ...ARMY } },
    storedata: {},
    resources: {},
  };
  maproom = { userid: ATTACKER, tribedata: [] };
});

afterEach(() => {
  // Bun keeps module mocks across files: a battle left canned here would be
  // every later file's replay (CI run 41459356322, finaliseAttack.test.ts).
  canned = null;
  replayTimesOut = false;
  crashOn = null;
  if (savedSwitch === undefined) delete process.env.INFERNO_ENABLED;
  else process.env.INFERNO_ENABLED = savedSwitch;
  (combatConfig as { mode: typeof MODE }).mode = MODE;
});

describe("binding", () => {
  test("a save with no attack behind it is refused, and nothing is written", async () => {
    const err = await run(finalSave());
    expect(err?.data?.reason).toBeDefined();
    expect(transactions).toBe(0);
    expect(flushes).toBe(0);
  });

  test("a save for another tribe than the session's is refused", async () => {
    startSession("215");
    expect((await run(finalSave("214")))?.data?.reason).toBeDefined();
    expect(transactions).toBe(0);
    expect(store.has(infernoTribeSessionKey(ATTACKER))).toBe(true);
  });

  test("a save without over writes nothing and keeps the session", async () => {
    startSession();
    const ctx = ctxFor({ attackid: String(ATTACK_ID), flinglog: JSON.stringify(SCRATCH) });
    expect(await run(ctx)).toBeNull();
    expect(ctx.body.tribe).toBeUndefined();
    expect(transactions).toBe(0);
    expect(inputs.length).toBe(0);
    expect(store.has(infernoTribeSessionKey(ATTACKER))).toBe(true);
  });
});

describe("landing", () => {
  test("the Under Hall falls: won, the tribe wrecked for an hour, the army and the loot settled", async () => {
    startSession();
    const hall = hallOf("214");
    canned = {
      buildinghealthdata: { [hall]: 0 },
      damage: 64.7,
      flung: { IC1: 6 },
      attackloot: { r1: 5_000, r2: 300, r3: 0, r4: 0 },
    };
    // The purse's caps follow the Inferno yard's silos (`syncInfernoCap`): 1,000 short of full.
    const cap = infernoStorageCap(inferno as never);
    (userSave.iresources as Record<string, number>).r1 = cap - 1_000;
    const ctx = finalSave("214", { attackloot: JSON.stringify({ r1: 1e9 }) });
    const at = now();
    expect(await run(ctx)).toBeNull();

    const tribe = ctx.body.tribe!;
    expect(tribe.won).toBe(true);
    expect(tribe.damage).toBe(64);
    expect(tribe.loot).toEqual({ r1: 5_000, r2: 300, r3: 0, r4: 0 });
    // The purse takes what fits under its caps; the tribe gives up all of it.
    expect(tribe.lootcredited).toEqual({ r1: 1_000, r2: 300, r3: 0, r4: 0 });
    expect(tribe.total).toEqual({ r1: cap, r2: 300, r3: 0, r4: 0 });
    expect(tribe.respawnat).toBeGreaterThanOrEqual(at + 3_600);

    expect((userSave.iresources as Record<string, number>).r1).toBe(cap);
    // One point per resource taken, the 4,000 that did not fit included, on
    // the Inferno yard the attacker comes home to; the main save's points are
    // the surface's and take none (patch 7.7.2, `ATTACK.as:1002`).
    expect(inferno.points).toBe("5300");
    expect(userSave.points).toBeUndefined();
    // Only the Inferno yard's monsters left; the main yard's stay.
    expect((inferno.monsters as { housed: Record<string, number> }).housed).toEqual({ IC1: 24, IC2: 5 });
    expect((userSave.monsters as { housed: Record<string, number> }).housed).toEqual({ C1: 10 });

    const state = tribeState();
    expect(state).toMatchObject({ destroyed: 1, damage: 64, looted: { r1: 5_000, r2: 300, r3: 0, r4: 0 } });
    expect(state!.tribeHealthData).toEqual({ [hall]: 0 });
    expect(state!.destroyedAt).toBeGreaterThanOrEqual(at);

    expect(transactions).toBe(1);
    expect(store.has(infernoTribeSessionKey(ATTACKER))).toBe(false);
    expect(store.has(infernoTribeFinalLockKey(ATTACKER))).toBe(false);
  });

  test("no Under Hall down, no win however high the damage: the tribe keeps its health", async () => {
    startSession();
    canned = { buildinghealthdata: { "1": 0, "2": 0 }, damage: 95, flung: { IC2: 2 } };
    const ctx = finalSave("214", { damage: "100", destroyed: "1" });
    expect(await run(ctx)).toBeNull();

    expect(ctx.body.tribe).toMatchObject({ won: false, damage: 95, respawnat: 0 });
    expect(tribeState()).toMatchObject({ damage: 95, tribeHealthData: { "1": 0, "2": 0 } });
    expect(tribeState()!.destroyed).toBeUndefined();
    expect((inferno.monsters as { housed: Record<string, number> }).housed).toEqual({ IC1: 30, IC2: 3 });
  });

  test("more flung than the yard held at the start takes only what it held", async () => {
    startSession();
    canned = { flung: { IC1: 500, IC3: 9 } };
    expect(await run(finalSave())).toBeNull();
    expect((inferno.monsters as { housed: Record<string, number> }).housed).toEqual({ IC1: 0, IC2: 5 });
  });

  test("the loot is capped by what the tribe holds, less what it gave this life", async () => {
    startSession();
    const pool = mr1TribePool(infernoTribeYardOf("214")!);
    maproom = { userid: ATTACKER, tribedata: [{ baseid: "214", tribeHealthData: {}, looted: { r1: 1_000 } }] };
    (userSave.iresources as Record<string, number>).r1 = 0;
    canned = { attackloot: { r1: 1e9, r2: 0, r3: 0, r4: 0 } };
    const ctx = finalSave();
    expect(await run(ctx)).toBeNull();
    const left = Math.floor(pool.r1 * LOOT_GAIN_RATIO) - 1_000;
    expect(ctx.body.tribe!.loot.r1).toBe(left);
    expect(tribeState()!.looted.r1).toBe(left + 1_000);
  });

  test("reject mode still refuses a save its battle does not bear out: only the Descent lands it (owner, 12 Nov 2026)", async () => {
    (combatConfig as { mode: typeof MODE }).mode = "reject";
    startSession();
    canned = { buildinghealthdata: { "1": 0 }, damage: 40, flung: { IC1: 6 } };
    const ctx = finalSave("214", { damage: "100", destroyed: "1" });

    const err = await run(ctx);
    expect(err?.data?.reason).toBe("replayMismatch");
    expect(ctx.body).toBeUndefined();
    expect(transactions).toBe(0);
    expect(store.has(infernoTribeSessionKey(ATTACKER))).toBe(true);
    expect((inferno.monsters as { housed: Record<string, number> }).housed).toEqual(ARMY);
  });

  test("a replay past its deadline lands nothing and keeps the session for a resent save", async () => {
    startSession();
    replayTimesOut = true;
    const err = await run(finalSave());
    expect(err?.data?.reason).toBeDefined();
    expect(transactions).toBe(0);
    expect(store.has(infernoTribeSessionKey(ATTACKER))).toBe(true);
    expect((inferno.monsters as { housed: Record<string, number> }).housed).toEqual(ARMY);
  });

  test("the real replay fights the tribe as an Inferno yard, each fling cut to the session's load", async () => {
    startSession("214", 200);
    const greedy = { v: 1, seed: 7, events: [{ kind: "fling", t: 40, x: 300, y: 150, r: 100, monsters: { IC1: 30, IC2: 5 } }] };
    const ctx = finalSave("214", { flinglog: JSON.stringify(greedy) });
    expect(await run(ctx)).toBeNull();
    const input = inputs[0]!;
    expect(input.defender.kind).toBe("inferno");
    expect(input.defender.type).toBe("iwm");
    expect(input.attacker.champion).toEqual([]);
    const fling = input.log.events.find((event) => event.kind === "fling") as { monsters: Record<string, number> };
    expect(bucketCost({ IC1: 30, IC2: 5 }, {})).toBeGreaterThan(200);
    expect(bucketCost(fling.monsters, {})).toBeLessThanOrEqual(200);
    expect(ctx.body.tribe).toBeDefined();
  });

  test("no siege weapon on a Moloch tribe (owner: siege is for the overworld): the Decoy is cut and none is spent", async () => {
    const stock = { decoy: { level: 1, quantity: 2 } };
    userSave.siege = structuredClone(stock);
    startSession();
    const log = { ...SCRATCH, events: [...SCRATCH.events, { kind: "siege", t: 60, x: 300, y: 150, weapon: "decoy" }] };
    expect(await run(finalSave("214", { flinglog: JSON.stringify(log) }))).toBeNull();
    const input = inputs[0]!;
    expect(input.log.events.map((event) => event.kind)).toEqual(["fling"]);
    expect(input.attacker.siege).toBeNull();
    expect(userSave.siege).toEqual(stock);
  });
});

/** The client's running record of the attack on `baseid` (`POST /base/checkpoint`). */
const sendCheckpoint = async (baseid: string, log: unknown, tick: number, sources: string[]) => {
  const ctx = {
    authUser: { userid: ATTACKER, username: "attacker" },
    request: {
      body: {
        basesaveid: "0",
        baseid,
        attackid: String(ATTACK_ID),
        tick: String(tick),
        flinglog: JSON.stringify(log),
        sources: JSON.stringify(sources),
      },
    },
    ip: "127.0.0.1",
  } as unknown as Context & { body: Record<string, unknown> };
  try {
    await afterPlaying(tick, async () => attackCheckpoint(ctx, async () => {}));
    return ctx.body;
  } catch (caught) {
    return caught as { data?: { reason?: string } };
  }
};

/**
 * Leaving never undoes the attack (owner, 2 Nov 2026): when the final save
 * never arrives, the attacker's next load lands the Moloch tribe attack from
 * the last checkpoint the server holds, and never more than that record shows.
 */
describe("a Moloch tribe attack left without a save", () => {
  const REF = { kind: "inferno-tribe" as const, userid: ATTACKER, baseid: "214" };

  test("the next load lands it from its last checkpoint: the flung monsters spent, the loot, the tribe's damage", async () => {
    startSession();
    sets.clear();
    canned = { damage: 30, flung: { IC1: 6 }, attackloot: { r1: 200, r2: 0, r3: 0, r4: 0 } };
    const purse = (userSave.iresources as Record<string, number>).r1;
    expect(await sendCheckpoint("214", SCRATCH, 1_200, [INFERNO_BASEID])).toMatchObject({ stored: true });

    expect(await finaliseRowlessAttacksOf(ATTACKER, "load")).toBe(1);
    expect(inputs).toHaveLength(1);
    // To the moment the attacker was last seen, and no further (owner, 28 Dec 2026).
    expect(inputs[0]).toMatchObject({ tick: 1_200, left: true });
    expect(inputs[0]!.fightOn).toBeUndefined();
    expect((userSave.iresources as Record<string, number>).r1).toBe(purse + 200);
    expect(inferno.points).toBe("200");
    expect((inferno.monsters as { housed: Record<string, number> }).housed).toEqual({ IC1: 24, IC2: 5 });
    expect(tribeState()?.damage).toBe(30);
    expect(store.has(infernoTribeSessionKey(ATTACKER))).toBe(false);
    expect(store.has(rowlessCheckpointKey(REF))).toBe(false);
    expect(sets.get(ROWLESS_CHECKPOINT_INDEX)?.size ?? 0).toBe(0);

    // Once: the next load finds nothing, and a late save is told it is saved.
    expect(await finaliseRowlessAttacksOf(ATTACKER, "load")).toBe(0);
    const late = finalSave();
    expect(await run(late)).toBeNull();
    expect(late.body).toMatchObject({ alreadysaved: 1, tribe: { damage: 30, loot: { r1: 200 } } });
    expect((userSave.iresources as Record<string, number>).r1).toBe(purse + 200);
    expect(inferno.points).toBe("200");
  });

  describe("a page gone mid-fight, back after the window (owner, 28 Dec 2026)", () => {
    /** Twenty Spurtz and five of the next: enough to do real damage once they get going. */
    const ARMY_LOG = {
      v: 1,
      seed: 11,
      events: [{ kind: "fling", t: 40, x: 300, y: 150, r: 100, monsters: { IC1: 20, IC2: 5 } }],
    };
    const ASLEEP_TICK = 100;
    const wokenSave = () =>
      finalSave("214", {
        tick: String(MAX_CHECKPOINT_TICK),
        flinglog: JSON.stringify({
          ...ARMY_LOG,
          events: [...ARMY_LOG.events, { kind: "fling", t: 12_000, x: 300, y: 150, r: 100, monsters: { IC1: 10 } }],
        }),
      });

    test("the sweep lands the battle to its last checkpoint, never what the page played on, and its late save is told so", async () => {
      try {
        startSession();
        sets.clear();
        expect(await sendCheckpoint("214", ARMY_LOG, ASLEEP_TICK, [INFERNO_BASEID])).toMatchObject({ stored: true });
        setSystemTime(new Date(Date.now() + (attackWindowSeconds() + 1) * 1000));
        expect(await finaliseExpiredRowlessAttacks()).toBe(1);

        expect(inputs).toHaveLength(1);
        expect(inputs[0]).toMatchObject({ tick: ASLEEP_TICK, left: true });
        const plain = inputs[0]!;
        const whole = replayAbandonedAttack({ ...plain, tick: MAX_CHECKPOINT_TICK });
        const cut = replayAbandonedAttack({ ...plain, tick: ASLEEP_TICK });
        expect(cut.damage).toBeLessThan(whole.damage);
        expect(tribeState()?.damage).toBe(Math.max(0, Math.min(100, Math.floor(cut.damage))));
        expect(tribeState()?.tribeHealthData).toEqual(cut.buildinghealthdata);
        const landed = structuredClone({ purse: userSave.iresources, army: inferno.monsters, tribe: tribeState() });

        const late = wokenSave();
        expect(await run(late)).toBeNull();
        expect(late.body).toMatchObject({ error: 0, alreadysaved: 1, tribe: { damage: Math.floor(cut.damage) }, landedbattle: { damage: cut.damage, sent: 25 } });
        expect(structuredClone({ purse: userSave.iresources, army: inferno.monsters, tribe: tribeState() })).toEqual(landed);
        expect(inputs).toHaveLength(1);
      } finally {
        setSystemTime();
      }
    });

    test("a final save whose replay is put off: its own battle lands, not the last checkpoint's (28 Dec 2026)", async () => {
      startSession();
      sets.clear();
      await sendCheckpoint("214", ARMY_LOG, ASLEEP_TICK, [INFERNO_BASEID]);
      replayTimesOut = true;
      const finished = finalSave("214", { tick: "24000", flinglog: JSON.stringify(ARMY_LOG) });
      const caught = await afterPlaying(24_000, () => run(finished));
      replayTimesOut = false;
      expect(caught?.data?.reason).toBe("replayTimeout");
      inputs.length = 0;
      expect(await finaliseRowlessAttacksOf(ATTACKER, "load")).toBe(1);
      expect(inputs).toHaveLength(1);
      expect(inputs[0]).toMatchObject({ tick: 24_000, left: false });
      expect(replayAbandonedAttack(inputs[0]!).damage).toBeGreaterThan(replayAbandonedAttack({ ...inputs[0]!, tick: ASLEEP_TICK }).damage);
    });

    test("a late save that beats the sweep lands the last checkpoint itself, then is told so", async () => {
      try {
        startSession();
        sets.clear();
        canned = { damage: 55, flung: { IC1: 20, IC2: 5 }, attackloot: { r1: 90, r2: 0, r3: 0, r4: 0 } };
        await sendCheckpoint("214", ARMY_LOG, ASLEEP_TICK, [INFERNO_BASEID]);
        setSystemTime(new Date(Date.now() + (attackWindowSeconds() + 1) * 1000));

        const late = wokenSave();
        expect(await run(late)).toBeNull();
        expect(late.body).toMatchObject({ alreadysaved: 1, tribe: { damage: 55, loot: { r1: 90 } } });
        expect(inputs).toHaveLength(1);
        expect(inputs[0]).toMatchObject({ tick: ASLEEP_TICK, left: true });
        expect(store.has(rowlessCheckpointKey(REF))).toBe(false);
        expect(await finaliseExpiredRowlessAttacks()).toBe(0);
      } finally {
        setSystemTime();
      }
    });

    test("a second save while the first is landing is asked to send again shortly", async () => {
      startSession();
      store.set(infernoTribeFinalLockKey(ATTACKER), "1");
      expect((await run(finalSave()))?.data?.reason).toBe("replayTimeout");
      store.delete(infernoTribeFinalLockKey(ATTACKER));
    });
  });

  test("a checkpoint that arrives after the save lands nothing more", async () => {
    startSession();
    sets.clear();
    canned = { damage: 30, flung: { IC1: 6 }, attackloot: { r1: 200, r2: 0, r3: 0, r4: 0 } };
    expect(await run(finalSave())).toBeNull();
    const after = structuredClone({ purse: userSave.iresources, army: inferno.monsters, tribe: tribeState() });

    expect(await sendCheckpoint("214", SCRATCH, 2_000, [INFERNO_BASEID])).toMatchObject({
      data: { reason: "no-session" },
    });
    expect(await finaliseRowlessAttacksOf(ATTACKER, "load")).toBe(0);
    expect(structuredClone({ purse: userSave.iresources, army: inferno.monsters, tribe: tribeState() })).toEqual(after);
  });
  test("a crash after the final save's write: neither a resent save nor the finaliser lands it again", async () => {
    startSession();
    sets.clear();
    canned = { damage: 30, flung: { IC1: 6 }, attackloot: { r1: 200, r2: 0, r3: 0, r4: 0 } };
    await sendCheckpoint("214", SCRATCH, 1_200, [INFERNO_BASEID]);

    // The save lands, then the server dies before the session ends.
    crashOn = (key) => key === infernoTribeSessionKey(ATTACKER);
    expect(await run(finalSave())).not.toBeNull();
    crashOn = null;
    expect(store.has(infernoTribeSessionKey(ATTACKER))).toBe(true);
    expect(store.has(rowlessCheckpointKey(REF))).toBe(true);
    const snapshot = () =>
      structuredClone({ purse: userSave.iresources, points: inferno.points, army: inferno.monsters, tribe: tribeState() });
    const after = snapshot();
    expect(after.points).toBe("200");
    expect(inputs).toHaveLength(1);

    // The resent save is told it is saved (patch 10.2), and lands nothing more.
    const resent = finalSave();
    expect(await run(resent)).toBeNull();
    expect(resent.body).toMatchObject({ alreadysaved: 1, tribe: { damage: 30 } });
    expect(await finaliseRowlessAttacksOf(ATTACKER, "load")).toBe(0);
    expect(snapshot()).toEqual(after);
    expect(store.has(infernoTribeSessionKey(ATTACKER))).toBe(false);
    expect(store.has(rowlessCheckpointKey(REF))).toBe(false);
  });
});

describe("the dashboard's monster counts (owner, 23 Nov 2026)", () => {
  test("the final save counts a Moloch camp at the level the map shows it, once", async () => {
    const { currentInfernoTribes, infernoYardLevel } = await import("./infernoTribes.js");
    const shown = currentInfernoTribes(infernoYardLevel(inferno as never)).find((slot) => slot.baseid === "214")!.level;
    startSession();
    canned = { damage: 30, flung: { IC1: 6 }, attackloot: { r1: 0, r2: 0, r3: 0, r4: 0 } };
    expect(await run(finalSave())).toBeNull();
    await run(finalSave());
    await settle();

    expect(usage).toHaveLength(1);
    expect(usage[0]).toMatchObject({
      attackerUserid: ATTACKER,
      mode: "camp",
      arena: "inferno",
      tribe: "moloch",
      campLevel: shown,
      monsters: { IC1: { f: 6 } },
      damageAfter: 30,
      replayed: true,
    });
  });

  test("the finaliser counts one left without a save", async () => {
    startSession();
    sets.clear();
    canned = { damage: 30, flung: { IC1: 6 }, attackloot: { r1: 0, r2: 0, r3: 0, r4: 0 } };
    await sendCheckpoint("214", SCRATCH, 1_200, [INFERNO_BASEID]);
    expect(await finaliseRowlessAttacksOf(ATTACKER, "load")).toBe(1);
    await settle();

    expect(usage).toHaveLength(1);
    expect(usage[0]).toMatchObject({ tribe: "moloch", replayed: true });
  });
});

const { servedInfernoTribeYard } = await import("./infernoTribeMap.js");
const { respawnInfernoTribe } = await import("./infernoTribes.js");
const { servedDefenderForces } = await import("../base/combat/defenderForces.js");

/**
 * Patch 9.7 (owner's fix A, 2 Dec 2026): the defenders a Moloch tribe's
 * Housing Bunker loses stay lost until the tribe respawns, as in Flash; a
 * fallen Housing Bunker's monsters die with it.
 */
describe("killed defenders stay dead until the tribe respawns (patch 9.7)", () => {
  const TRIBE = "220";
  const BUNKER = 123;

  /** The tribe as an attack start serves it now, from the stored state. */
  const served = () => servedInfernoTribeYard(infernoTribeYardOf(TRIBE)!, TRIBE, tribeState(TRIBE) as never);

  test("the data file has one Housing Bunker holding ten Spurtz on this tribe", () => {
    const rows = infernoTribeYardOf(TRIBE)!.buildingdata as Record<string, { t: number; id: number }>;
    expect(Object.values(rows).filter((row) => row.t === 128).map((row) => row.id)).toEqual([BUNKER]);
    expect(infernoTribeYardOf(TRIBE)!.monsters).toEqual({ IC1: 10 });
  });

  test("the ones the battle killed stay dead: the next attack serves only the survivors", async () => {
    startSession(TRIBE);
    canned = { damage: 20, bunkerGarrisons: { [BUNKER]: { IC1: 4 } } };
    expect(await run(finalSave(TRIBE))).toBeNull();
    expect(tribeState(TRIBE)!.monsters).toEqual({ IC1: 4 });

    // The next start serves four, and its landing fights from the same four.
    const second = served();
    expect(second.monsters).toEqual({ IC1: 4 });
    const forces = await servedDefenderForces(second);
    startSession(TRIBE, 780, forces, ATTACK_ID + 1);
    canned = { damage: 25, bunkerGarrisons: { [BUNKER]: { IC1: 1 } } };
    expect(await run(finalSave(TRIBE, { attackid: String(ATTACK_ID + 1) }))).toBeNull();
    expect(inputs[1]!.defence).toEqual(forces);
    expect(tribeState(TRIBE)!.monsters).toEqual({ IC1: 1 });
  });

  test("a Housing Bunker that falls takes its monsters with it, the ones out of it too", async () => {
    startSession(TRIBE);
    canned = { damage: 30, buildinghealthdata: { [BUNKER]: 0 }, bunkerGarrisons: { [BUNKER]: { IC1: 7 } } };
    expect(await run(finalSave(TRIBE))).toBeNull();
    expect(tribeState(TRIBE)!.monsters).toEqual({});
    // A kept {} is none at all, never the data file's ten again.
    expect(served().monsters).toEqual({});
    expect((await servedDefenderForces(served())).bunkers).toEqual({});
  });

  test("the respawn brings the data file's defenders back", async () => {
    startSession(TRIBE);
    canned = { damage: 20, bunkerGarrisons: { [BUNKER]: { IC1: 2 } } };
    expect(await run(finalSave(TRIBE))).toBeNull();
    expect(served().monsters).toEqual({ IC1: 2 });

    respawnInfernoTribe(tribeState(TRIBE) as never);
    expect(tribeState(TRIBE)!.monsters).toBeUndefined();
    expect(served().monsters).toEqual({ IC1: 10 });
  });

  test("an attack left without a save stores the survivors from its checkpoint's battle", async () => {
    startSession(TRIBE);
    sets.clear();
    canned = { damage: 10, bunkerGarrisons: { [BUNKER]: { IC1: 6 } } };
    expect(await sendCheckpoint(TRIBE, SCRATCH, 1_200, [INFERNO_BASEID])).toMatchObject({ stored: true });
    expect(await finaliseRowlessAttacksOf(ATTACKER, "load")).toBe(1);
    expect(tribeState(TRIBE)!.monsters).toEqual({ IC1: 6 });
  });

  test("with no battle to replay the tribe keeps the defenders it had", async () => {
    maproom = { userid: ATTACKER, tribedata: [{ baseid: TRIBE, tribeHealthData: {}, monsters: { IC1: 3 } }] };
    startSession(TRIBE);
    const ctx = finalSave(TRIBE, { flinglog: "" });
    expect(await run(ctx)).toBeNull();
    expect(inputs).toHaveLength(0);
    expect(tribeState(TRIBE)!.monsters).toEqual({ IC1: 3 });
  });

  test("two real battles: the survivors of the first are all the second fights, and fewer come out of it", async () => {
    const fling = (attackid: number, count: number) =>
      finalSave(TRIBE, {
        attackid: String(attackid),
        // Spurtz at the Housing Bunker's corner of the yard: the bunker stands, some defenders die.
        flinglog: JSON.stringify({
          v: 1,
          seed: 7,
          events: [{ kind: "fling", t: 40, x: 420, y: -160, r: 60, monsters: { IC1: count } }],
        }),
      });

    startSession(TRIBE, 780, await servedDefenderForces(served()));
    expect(await run(fling(ATTACK_ID, 15))).toBeNull();
    const first = (tribeState(TRIBE)!.monsters as Record<string, number>).IC1 ?? 0;
    expect(Number(tribeState(TRIBE)!.tribeHealthData[BUNKER])).toBeGreaterThan(0);
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThan(10);

    // The second start deals exactly the survivors into the Housing Bunker.
    const forces = await servedDefenderForces(served());
    const garrison = Object.values(forces.bunkers).flatMap((bunker) => Object.values(bunker as Record<string, number>));
    expect(garrison.reduce((sum, count) => sum + count, 0)).toBe(first);
    startSession(TRIBE, 780, forces, ATTACK_ID + 1);
    expect(await run(fling(ATTACK_ID + 1, 6))).toBeNull();
    expect(inputs[1]!.defence).toEqual(forces);
    expect((tribeState(TRIBE)!.monsters as Record<string, number>).IC1 ?? 0).toBeLessThanOrEqual(first);
  });

  test("a real battle left mid-fight keeps the defenders still out and alive, not only the ones home", async () => {
    startSession(TRIBE, 780, await servedDefenderForces(served()));
    sets.clear();
    const log = { v: 1, seed: 7, events: [{ kind: "fling", t: 40, x: 420, y: -160, r: 60, monsters: { IC1: 15 } }] };
    // Its last checkpoint while the Spurtz are still out fighting.
    expect(await sendCheckpoint(TRIBE, log, 550, [INFERNO_BASEID])).toMatchObject({ stored: true });
    expect(await finaliseRowlessAttacksOf(ATTACKER, "load")).toBe(1);
    const kept = (tribeState(TRIBE)!.monsters as Record<string, number>).IC1 ?? 0;
    expect(Number(tribeState(TRIBE)!.tribeHealthData[BUNKER])).toBeGreaterThan(0);
    expect(kept).toBeGreaterThan(0);
    expect(kept).toBeLessThan(10);
  });

  test("a real battle that brings the Housing Bunker down leaves the tribe no defenders", async () => {
    startSession(TRIBE, 780, await servedDefenderForces(served()));
    const log = { v: 1, seed: 7, events: [{ kind: "fling", t: 40, x: 300, y: 150, r: 60, monsters: { IC1: 30, IC2: 5 } }] };
    expect(await run(finalSave(TRIBE, { flinglog: JSON.stringify(log) }))).toBeNull();
    expect(tribeState(TRIBE)!.tribeHealthData[BUNKER]).toBe(0);
    expect(tribeState(TRIBE)!.monsters).toEqual({});
  });
});
