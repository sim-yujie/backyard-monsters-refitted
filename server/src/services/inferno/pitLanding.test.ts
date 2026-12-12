import { afterEach, beforeEach, describe, expect, mock, setSystemTime, test } from "bun:test";
import type { Context } from "koa";

import type { AbandonedInput, AbandonedOutcome } from "../base/combat/abandonedAttack.js";

/**
 * The pit floor landing (beta 12, `pitLanding.ts`): a `/base/save` naming a
 * floor lands the server's own battle as a Moloch tribe's does (the same
 * session, lock and replay; this harness is `infernoTribeLanding.test.ts`'s),
 * with the Descent's outcome: 90% clears the floor and pays the rest of its
 * loot and its milestone once; less keeps the floor's health, defenders and
 * loot given for the next attack.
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
let progressRow: Record<string, unknown> | null;
let flushes = 0;
let transactions = 0;

const em = {
  populate: async (user: Record<string, unknown>) => {
    user.save = userSave;
  },
  findOne: async (entity: { name: string }, where: Record<string, unknown>) => {
    if (entity.name === "InfernoMaproom") return maproom;
    if (entity.name === "InfernoProgress") return progressRow;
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
    if ((entity as { constructor?: { name?: string } })?.constructor?.name === "InfernoProgress") {
      progressRow = entity as Record<string, unknown>;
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
  progressRow = { userid: ATTACKER, pit_opened_at: new Date(), pit_destroyed: [], pit_best: [], pit_yards: {}, pit_rewards: {}, pit_raid: {} };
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


const { PIT_MONSTER_1, pitFloorLoot } = await import("../../config/PitConfig.js");
const { pitFloorYardOf } = await import("./pit.js");
const { startPitAttack } = await import("../../controllers/inferno/pitAttack.js");

/** A floor's Under Hall id. */
const floorHall = (floor: number): string =>
  String(Object.values(pitFloorYardOf(floor)!.buildingdata as Record<string, { t: number; id: number }>).find((row) => row.t === 14)!.id);

describe("starting a floor attack", () => {
  const attacker = () => ({ userid: ATTACKER, username: "raider" }) as never;
  const reason = async (baseid: string) => {
    try {
      await startPitAttack(em as never, attacker(), baseid, now());
    } catch (caught) {
      return (caught as { data?: { reason?: string } }).data?.reason;
    }
    return null;
  };

  test("refused while the pit is sealed, and for any floor but the next", async () => {
    progressRow = null;
    expect(await reason("401")).toBe("pitSealed");
    progressRow = { userid: ATTACKER, pit_opened_at: new Date(), pit_destroyed: [1], pit_best: [92] };
    expect(await reason("401")).toBe("notNextFloor");
    expect(await reason("403")).toBe("notNextFloor");
    expect(await reason("411")).toBe("floorClosed");
    expect(await reason("214")).toBe("notPitFloor");
  });

  test("the next floor starts from the Inferno yard's Compound, a tribe's session on the floor", async () => {
    const start = await startPitAttack(em as never, attacker(), "401", now());
    expect(start).toMatchObject({ kind: "pit", yardkind: "inferno", floor: 1, armybaseid: INFERNO_BASEID, army: ARMY, flingercapacity: 780 });
    const session = JSON.parse(store.get(infernoTribeSessionKey(ATTACKER))!);
    expect(session.baseid).toBe("401");
  });

  test("a floor with damage kept is served as the last attack left it", async () => {
    progressRow!.pit_yards = { "401": { health: { [floorHall(1)]: 50 }, looted: {}, monsters: {} } };
    const start = await startPitAttack(em as never, attacker(), "401", now());
    expect((start.base.buildinghealthdata as Record<string, number>)[floorHall(1)]).toBe(50);
  });
});

describe("landing a floor attack", () => {
  test("below 90%: the floor keeps its damage, its loot given and its defenders; nothing more is paid", async () => {
    startSession("401");
    canned = { damage: 64, buildinghealthdata: { [floorHall(1)]: 100 }, attackloot: { r1: 3_000, r2: 0, r3: 0, r4: 0 } };
    const ctx = finalSave("401");
    expect(await run(ctx)).toBeNull();
    await settle();
    const landed = ctx.body.tribe!;
    expect(landed).toMatchObject({ won: false, damage: 64, respawnat: 0 });
    expect(landed.pit).toMatchObject({ floor: 1, cleared: false, next: 1, milestone: null });
    expect(landed.loot).toEqual({ r1: 3_000, r2: 0, r3: 0, r4: 0 });
    expect(progressRow!.pit_destroyed).toEqual([0]);
    expect(progressRow!.pit_best).toEqual([64]);
    const kept = (progressRow!.pit_yards as Record<string, any>)["401"];
    expect(kept.health).toEqual({ [floorHall(1)]: 100 });
    expect(kept.looted.r1).toBe(3_000);
    // The monsters that fought left the Compound.
    expect((inferno.monsters as { housed: Record<string, number> }).housed.IC1).toBe(ARMY.IC1 - 6);
  });

  test("90%: cleared; the rest of the floor's loot paid into the purse, up to its caps; the next floor opens", async () => {
    startSession("401");
    progressRow!.pit_yards = { "401": { health: {}, looted: { r1: 1_000, r2: 0, r3: 0, r4: 0 } } };
    canned = { damage: 91, attackloot: { r1: 500, r2: 0, r3: 0, r4: 0 } };
    const ctx = finalSave("401");
    expect(await run(ctx)).toBeNull();
    await settle();
    const landed = ctx.body.tribe!;
    const pool = pitFloorLoot(1);
    expect(landed).toMatchObject({ won: true, damage: 91 });
    expect(landed.pit).toMatchObject({ floor: 1, cleared: true, next: 2, clearloot: { r1: pool.r1 - 1_500, r2: pool.r2 } });
    expect(landed.loot.r1).toBe(pool.r1 - 1_000);
    expect(progressRow!.pit_destroyed).toEqual([1]);
    expect((progressRow!.pit_yards as Record<string, unknown>)["401"]).toBeUndefined();
    // The purse took what its caps let it.
    const cap = infernoStorageCap(inferno as never);
    expect((userSave.iresources as Record<string, number>).r1).toBe(Math.min(cap, 9_000 + pool.r1 - 1_000));
  });

  test("floor 10 cleared: 50 Shiny and new Inferno monster 1 unlocked (placeholder), once", async () => {
    progressRow!.pit_destroyed = [1, 1, 1, 1, 1, 1, 1, 1, 1];
    progressRow!.pit_rewards = { "5": 1 };
    userSave.credits = 10;
    startSession("410");
    canned = { damage: 100 };
    const ctx = finalSave("410");
    expect(await run(ctx)).toBeNull();
    await settle();
    expect(ctx.body.tribe!.pit).toMatchObject({ floor: 10, cleared: true, next: null, milestone: { shiny: 50, monster: PIT_MONSTER_1.id } });
    expect(userSave.credits).toBe(60);
    expect(Object.keys(progressRow!.pit_rewards as object).sort()).toEqual(["10", "5"]);
  });

  test("a save for the floor with no attack behind it is refused, and nothing is written", async () => {
    const err = await run(finalSave("401"));
    expect(err?.data?.reason).toBeDefined();
    expect(transactions).toBe(0);
  });
});
