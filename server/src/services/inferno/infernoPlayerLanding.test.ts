import { afterEach, beforeEach, describe, expect, mock, setSystemTime, test } from "bun:test";
import { afterPlaying } from "../../testing/afterPlaying.js";
import type { Context } from "koa";
import { RULES_VERSION } from "../defences/rulesVersion.js";

import type { AbandonedInput, AbandonedOutcome } from "../base/combat/abandonedAttack.js";
import { attackWindowSeconds, LANDING_HOLD_SECONDS } from "../base/attackWindow.js";

/**
 * The landing of an attack on another player's Inferno yard (WP 3.3,
 * `docs/design/inferno.md` §2.7): the `/base/save` that ends it lands the
 * server's own battle, once, for the attack `POST /bm/inferno/attack/start`
 * minted on that yard. The loot moves from the defender's Inferno purse to
 * the attacker's, up to its caps; the monsters that fought leave the
 * attacker's Housing Bunkers; a fallen Housing Bunker takes its housed
 * monsters with it; the defender gets damage protection; both revenge lists
 * count the attack.
 */

const ATTACKER = 3501;
const DEFENDER = 4501;
const INFERNO_BASEID = "6000";
const TARGET_BASEID = "7000";
const TARGET_SAVEID = 70;
const ATTACK_ID = 7171;
const ARMY = { IC1: 10 };
const FORCES = { bunkers: { 50: { IC1: 3 }, 51: { IC1: 3 } }, defenderLevels: {}, defenderChampions: [] };

const store = new Map<string, string>();
let userSave: Record<string, any>;
let inferno: Record<string, any>;
let target: Record<string, any>;
let defenderMain: Record<string, any>;
let maprooms: Map<number, Record<string, any>>;
let transactions = 0;
/** Runs as a transaction begins: another request's write landing in between. */
let onTransaction: (() => void) | null = null;
const nativeUpdates: { where: Record<string, unknown>; data: Record<string, unknown> }[] = [];
/** The defender's notices (WP 3.4), as the mail rows were made. */
const notices: Record<string, any>[] = [];

const em = {
  populate: async (user: Record<string, unknown>) => {
    user.save = userSave;
  },
  findOne: async (entity: { name: string }, where: Record<string, any>) => {
    if (entity.name === "InfernoMaproom") return maprooms.get(where.userid) ?? null;
    if (entity.name === "User") {
      return where.userid === ATTACKER
        ? { userid: ATTACKER, username: "raider", pic_square: "", alliance_id: null, save: userSave }
        : { userid: where.userid, username: "defender", pic_square: "" };
    }
    if (where.basesaveid === userSave.basesaveid) return userSave;
    if (where.basesaveid === TARGET_SAVEID) return target;
    if (where.type === "main") return where.userid === DEFENDER ? defenderMain : null;
    if (String(where.baseid) === TARGET_BASEID) return target;
    return String(where.baseid) === INFERNO_BASEID ? inferno : null;
  },
  create: (entity: new () => object, data: object) => {
    if (entity.name === "Message") notices.push(data);
    return Object.assign(new entity(), data);
  },
  // The notice is written in a context of its own.
  fork: () => em,
  persist: (entity: Record<string, any>) => {
    if (entity?.constructor?.name === "InfernoMaproom") maprooms.set(entity.userid, entity);
  },
  flush: async () => {},
  count: async () => 0,
  nativeUpdate: async (_entity: unknown, where: Record<string, unknown>, data: Record<string, unknown>) => {
    nativeUpdates.push({ where, data });
    return 1;
  },
  find: async () => [],
  // The notice's thread number (`nextThreadId.ts`).
  execute: async (sql: string) => (sql.includes("nextval") ? [{ id: "1" }] : []),
  transactional: async (run: (tx: unknown) => Promise<unknown>) => {
    transactions += 1;
    onTransaction?.();
    return run(em);
  },
  // `isBot`, on a second attack's start.
  getContext: () => ({ global: true, findOne: em.findOne }),
};

/** The stand-in ORM's entity manager: only it skips the request context. */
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
    del: async (key: string) => (store.delete(key) ? 1 : 0),
    incr: async (key: string) => {
      const count = Number(store.get(key) ?? 0) + 1;
      store.set(key, String(count));
      return count;
    },
    expire: async () => 1,
    sadd: async (key: string, member: string) => {
      const set = new Set(JSON.parse(store.get(key) ?? "[]") as string[]).add(member);
      store.set(key, JSON.stringify([...set]));
      return 1;
    },
    srem: async (key: string, member: string) => {
      const set = new Set(JSON.parse(store.get(key) ?? "[]") as string[]);
      set.delete(member);
      store.set(key, JSON.stringify([...set]));
      return 1;
    },
    smembers: async (key: string) => JSON.parse(store.get(key) ?? "[]") as string[],
  },
}));

const core = await import("@mikro-orm/core");
const RealRequestContext = core.RequestContext;
const realCreate = core.RequestContext.create.bind(core.RequestContext);
mock.module("@mikro-orm/core", () => ({
  ...core,
  // As in `finaliseAttack.test.ts`: only the stand-in's entity manager skips the context.
  RequestContext: Object.assign(Object.create(RealRequestContext), {
    create: (orm: unknown, next: () => unknown) => (orm === fakeOrmEm ? next() : realCreate(orm as never, next as never)),
  }),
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

const REAL_RUNNER = "../base/combat/replayRunner.ts?real";
const realRunner = (await import(REAL_RUNNER)) as typeof import("../base/combat/replayRunner.js");
let canned: Partial<AbandonedOutcome> | null = null;
/** The replay runs and throws: a real failed replay. */
let replayFails = false;
/** The replay runs past its deadline (a replay pile-up, 17 Dec 2026). */
let replayTimesOut = false;
const inputs: AbandonedInput[] = [];
mock.module("../base/combat/replayRunner.js", () => ({
  ...realRunner,
  replayAbandonedInWorker: async (...args: Parameters<typeof realRunner.replayAbandonedInWorker>) => {
    inputs.push(args[0]);
    if (replayTimesOut) throw new realRunner.ReplayTimeoutError(20_000);
    if (replayFails) throw new Error("the battle threw");
    if (canned) return outcome(canned);
    return realRunner.replayAbandonedInWorker(...args);
  },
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
const { combatConfig } = await import("../../config/CombatConfig.js");
const MODE = combatConfig.mode;
const { serialiseAttackSession } = await import("../base/attackSession.js");
const { infernoPlayerFinalLockKey, infernoPlayerSessionKey } = await import("./infernoPlayerSession.js");
const { infernoStartBuildingData } = await import("./infernoYard.js");
const { infernoStorageCap } = await import("./infernoLoad.js");
const { BaseType } = await import("../../enums/Base.js");
const { attackCheckpoint } = await import("../../controllers/base/attackCheckpoint.js");
const { infernoAttackStart } = await import("../../controllers/inferno/descentAttack.js");
const { infernoPlayerCheckpointKey, INFERNO_PLAYER_ATTACKS } = await import("./infernoPlayerSession.js");
const { attackCheckpointKey, MAX_CHECKPOINT_TICK } = await import("../base/attackCheckpoint.js");
const { replayAbandonedAttack } = await import("../base/combat/abandonedAttack.js");
const {
  closeBeforeInfernoLoad,
  closeExpiredInfernoPlayerAttacks,
  closeInfernoPlayerAttack,
  closeInfernoPlayerAttacksOf,
  INFERNO_CLOSE_ATTEMPTS,
} = await import("./infernoPlayerFinalise.js");
const { infernoPlayerRetryKey, readInfernoPlayerCloseFailures } = await import("./infernoPlayerSession.js");
const { readInfernoPlayerCheckpoint } = await import("./infernoPlayerSession.js");
const { readReplayTimeoutMark } = await import("../base/replayTimeoutMark.js");
const { landingRetryDelaySeconds } = await import("../base/attackCheckpoint.js");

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

/** The attack the start mints on the defender's yard, with their purse frozen. */
const startSession = (purse = { r1: 5_000, r2: 400, r3: 0, r4: 0 }, startedat = now()) => {
  target.attackid = ATTACK_ID;
  target.attacks = [{ name: "raider", starttime: now() }];
  store.set(
    infernoPlayerSessionKey(TARGET_SAVEID),
    JSON.stringify({
      baseid: TARGET_BASEID,
      flingerCapacity: 780,
      session: serialiseAttackSession({
        attackerid: ATTACKER,
        attackid: ATTACK_ID,
        startedat,
        rules: RULES_VERSION,
        entryHoused: { [INFERNO_BASEID]: { ...ARMY } },
        defenderForces: FORCES as never,
        defenderResources: purse,
        attackerAcademy: {},
      }),
    })
  );
  store.set(INFERNO_PLAYER_ATTACKS, JSON.stringify([String(TARGET_SAVEID)]));
};

const SCRATCH = { v: 1, seed: 7, events: [{ kind: "fling", t: 40, x: 300, y: 150, r: 100, monsters: { IC1: 6 } }] };

const ctxFor = (body: Record<string, string>, userid = ATTACKER) =>
  ({
    authUser: { userid, username: "raider", pic_square: "" },
    request: { body: { baseid: TARGET_BASEID, basesaveid: String(TARGET_SAVEID), ...body } },
    ip: "127.0.0.1",
    path: "/base/save",
  }) as unknown as Context & { body: { player?: Record<string, any> } };

const finalSave = (extra: Record<string, string> = {}) =>
  ctxFor({ over: "1", attackid: String(ATTACK_ID), tick: "2400", flinglog: JSON.stringify(SCRATCH), ...extra });

const run = async (ctx: Context): Promise<{ data?: { reason?: string } } | null> => {
  try {
    await baseSave(ctx, async () => {});
    return null;
  } catch (caught) {
    return caught as { data?: { reason?: string } };
  }
};

const savedSwitch = process.env.INFERNO_ENABLED;

beforeEach(() => {
  usage.length = 0;
  process.env.INFERNO_ENABLED = "on";
  (combatConfig as { mode: typeof MODE }).mode = "log";
  canned = null;
  replayFails = false;
  replayTimesOut = false;
  inputs.length = 0;
  store.clear();
  transactions = 0;
  onTransaction = null;
  nativeUpdates.length = 0;
  notices.length = 0;
  userSave = {
    userid: ATTACKER,
    baseid: "5000",
    basesaveid: 9,
    baseid_inferno: INFERNO_BASEID,
    resources: {},
    iresources: { r1: 0, r2: 0, r3: 0, r4: 0 },
    buildingdata: {},
    storedata: {},
    academy: {},
    champion: [],
  };
  inferno = {
    baseid: INFERNO_BASEID,
    basesaveid: 60,
    type: BaseType.INFERNO,
    userid: ATTACKER,
    saveuserid: ATTACKER,
    attackid: 0,
    attacks: [],
    points: "0",
    basevalue: "0",
    buildingdata: { ...infernoStartBuildingData(), "50": { t: 128, id: 50, l: 4, X: 200, Y: 200 } },
    buildinghealthdata: {},
    academy: {},
    monsters: { housed: { ...ARMY } },
    storedata: {},
    resources: {},
  };
  target = {
    baseid: TARGET_BASEID,
    basesaveid: TARGET_SAVEID,
    type: BaseType.INFERNO,
    userid: DEFENDER,
    saveuserid: DEFENDER,
    attackid: 0,
    attacks: [],
    protected: 0,
    damage: 0,
    points: "0",
    basevalue: "0",
    buildingdata: {
      ...infernoStartBuildingData(),
      "50": { t: 128, id: 50, l: 1, X: 200, Y: 200 },
      "51": { t: 128, id: 51, l: 1, X: 300, Y: 200 },
    },
    buildinghealthdata: {},
    academy: {},
    monsters: { housed: { IC1: 6 } },
    storedata: {},
    resources: {},
  };
  defenderMain = { userid: DEFENDER, type: "main", baseid_inferno: TARGET_BASEID, iresources: { r1: 5_000, r2: 400, r3: 0, r4: 0 } };
  maprooms = new Map();
});

afterEach(() => {
  // Bun keeps module mocks across files: a battle left canned here would be
  // every later file's replay (CI run 41459356322, finaliseAttack.test.ts).
  canned = null;
  replayFails = false;
  replayTimesOut = false;
  if (savedSwitch === undefined) delete process.env.INFERNO_ENABLED;
  else process.env.INFERNO_ENABLED = savedSwitch;
  (combatConfig as { mode: typeof MODE }).mode = MODE;
});

describe("binding", () => {
  test("a save with no attack behind it is refused, and nothing is written", async () => {
    target.attackid = ATTACK_ID;
    const err = await run(finalSave());
    expect(err?.data?.reason).toBeDefined();
    expect(transactions).toBe(0);
  });

  test("a save from someone else than the attacker is refused", async () => {
    startSession();
    const err = await run(ctxFor({ over: "1", attackid: String(ATTACK_ID), flinglog: JSON.stringify(SCRATCH) }, 9999));
    expect(err?.data?.reason).toBeDefined();
    expect(transactions).toBe(0);
    expect(store.has(infernoPlayerSessionKey(TARGET_SAVEID))).toBe(true);
  });

  test("a save with another attack id is refused", async () => {
    startSession();
    expect((await run(finalSave({ attackid: "1" })))?.data?.reason).toBeDefined();
    expect(transactions).toBe(0);
  });

  test("a save without over writes nothing and keeps the session", async () => {
    startSession();
    const ctx = ctxFor({ attackid: String(ATTACK_ID), flinglog: JSON.stringify(SCRATCH) });
    expect(await run(ctx)).toBeNull();
    expect(ctx.body.player).toBeUndefined();
    expect(transactions).toBe(0);
    expect(store.has(infernoPlayerSessionKey(TARGET_SAVEID))).toBe(true);
  });
});

describe("landing", () => {
  test("a yard another attack took between the binding and the lock lands nothing, and keeps that attack's session", async () => {
    startSession();
    canned = { damage: 30, attackloot: { r1: 1_000, r2: 0, r3: 0, r4: 0 }, defenderDelta: { r1: -1_000, r2: 0, r3: 0, r4: 0 } };
    onTransaction = () => {
      target.attackid = 999;
      const other = JSON.parse(store.get(infernoPlayerSessionKey(TARGET_SAVEID))!);
      other.session = serialiseAttackSession({ attackerid: 8888, attackid: 999, startedat: now() });
      store.set(infernoPlayerSessionKey(TARGET_SAVEID), JSON.stringify(other));
    };
    const err = await run(finalSave({ attackloot: JSON.stringify({ r1: 1_000 }) }));
    expect(err?.data?.reason).toBe("superseded");
    expect(defenderMain.iresources.r1).toBe(5_000);
    expect(userSave.iresources.r1).toBe(0);
    // No loot points for an attack that did not land (patch 7.7.2).
    expect(inferno.points).toBe("0");
    expect(target.attackid).toBe(999);
    expect(notices).toEqual([]);
    // The newer attack's session is not ended by the older one's save.
    const { readInfernoPlayerSession } = await import("./infernoPlayerSession.js");
    expect((await readInfernoPlayerSession(TARGET_SAVEID))?.session.attackid).toBe(999);
  });

  test("ending an attack leaves a session another attack holds", async () => {
    const { endInfernoPlayerSession } = await import("./infernoPlayerSession.js");
    startSession();
    expect(await endInfernoPlayerSession(TARGET_SAVEID, 1)).toBe(false);
    expect(store.has(infernoPlayerSessionKey(TARGET_SAVEID))).toBe(true);
    expect(await endInfernoPlayerSession(TARGET_SAVEID, ATTACK_ID)).toBe(true);
    expect(store.has(infernoPlayerSessionKey(TARGET_SAVEID))).toBe(false);
  });

  test("the loot moves purse to purse, up to the attacker's caps; the army and the mark settle", async () => {
    startSession();
    const cap = infernoStorageCap(inferno as never);
    userSave.iresources.r1 = cap - 1_000;
    canned = {
      damage: 30.4,
      flung: { IC1: 6 },
      attackloot: { r1: 2_000, r2: 100, r3: 0, r4: 0 },
      defenderDelta: { r1: -2_000, r2: -100, r3: 0, r4: 0 },
      buildinghealthdata: { "50": 400 },
      bunkerGarrisons: { 50: { IC1: 3 }, 51: { IC1: 3 } },
    };
    const ctx = finalSave({ attackloot: JSON.stringify({ r1: 2_000, r2: 100 }), resources: JSON.stringify({ r1: -2_000, r2: -100 }) });
    expect(await run(ctx)).toBeNull();

    const player = ctx.body.player!;
    expect(player.damage).toBe(30);
    expect(player.loot).toEqual({ r1: 2_000, r2: 100, r3: 0, r4: 0 });
    expect(player.lootcredited).toEqual({ r1: 1_000, r2: 100, r3: 0, r4: 0 });
    expect(player.total).toEqual({ r1: cap, r2: 100, r3: 0, r4: 0 });
    expect(player.housedlost).toEqual({});
    // The defender's purse lost the whole loot, whatever fitted the attacker's.
    expect(defenderMain.iresources).toMatchObject({ r1: 3_000, r2: 300 });
    // One point per resource taken, the 1,000 that did not fit included, on
    // the attacker's Inferno yard, never their main save or the defender's
    // rows (patch 7.7.2, `ATTACK.as:1002`).
    expect(inferno.points).toBe("2100");
    expect(userSave.points).toBeUndefined();
    expect(target.points).toBe("0");
    expect(defenderMain.points).toBeUndefined();
    // The monsters that fought left the attacker's Housing Bunkers.
    expect(inferno.monsters.housed).toEqual({ IC1: 4 });
    expect(target).toMatchObject({ attackid: 0, damage: 30, buildinghealthdata: { "50": 400 } });
    expect(target.monsters.housed).toEqual({ IC1: 6 });
    // No garrison is written onto a Housing Bunker.
    expect(target.buildingdata["50"].m).toBeUndefined();
    expect(transactions).toBe(1);
    expect(store.has(infernoPlayerSessionKey(TARGET_SAVEID))).toBe(false);
    expect(store.has(infernoPlayerFinalLockKey(TARGET_SAVEID))).toBe(false);
    // The defender is told, in Inferno words (WP 3.4).
    expect(notices).toHaveLength(1);
    expect(notices[0]).toMatchObject({
      targetid: DEFENDER,
      messagetype: "infernoattacked",
      byuserid: ATTACKER,
      subject: "raider attacked your Inferno yard",
      message: "It was left 30% damaged. 2,000 Bone and 100 Coal were looted.",
    });
  });

  test("a fallen Housing Bunker loses all it housed; the standing one keeps what the battle left it", async () => {
    startSession();
    canned = {
      damage: 20,
      buildinghealthdata: { "50": 0 },
      bunkerGarrisons: { 50: { IC1: 1 }, 51: { IC1: 2 } },
    };
    const ctx = finalSave();
    expect(await run(ctx)).toBeNull();
    expect(target.monsters.housed).toEqual({ IC1: 2 });
    expect(ctx.body.player!.housedlost).toEqual({ IC1: 4 });
  });

  test("the purse gives up no more than it holds", async () => {
    startSession({ r1: 5_000, r2: 0, r3: 0, r4: 0 });
    defenderMain.iresources.r1 = 500; // spent since the attack began
    canned = { attackloot: { r1: 2_000, r2: 0, r3: 0, r4: 0 }, defenderDelta: { r1: -2_000, r2: 0, r3: 0, r4: 0 } };
    const ctx = finalSave({ attackloot: JSON.stringify({ r1: 2_000 }) });
    expect(await run(ctx)).toBeNull();
    expect(defenderMain.iresources.r1).toBe(0);
    expect(ctx.body.player!.loot.r1).toBe(500);
    // The credit was worked out over the 5,000 the start froze; only the 500 the purse gave up is banked.
    expect(ctx.body.player!.lootcredited.r1).toBe(500);
    expect(userSave.iresources.r1).toBe(500);
  });

  test("no loot is made from nothing: with the defender's main row gone, nothing is credited", async () => {
    startSession();
    defenderMain = null as never;
    canned = { damage: 20, attackloot: { r1: 2_000, r2: 100, r3: 0, r4: 0 }, defenderDelta: { r1: -2_000, r2: -100, r3: 0, r4: 0 } };
    const ctx = finalSave({ attackloot: JSON.stringify({ r1: 2_000, r2: 100 }), resources: JSON.stringify({ r1: -2_000, r2: -100 }) });
    expect(await run(ctx)).toBeNull();
    expect(ctx.body.player!.loot).toEqual({ r1: 0, r2: 0, r3: 0, r4: 0 });
    expect(ctx.body.player!.lootcredited).toEqual({ r1: 0, r2: 0, r3: 0, r4: 0 });
    expect(userSave.iresources).toMatchObject({ r1: 0, r2: 0 });
  });

  test("a player below level 20 keeps Flash's low-level bonus, on what the defender really lost", async () => {
    const { creditPaidFor } = await import("./infernoPlayerLanding.js");
    const lost = { r1: 1_000, r2: 0, r3: 0, r4: 0 };
    // Level 10: 30% more (`ATTACK.as:678-680`), never more than the credit asked.
    expect(creditPaidFor({ r1: 2_000, r2: 50, r3: 0, r4: 0 }, lost, 10)).toEqual({ r1: 1_300, r2: 0, r3: 0, r4: 0 });
    expect(creditPaidFor({ r1: 1_100, r2: 0, r3: 0, r4: 0 }, lost, 10).r1).toBe(1_100);
    expect(creditPaidFor({ r1: 2_000, r2: 0, r3: 0, r4: 0 }, lost, 40).r1).toBe(1_000);
  });

  test("50% damage gives the defender 36 hours' protection", async () => {
    startSession();
    canned = { damage: 55 };
    const at = now();
    expect(await run(finalSave())).toBeNull();
    expect(target.protected).toBeGreaterThanOrEqual(at + 36 * 3_600);
  });

  test("less damage, a first attack: no protection", async () => {
    startSession();
    canned = { damage: 10 };
    expect(await run(finalSave())).toBeNull();
    expect(target.protected).toBe(0);
  });

  test("both revenge lists count the attack; an out-of-range one is paid back", async () => {
    startSession();
    maprooms.set(ATTACKER, { userid: ATTACKER, neighbors: [{ userid: DEFENDER, attacksfrom: 2, attacksto: 0, retaliatecount: 0 }] });
    canned = { damage: 10 };
    expect(await run(finalSave())).toBeNull();
    const mine = maprooms.get(ATTACKER)!.neighbors.find((one: { userid: number }) => one.userid === DEFENDER);
    // In range: the attack counts, no revenge is paid back.
    expect([mine.attacksto, mine.retaliatecount]).toEqual([1, 0]);
    const theirs = maprooms.get(DEFENDER)!.neighbors;
    expect(theirs.map((one: { userid: number; attacksfrom: number }) => [one.userid, one.attacksfrom])).toEqual([[ATTACKER, 1]]);
  });

  test("the real replay fights the yard as an Inferno yard with the served defence and the frozen purse", async () => {
    startSession();
    const ctx = finalSave();
    expect(await run(ctx)).toBeNull();
    const input = inputs[0]!;
    expect(input.defender.kind).toBe("inferno");
    expect(input.defender.resources).toEqual({ r1: 5_000, r2: 400, r3: 0, r4: 0 });
    expect(input.defence?.bunkers).toEqual(FORCES.bunkers);
    expect(ctx.body.player).toBeDefined();
  });

  test("no siege weapon in an Inferno attack (owner: siege is for the overworld): the Decoy is cut and none is spent", async () => {
    // The attacker holds a Decoy on the surface, and a doctored log drops it.
    const stock = { decoy: { level: 1, quantity: 2 } };
    userSave.siege = structuredClone(stock);
    startSession();
    const log = {
      ...SCRATCH,
      events: [...SCRATCH.events, { kind: "siege", t: 60, x: 300, y: 150, weapon: "decoy" }],
    };
    const ctx = finalSave({ flinglog: JSON.stringify(log) });
    expect(await run(ctx)).toBeNull();
    const input = inputs[0]!;
    expect(input.log.events.map((event) => event.kind)).toEqual(["fling"]);
    expect(input.attacker.siege).toBeNull();
    expect(userSave.siege).toEqual(stock);
  });
});

/** The client's checkpoint of the attack as it runs (`/base/checkpoint`). */
const checkpoint = async (tick = 900, log = SCRATCH) => {
  const ctx = {
    authUser: { userid: ATTACKER, username: "raider" },
    request: {
      body: {
        basesaveid: String(TARGET_SAVEID),
        attackid: String(ATTACK_ID),
        tick: String(tick),
        flinglog: JSON.stringify(log),
        sources: JSON.stringify([INFERNO_BASEID]),
      },
    },
  } as unknown as Context & { body: { stored?: boolean } };
  await afterPlaying(tick, async () => attackCheckpoint(ctx, async () => {}));
  return ctx.body;
};

/**
 * What a Magma producer holds is its own, not yet in the bank. An attacker who
 * empties it is paid for it, and it leaves the producer (bug #119: the battle
 * showed 31K Magma looted from producers over an empty bank, none was paid,
 * and the producers stayed full).
 */
describe("loot out of the producers (bug #119)", () => {
  const FULL = { "60": 5_670, "61": 5_670, "62": 2_160, "63": 2_160 };
  const ALL = 15_660;
  const none = { r1: 0, r2: 0, r3: 0, r4: 0 };

  /** Four full Magma producers on the defender's yard, and what the bank holds. */
  const producers = (bank: Partial<typeof none> = {}) => {
    Object.entries(FULL).forEach(([id, st], at) => {
      target.buildingdata[id] = { t: 4, id: Number(id), l: st === 5_670 ? 3 : 2, X: -200 + at * 100, Y: 400, st, pr: 0 };
    });
    defenderMain.iresources = { ...none, ...bank };
    startSession({ ...none, ...bank });
  };
  const held = () => Object.keys(FULL).map((id) => target.buildingdata[id].st);
  const land = async (magma: number, lost = magma) => {
    const ctx = finalSave({ attackloot: JSON.stringify({ r4: magma }), resources: JSON.stringify({ r4: -lost }) });
    expect(await run(ctx)).toBeNull();
    return ctx.body.player!;
  };
  const taken = (extra: Partial<AbandonedOutcome> = {}): Partial<AbandonedOutcome> => ({
    damage: 100,
    attackloot: { ...none, r4: ALL },
    defenderDelta: { ...none, r4: -ALL },
    harvesterLoss: { ...FULL },
    ...extra,
  });

  test("the bank is empty: the attacker is paid out of the producers, which are left empty", async () => {
    producers();
    canned = taken();
    const player = await land(ALL);
    expect(player.loot.r4).toBe(ALL);
    expect(player.lootcredited.r4).toBe(ALL);
    expect(userSave.iresources.r4).toBe(ALL);
    expect(inferno.points).toBe(String(ALL));
    expect(held()).toEqual([0, 0, 0, 0]);
    expect(defenderMain.iresources.r4).toBe(0);
    expect(notices[0]!.message).toContain("15,660 Magma");
  });

  test("the bank pays its own part only, never the producers' again", async () => {
    producers({ r4: 9_000 });
    canned = taken({ attackloot: { ...none, r4: ALL + 1_000 }, defenderDelta: { ...none, r4: -(ALL + 1_000) } });
    const player = await land(ALL + 1_000);
    expect(player.lootcredited.r4).toBe(ALL + 1_000);
    expect(defenderMain.iresources.r4).toBe(8_000);
    expect(held()).toEqual([0, 0, 0, 0]);
  });

  test("the attacker's Sulfur is full: only Sulfur is lost, Magma is paid", async () => {
    producers({ r3: 3_000 });
    const cap = infernoStorageCap(inferno as never);
    userSave.iresources.r3 = cap;
    canned = taken({ attackloot: { ...none, r3: 500, r4: ALL }, defenderDelta: { ...none, r3: -500, r4: -ALL } });
    const ctx = finalSave({
      attackloot: JSON.stringify({ r3: 500, r4: ALL }),
      resources: JSON.stringify({ r3: -500, r4: -ALL }),
    });
    expect(await run(ctx)).toBeNull();
    expect(ctx.body.player!.loot).toEqual({ ...none, r3: 500, r4: ALL });
    expect(ctx.body.player!.lootcredited).toEqual({ ...none, r4: ALL });
    expect(defenderMain.iresources.r3).toBe(2_500);
  });

  test("a low-level attacker keeps the bonus on producer loot; the defender pays without it", async () => {
    producers();
    const stored = JSON.parse(store.get(infernoPlayerSessionKey(TARGET_SAVEID))!);
    stored.session = JSON.stringify({ ...JSON.parse(stored.session), attackerlevel: 10 });
    store.set(infernoPlayerSessionKey(TARGET_SAVEID), JSON.stringify(stored));
    canned = taken({ attackloot: { ...none, r4: 20_358 } });
    const player = await land(20_358, ALL);
    expect(player.loot.r4).toBe(ALL);
    expect(player.lootcredited.r4).toBe(20_358); // 15,660 and 30% more
    expect(held()).toEqual([0, 0, 0, 0]);
  });

  test("a battle that ended earlier on the page takes only what the page took", async () => {
    producers();
    canned = taken();
    const player = await land(6_000);
    expect(player.lootcredited.r4).toBe(6_000);
    expect(held()).toEqual([0, 5_340, 2_160, 2_160]);
  });

  test("a producer gives up no more than it holds at the landing", async () => {
    producers();
    canned = taken();
    target.buildingdata["60"].st = 100;
    const player = await land(ALL);
    expect(player.lootcredited.r4).toBe(ALL - 5_570);
    expect(held()).toEqual([0, 0, 0, 0]);
  });

  test("with the defender's main row gone, the producers still pay for what they gave", async () => {
    producers();
    defenderMain = null as never;
    canned = taken();
    expect((await land(ALL)).lootcredited.r4).toBe(ALL);
    expect(held()).toEqual([0, 0, 0, 0]);
  });

  /** For the real battle: ten monsters dropped beside the first Magma producer. */
  const NEAR = { v: 1, seed: 7, events: [{ kind: "fling", t: 40, x: -200, y: 480, r: 100, monsters: { IC1: 10 } }] };

  test("the server's own battle says what each producer gave; a second attack finds it gone", async () => {
    producers();
    const claim = {
      flinglog: JSON.stringify(NEAR),
      attackloot: JSON.stringify({ r4: 99_999 }),
      resources: JSON.stringify({ r4: 0 }),
    };
    const before = held().reduce((sum: number, st: number) => sum + st, 0);
    const first = finalSave(claim);
    expect(await run(first)).toBeNull();
    const paid = first.body.player!.lootcredited.r4;
    expect(paid).toBeGreaterThan(0);
    const left = held().reduce((sum: number, st: number) => sum + st, 0);
    expect(before - left).toBe(paid);

    // Again and again: all of it together is never more than was there.
    let total = paid;
    for (let attack = 0; attack < 3; attack++) {
      inferno.monsters = { housed: { ...ARMY } };
      target.buildinghealthdata = {};
      startSession(none);
      const next = finalSave(claim);
      expect(await run(next)).toBeNull();
      total += next.body.player!.lootcredited.r4;
    }
    expect(total).toBe(before - held().reduce((sum: number, st: number) => sum + st, 0));
    expect(total).toBeLessThanOrEqual(ALL);
  });

  test("an attack left without its final save pays the same way", async () => {
    producers();
    canned = taken();
    await checkpoint(900);
    expect(await closeInfernoPlayerAttack(TARGET_SAVEID, "test")).toBe("landed");
    expect(userSave.iresources.r4).toBe(ALL);
    expect(inferno.points).toBe(String(ALL));
    expect(held()).toEqual([0, 0, 0, 0]);
    // The late save of the same attack lands nothing more.
    expect((await land(ALL)).lootcredited.r4).toBe(ALL);
    expect(userSave.iresources.r4).toBe(ALL);
  });
});

describe("an attack left without its final save (owner, 27 Oct)", () => {
  test("its checkpoints are kept under the Inferno key, never the surface finaliser's", async () => {
    startSession();
    expect((await checkpoint()).stored).toBe(true);
    expect(store.has(infernoPlayerCheckpointKey(TARGET_SAVEID))).toBe(true);
    expect(store.has(attackCheckpointKey(TARGET_SAVEID))).toBe(false);
  });

  test("a refresh closes it: what the checkpoint recorded lands, the flung monsters are spent, the session ends", async () => {
    startSession();
    await checkpoint(900);
    canned = {
      damage: 30,
      flung: { IC1: 6 },
      attackloot: { r1: 1_000, r2: 0, r3: 0, r4: 0 },
      defenderDelta: { r1: -1_000, r2: 0, r3: 0, r4: 0 },
      buildinghealthdata: { "50": 400 },
      bunkerGarrisons: { 50: { IC1: 3 }, 51: { IC1: 3 } },
    };
    // The reloaded page's yard load (`baseLoad.ts`) asks for the attacker's attacks.
    expect(await closeInfernoPlayerAttacksOf(ATTACKER, "build")).toBe(1);

    // To the moment the attacker was last seen, and no further (owner, 28 Dec 2026).
    expect(inputs[0]).toMatchObject({ tick: 900, left: true });
    expect(inputs[0]!.fightOn).toBeUndefined();
    expect(inputs[0]!.left).toBe(true);
    expect(inferno.monsters.housed).toEqual({ IC1: 4 });
    expect(target).toMatchObject({ attackid: 0, damage: 30, buildinghealthdata: { "50": 400 } });
    expect(defenderMain.iresources.r1).toBe(4_000);
    expect(userSave.iresources.r1).toBe(1_000);
    expect(inferno.points).toBe("1000");
    expect(maprooms.get(DEFENDER)!.neighbors.map((one: { attacksfrom: number }) => one.attacksfrom)).toEqual([1]);
    expect(store.has(infernoPlayerSessionKey(TARGET_SAVEID))).toBe(false);
    expect(store.has(infernoPlayerCheckpointKey(TARGET_SAVEID))).toBe(false);
    expect(JSON.parse(store.get(INFERNO_PLAYER_ATTACKS)!)).toEqual([]);
    // The defender gets the usual notice.
    expect(notices.map((one) => [one.targetid, one.subject])).toEqual([[DEFENDER, "raider attacked your Inferno yard"]]);
  });

  test("a closed attack banks no more than the defender's purse gave up since the start", async () => {
    startSession();
    await checkpoint(900);
    defenderMain.iresources.r1 = 300; // spent since the attack began
    canned = { damage: 30, attackloot: { r1: 1_000, r2: 0, r3: 0, r4: 0 }, defenderDelta: { r1: -1_000, r2: 0, r3: 0, r4: 0 } };
    expect(await closeInfernoPlayerAttacksOf(ATTACKER, "build")).toBe(1);
    expect(defenderMain.iresources.r1).toBe(0);
    expect(userSave.iresources.r1).toBe(300);
    // Its points follow what was really taken.
    expect(inferno.points).toBe("300");
  });

  test("the closed attack's late save is told it is saved and lands nothing more; it is never closed twice", async () => {
    startSession();
    await checkpoint();
    canned = { damage: 10 };
    canned = { damage: 10, attackloot: { r1: 400, r2: 0, r3: 0, r4: 0 }, defenderDelta: { r1: -400, r2: 0, r3: 0, r4: 0 } };
    await closeInfernoPlayerAttacksOf(ATTACKER, "build");
    expect(transactions).toBe(1);
    expect(inferno.points).toBe("400");
    // The same attack's final save, sent late, finds no attack to bind to: it
    // is answered with the landing (patch 10.2), and writes nothing.
    target.attackid = ATTACK_ID;
    const late = finalSave();
    expect(await run(late)).toBeNull();
    expect(late.body).toMatchObject({ alreadysaved: 1, player: { damage: 10, lootcredited: { r1: 400 } } });
    expect(await closeInfernoPlayerAttack(TARGET_SAVEID, "again")).toBe("none");
    expect(transactions).toBe(1);
    expect(inferno.points).toBe("400");
  });

  describe("a page gone mid-fight, back after the window (owner, 28 Dec 2026)", () => {
    /** The whole army, flung at once. */
    const ARMY_LOG = { v: 1, seed: 11, events: [{ kind: "fling", t: 40, x: 300, y: 150, r: 100, monsters: { IC1: 10 } }] };
    const ASLEEP_TICK = 100;
    const wokenSave = () =>
      finalSave({
        tick: String(MAX_CHECKPOINT_TICK),
        flinglog: JSON.stringify({
          ...ARMY_LOG,
          events: [...ARMY_LOG.events, { kind: "fling", t: 12_000, x: 300, y: 150, r: 100, monsters: { IC1: 5 } }],
        }),
      });
    const pastWindow = () => setSystemTime(new Date(Date.now() + (attackWindowSeconds() + 1) * 1000));

    test("the sweep lands the battle to its last checkpoint: the defender loses that, once, and the late save is told so", async () => {
      try {
        startSession();
        expect((await checkpoint(ASLEEP_TICK, ARMY_LOG)).stored).toBe(true);
        const before = structuredClone(target.buildinghealthdata ?? {});
        pastWindow();
        expect(await closeExpiredInfernoPlayerAttacks()).toBe(1);

        expect(inputs).toHaveLength(1);
        expect(inputs[0]).toMatchObject({ tick: ASLEEP_TICK, left: true });
        const plain = inputs[0]!;
        const whole = replayAbandonedAttack({ ...plain, tick: MAX_CHECKPOINT_TICK });
        const cut = replayAbandonedAttack({ ...plain, tick: ASLEEP_TICK });
        expect(whole.buildinghealthdata).not.toEqual(before);
        expect(whole.buildinghealthdata).not.toEqual(cut.buildinghealthdata);

        // The defender's side: that battle's damage, loss, report, notice,
        // protection and revenge, each once.
        expect(target).toMatchObject({ attackid: 0, buildinghealthdata: cut.buildinghealthdata });
        // Its report ends where the battle did, not at the countdown's end.
        expect(target.attackreport).toEqual(replayAbandonedAttack(inputs[0]!).attackreport);
        expect(notices).toHaveLength(1);
        expect(maprooms.get(DEFENDER)!.neighbors.map((one: { attacksfrom: number }) => one.attacksfrom)).toEqual([1]);
        const landed = structuredClone({
          attacker: userSave.iresources,
          army: inferno.monsters,
          defender: defenderMain.iresources,
          yard: target.buildinghealthdata,
          protectedUntil: target.protected,
        });

        // The phone wakes and sends its save: told it is saved, nothing more lands.
        const late = wokenSave();
        expect(await run(late)).toBeNull();
        expect(late.body).toMatchObject({ error: 0, alreadysaved: 1, player: { damage: Math.floor(cut.damage) }, landedbattle: { damage: cut.damage, sent: 10 } });
        expect(
          structuredClone({
            attacker: userSave.iresources,
            army: inferno.monsters,
            defender: defenderMain.iresources,
            yard: target.buildinghealthdata,
            protectedUntil: target.protected,
          })
        ).toEqual(landed);
        expect(notices).toHaveLength(1);
        expect(transactions).toBe(1);
        expect(inputs).toHaveLength(1);
      } finally {
        setSystemTime();
      }
    });

    test("a final save whose replay is put off: its own battle lands, not the last checkpoint's (28 Dec 2026)", async () => {
      try {
        startSession();
        await checkpoint(ASLEEP_TICK, ARMY_LOG);
        const finished = () => finalSave({ tick: "24000", flinglog: JSON.stringify(ARMY_LOG) });
        replayTimesOut = true;
        // Ahead of the clock: the checkpoint stays.
        expect((await run(finished()))?.data?.reason).toBe("replayTimeout");
        expect((await readInfernoPlayerCheckpoint(TARGET_SAVEID))?.tick).toBe(ASLEEP_TICK);
        // Naming another attack: refused.
        expect((await afterPlaying(24_000, () => run(finalSave({ attackid: String(ATTACK_ID + 1), tick: "24000" }))))?.data?.reason).toBe("stale-attack");
        expect((await readInfernoPlayerCheckpoint(TARGET_SAVEID))?.tick).toBe(ASLEEP_TICK);

        expect((await afterPlaying(24_000, () => run(finished())))?.data?.reason).toBe("replayTimeout");
        replayTimesOut = false;
        expect(transactions).toBe(0);
        inputs.length = 0;
        pastWindow();
        expect(await closeExpiredInfernoPlayerAttacks()).toBe(1);
        expect(inputs[0]).toMatchObject({ tick: 24_000, left: false });
        const whole = replayAbandonedAttack(inputs[0]!);
        expect(whole.buildinghealthdata).not.toEqual(replayAbandonedAttack({ ...inputs[0]!, tick: ASLEEP_TICK }).buildinghealthdata);
        expect(target).toMatchObject({ attackid: 0, buildinghealthdata: whole.buildinghealthdata });

        const again = finished();
        expect(await run(again)).toBeNull();
        expect(again.body).toMatchObject({ alreadysaved: 1, landedbattle: { damage: whole.damage, saved: 1 } });
        expect(transactions).toBe(1);
      } finally {
        replayTimesOut = false;
        setSystemTime();
      }
    });

    test("a late save that beats the sweep closes the attack itself, then is told so", async () => {
      try {
        startSession();
        await checkpoint(ASLEEP_TICK, ARMY_LOG);
        canned = { damage: 45, attackloot: { r1: 500, r2: 0, r3: 0, r4: 0 }, defenderDelta: { r1: -500, r2: 0, r3: 0, r4: 0 } };
        pastWindow();

        const late = wokenSave();
        expect(await run(late)).toBeNull();
        expect(late.body).toMatchObject({ alreadysaved: 1, player: { damage: 45, lootcredited: { r1: 500 } } });
        expect(inputs).toHaveLength(1);
        expect(inputs[0]).toMatchObject({ tick: ASLEEP_TICK, left: true });
        expect(transactions).toBe(1);
        expect(store.has(infernoPlayerSessionKey(TARGET_SAVEID))).toBe(false);
        expect(await closeExpiredInfernoPlayerAttacks()).toBe(0);
      } finally {
        setSystemTime();
      }
    });

    test("a late save naming another attack, or none, keeps its refusal", async () => {
      startSession();
      await checkpoint(ASLEEP_TICK, ARMY_LOG);
      canned = { damage: 20 };
      expect(await closeInfernoPlayerAttacksOf(ATTACKER, "build")).toBe(1);

      expect((await run(finalSave({ attackid: String(ATTACK_ID + 1) })))?.data?.reason).toBe("no-session");
      expect((await run(finalSave({ attackid: "0" })))?.data?.reason).toBe("no-session");
      expect(transactions).toBe(1);
    });

    test("a final save while the attack is closing elsewhere is asked to send again shortly", async () => {
      startSession();
      store.set(infernoPlayerFinalLockKey(TARGET_SAVEID), "1");
      expect((await run(finalSave()))?.data?.reason).toBe("replayTimeout");
      store.delete(infernoPlayerFinalLockKey(TARGET_SAVEID));
      expect(transactions).toBe(0);
    });
  });

  test("a new attack/start closes it first, and the second attack meets the usual rules: no free retry", async () => {
    startSession();
    await checkpoint();
    canned = { damage: 55, flung: { IC1: 6 } };
    let refusal: unknown = "none";
    try {
      await infernoAttackStart(
        {
          authUser: { userid: ATTACKER, username: "raider", alliance_id: null },
          request: { body: { kind: "player", baseid: TARGET_BASEID, rules: RULES_VERSION } },
        } as never,
        async () => {}
      );
    } catch (err) {
      refusal = (err as { data?: { reason?: string } }).data?.reason ?? String(err);
    }
    // The first attack landed: the army it flung is gone and its damage gave the yard 36 hours.
    expect(inferno.monsters.housed).toEqual({ IC1: 4 });
    expect(target.damage).toBe(55);
    expect(refusal).toBe("protected");
  });

  test("no checkpoint past the 10-second grace: the attack counts, its whole army spent (no free retry)", async () => {
    startSession(undefined, now() - 11);
    expect(await closeInfernoPlayerAttacksOf(ATTACKER, "build")).toBe(1);
    expect(inputs).toHaveLength(0);
    expect(transactions).toBe(1);
    // Every monster committed at the start is spent; nothing was taken or damaged.
    expect(inferno.monsters.housed).toEqual({ IC1: 0 });
    expect(defenderMain.iresources).toMatchObject({ r1: 5_000, r2: 400 });
    expect(userSave.iresources).toMatchObject({ r1: 0, r2: 0 });
    expect(target).toMatchObject({ attackid: 0, damage: 0 });
    // Both revenge lists count it, and the defender is told.
    expect(maprooms.get(DEFENDER)!.neighbors.map((one: { attacksfrom: number }) => one.attacksfrom)).toEqual([1]);
    expect(maprooms.get(ATTACKER)!.neighbors.map((one: { attacksto: number }) => one.attacksto)).toEqual([1]);
    expect(notices.map((one) => [one.targetid, one.subject])).toEqual([[DEFENDER, "raider attacked your Inferno yard"]]);
    expect(store.has(infernoPlayerSessionKey(TARGET_SAVEID))).toBe(false);
  });

  test("a final save with its fling log left out, past the grace, spends the whole army too", async () => {
    startSession(undefined, now() - 30);
    const ctx = finalSave({ flinglog: "" });
    expect(await run(ctx)).toBeNull();
    expect(inputs).toHaveLength(0);
    expect(inferno.monsters.housed).toEqual({ IC1: 0 });
    expect(ctx.body.player).toMatchObject({ damage: 0, loot: { r1: 0, r2: 0, r3: 0, r4: 0 } });
    expect(maprooms.get(DEFENDER)!.neighbors.map((one: { attacksfrom: number }) => one.attacksfrom)).toEqual([1]);
  });

  test("an honest End Attack with nothing flung, past the grace: the army is kept, a 0-damage attack lands", async () => {
    // The client's End Attack with no fling: the log is there, its only event the retreat.
    for (const extra of <Array<Record<string, string>>>[
      { flinglog: JSON.stringify({ v: 1, seed: 7, events: [{ kind: "retreat", t: 40 }] }) },
      { flinglog: JSON.stringify({ v: 1, seed: 7, events: [] }), left: "1" },
    ]) {
      startSession(undefined, now() - 30);
      inferno.monsters.housed = { ...ARMY };
      inputs.length = 0;
      notices.length = 0;
      maprooms = new Map();
      target.protected = 0;
      target.damage = 0;
      const ctx = finalSave(extra);
      expect(await run(ctx)).toBeNull();
      // A real replay ran (not the spend-all path), and nothing it fought was flung.
      expect(inputs).toHaveLength(1);
      expect(inferno.monsters.housed).toEqual(ARMY);
      expect(ctx.body.player).toMatchObject({ damage: 0, loot: { r1: 0, r2: 0, r3: 0, r4: 0 } });
      expect(defenderMain.iresources).toMatchObject({ r1: 5_000, r2: 400 });
      expect(userSave.iresources).toMatchObject({ r1: 0, r2: 0 });
      expect(target).toMatchObject({ attackid: 0, damage: 0 });
      // No protection beyond the damage rule: a first attack with no damage gives none.
      expect(target.protected).toBe(0);
      // It still counts as an attack: both revenge lists, and the defender is told.
      expect(maprooms.get(DEFENDER)!.neighbors.map((one: { attacksfrom: number }) => one.attacksfrom)).toEqual([1]);
      expect(maprooms.get(ATTACKER)!.neighbors.map((one: { attacksto: number }) => one.attacksto)).toEqual([1]);
      expect(notices.map((one) => [one.targetid, one.subject])).toEqual([[DEFENDER, "raider attacked your Inferno yard"]]);
      expect(store.has(infernoPlayerSessionKey(TARGET_SAVEID))).toBe(false);
    }
  });

  test("a final save with no fling log inside the grace keeps the army", async () => {
    startSession();
    expect(await run(finalSave({ flinglog: "" }))).toBeNull();
    expect(inferno.monsters.housed).toEqual(ARMY);
  });

  test("with no checkpoint inside the grace nothing was flung: the mark is cleared and nothing else is written", async () => {
    startSession();
    expect(await closeInfernoPlayerAttacksOf(ATTACKER, "build")).toBe(1);
    expect(transactions).toBe(0);
    expect(nativeUpdates).toEqual([{ where: { basesaveid: TARGET_SAVEID, attackid: ATTACK_ID }, data: { attackid: 0 } }]);
    expect(inferno.monsters.housed).toEqual(ARMY);
    expect(store.has(infernoPlayerSessionKey(TARGET_SAVEID))).toBe(false);
    expect(notices).toEqual([]);
  });

  test("the sweep closes it only once the window (the fight's limit and a margin) has closed", async () => {
    startSession();
    await checkpoint();
    canned = { damage: 10 };
    expect(await closeExpiredInfernoPlayerAttacks()).toBe(0);
    expect(store.has(infernoPlayerSessionKey(TARGET_SAVEID))).toBe(true);

    // The same attack, its window now closed.
    const startedat = now() - attackWindowSeconds() - 1;
    startSession(undefined, startedat);
    store.set(
      infernoPlayerCheckpointKey(TARGET_SAVEID),
      JSON.stringify({
        attackerid: ATTACKER,
        defenderid: DEFENDER,
        attackid: ATTACK_ID,
        startedat,
        at: startedat + 100,
        tick: 600,
        flinglog: SCRATCH,
        sources: [INFERNO_BASEID],
      })
    );
    expect(await closeExpiredInfernoPlayerAttacks()).toBe(1);
    expect(inferno.monsters.housed).toEqual({ IC1: 4 });
    expect(target.attackid).toBe(0);
  });

  test("a load closes the caller's own attacks and their own yard's, never anybody else's", async () => {
    startSession(undefined, now() - attackWindowSeconds() - 1);
    canned = { damage: 10 };
    // A third player's load: neither their attack nor their yard.
    await closeBeforeInfernoLoad(5555);
    expect(store.has(infernoPlayerSessionKey(TARGET_SAVEID))).toBe(true);
    expect(target.attackid).toBe(ATTACK_ID);
    // The defender's own load closes the expired attack on their yard.
    await closeBeforeInfernoLoad(DEFENDER);
    expect(store.has(infernoPlayerSessionKey(TARGET_SAVEID))).toBe(false);
  });

  test("the defender's load leaves an attack on their yard whose window is still open", async () => {
    startSession();
    await closeBeforeInfernoLoad(DEFENDER);
    expect(store.has(infernoPlayerSessionKey(TARGET_SAVEID))).toBe(true);
  });

  test("a close that keeps failing is given up after a few tries, not retried for 7 days", async () => {
    startSession();
    await checkpoint();
    replayFails = true;
    for (let tries = 0; tries < INFERNO_CLOSE_ATTEMPTS; tries++) {
      expect(await closeInfernoPlayerAttacksOf(ATTACKER, "build")).toBe(0);
      expect(store.has(infernoPlayerSessionKey(TARGET_SAVEID))).toBe(true);
    }
    // Given up on the replay, the attack still counts: it lands with no battle, the six its log flung spent.
    expect(await closeInfernoPlayerAttack(TARGET_SAVEID, "build")).toBe("landed");
    expect(inputs).toHaveLength(INFERNO_CLOSE_ATTEMPTS);
    expect(inferno.monsters.housed).toEqual({ IC1: 4 });
    expect(target.attackid).toBe(0);
    expect(store.has(infernoPlayerSessionKey(TARGET_SAVEID))).toBe(false);
    // The count goes with the session.
    expect([...store.keys()].some((key) => key.startsWith("attack-close-failures"))).toBe(false);
  });

  describe("a replay past its deadline (a replay pile-up, 17 Dec 2026)", () => {
    const later = (seconds: number) => setSystemTime(new Date(Date.now() + seconds * 1000));
    const yardLoad = () => closeInfernoPlayerAttacksOf(ATTACKER, "build", false);
    const BATTLE = {
      damage: 30,
      flung: { IC1: 6 },
      attackloot: { r1: 1_000, r2: 0, r3: 0, r4: 0 },
      defenderDelta: { r1: -1_000, r2: 0, r3: 0, r4: 0 },
    };

    test("is not a failed close: loads and the sweep wait two minutes, then it lands with its battle", async () => {
      startSession();
      await checkpoint(900);
      replayTimesOut = true;
      try {
        expect(await yardLoad()).toBe(0);
        expect(inputs).toHaveLength(1);
        expect(await readInfernoPlayerCloseFailures(TARGET_SAVEID)).toBe(0);
        const mark = await readReplayTimeoutMark(infernoPlayerRetryKey(TARGET_SAVEID));
        expect(mark).toMatchObject({ attackid: ATTACK_ID, timeouts: 1 });
        // Inside the wait a yard load leaves it alone.
        later(landingRetryDelaySeconds(1) - 1);
        expect(await yardLoad()).toBe(0);
        expect(inputs).toHaveLength(1);
        replayTimesOut = false;
        canned = BATTLE;
        later(1);
        expect(await yardLoad()).toBe(1);
      } finally {
        setSystemTime();
      }
      expect(inferno.monsters.housed).toEqual({ IC1: 4 });
      expect(target).toMatchObject({ attackid: 0, damage: 30 });
      expect(store.has(infernoPlayerSessionKey(TARGET_SAVEID))).toBe(false);
      expect(store.has(infernoPlayerRetryKey(TARGET_SAVEID))).toBe(false);
    });

    test("an attack start and a late save try it at once, wait or no wait", async () => {
      startSession();
      await checkpoint(900);
      replayTimesOut = true;
      expect(await yardLoad()).toBe(0);
      expect(await closeInfernoPlayerAttacksOf(ATTACKER, "attack-start:tribe")).toBe(0);
      await expect(closeInfernoPlayerAttack(TARGET_SAVEID, "late-save")).rejects.toThrow();
      expect(inputs).toHaveLength(3);
      expect(await readInfernoPlayerCloseFailures(TARGET_SAVEID)).toBe(0);
      replayTimesOut = false;
      canned = BATTLE;
      expect(await yardLoad()).toBe(0);
      expect(inputs).toHaveLength(3);
      expect(await closeInfernoPlayerAttacksOf(ATTACKER, "attack-start:tribe")).toBe(1);
      expect(target).toMatchObject({ attackid: 0, damage: 30 });
    });

    test("never past two minutes after the window (owner, 28 Dec 2026): the defender loses nothing, what was flung is spent", async () => {
      startSession();
      await checkpoint(900);
      replayTimesOut = true;
      const before = structuredClone({ bank: defenderMain.iresources, yard: target.buildinghealthdata });
      try {
        later(attackWindowSeconds() + LANDING_HOLD_SECONDS - 1);
        expect(await closeExpiredInfernoPlayerAttacks()).toBe(0);
        expect(target.attackid).toBe(ATTACK_ID);
        later(1);
        // The defender's own load is enough.
        await closeBeforeInfernoLoad(DEFENDER);
      } finally {
        setSystemTime();
      }
      expect(target).toMatchObject({ attackid: 0, damage: 0 });
      expect({ bank: defenderMain.iresources, yard: target.buildinghealthdata }).toEqual(before);
      const sent = SCRATCH.events.reduce((sum, event) => sum + (event.monsters.IC1 ?? 0), 0);
      expect(inferno.monsters.housed).toEqual({ IC1: ARMY.IC1 - sent });
      expect(store.has(infernoPlayerSessionKey(TARGET_SAVEID))).toBe(false);
    });
  });

  test("an attack that cannot land even with no battle is released after as many more tries", async () => {
    const { infernoPlayerCloseFailuresKey } = await import("./infernoPlayerSession.js");
    startSession();
    await checkpoint();
    store.set(infernoPlayerCloseFailuresKey(TARGET_SAVEID), String(2 * INFERNO_CLOSE_ATTEMPTS));
    expect(await closeInfernoPlayerAttack(TARGET_SAVEID, "build")).toBe("released");
    expect(transactions).toBe(0);
    expect(nativeUpdates).toEqual([{ where: { basesaveid: TARGET_SAVEID, attackid: ATTACK_ID }, data: { attackid: 0 } }]);
    expect(store.has(infernoPlayerSessionKey(TARGET_SAVEID))).toBe(false);
  });

  test("a yard another attack has since taken over is not written to", async () => {
    startSession();
    await checkpoint();
    target.attackid = 999;
    expect(await closeInfernoPlayerAttack(TARGET_SAVEID, "test")).toBe("stale");
    expect(transactions).toBe(0);
    expect(target.attackid).toBe(999);
  });
});

describe("the weekly quest \"Win N fights\" (owner, 31 Dec 2026)", () => {
  /** The attacker's main save with that quest, nothing done yet. */
  const withWeeklyFights = async () => {
    const { emptyQuests, questsJson } = await import("../quests/state.js");
    const { utcDay, utcWeek } = await import("../quests/period.js");
    const quest = { slot: 0, kind: "weeklyFights", need: 5, have: 0, claimed: false, rewards: [] };
    userSave.type = BaseType.MAIN;
    userSave.dailyquests = questsJson({
      ...emptyQuests(),
      daily: { period: utcDay(now()), quests: [], bonus: false, swaps: 0 },
      weekly: { period: utcWeek(now()), quests: [quest], bonus: false, swaps: 0 },
    } as never);
  };
  const fightsWon = async () => {
    const { readQuests } = await import("../quests/state.js");
    return readQuests(userSave.dailyquests as never).weekly?.quests[0]?.have;
  };

  test("a win on a player's Inferno yard counts once", async () => {
    await withWeeklyFights();
    startSession();
    canned = { damage: 50 };
    expect(await run(finalSave())).toBeNull();
    expect(await fightsWon()).toBe(1);
    // The same save again lands nothing more.
    await run(finalSave());
    expect(await fightsWon()).toBe(1);
  });

  test("so does one the attacker left, landed from its checkpoint", async () => {
    await withWeeklyFights();
    startSession();
    await checkpoint(900);
    canned = { damage: 80 };
    await closeInfernoPlayerAttack(TARGET_SAVEID, "test");
    expect(await fightsWon()).toBe(1);
  });

  test("under 50% damage, or no more than the yard already had, is no win", async () => {
    await withWeeklyFights();
    startSession();
    canned = { damage: 49 };
    expect(await run(finalSave())).toBeNull();
    expect(await fightsWon()).toBe(0);
    target.damage = 60;
    startSession();
    canned = { damage: 60 };
    expect(await run(finalSave())).toBeNull();
    expect(await fightsWon()).toBe(0);
  });
});

describe("the dashboard's monster counts (owner, 23 Nov 2026)", () => {
  test("the final save counts the server's battle, on a player", async () => {
    startSession();
    canned = { damage: 30, flung: { IC1: 6 }, buildinghealthdata: { "50": 400 }, bunkerGarrisons: { 50: { IC1: 3 }, 51: { IC1: 3 } } };
    expect(await run(finalSave())).toBeNull();
    await settle();

    expect(usage).toHaveLength(1);
    expect(usage[0]).toMatchObject({
      attackerUserid: ATTACKER,
      attackId: ATTACK_ID,
      mode: "player",
      arena: "inferno",
      defenderUserid: DEFENDER,
      monsters: { IC1: { f: 6 } },
      damageAfter: 30,
      replayed: true,
      assumed: false,
    });
  });

  test("a refresh that closes it from its checkpoint counts it once", async () => {
    startSession();
    await checkpoint(900);
    canned = { damage: 30, flung: { IC1: 6 }, bunkerGarrisons: { 50: { IC1: 3 }, 51: { IC1: 3 } } };
    expect(await closeInfernoPlayerAttacksOf(ATTACKER, "build")).toBe(1);
    expect(await closeInfernoPlayerAttacksOf(ATTACKER, "build")).toBe(0);
    await settle();

    expect(usage).toHaveLength(1);
    expect(usage[0]).toMatchObject({ replayed: true, assumed: false });
  });

  test("with no battle past the grace, the whole army is stored as assumed", async () => {
    startSession(undefined, now() - 11);
    expect(await closeInfernoPlayerAttacksOf(ATTACKER, "build")).toBe(1);
    await settle();

    expect(usage).toHaveLength(1);
    expect(usage[0]).toMatchObject({ assumed: true, replayed: false, monsters: { IC1: { f: 10 } } });
  });

  test("an attack left inside the grace with nothing flung is not counted", async () => {
    startSession();
    expect(await closeInfernoPlayerAttacksOf(ATTACKER, "build")).toBe(1);
    await settle();
    expect(usage).toHaveLength(0);
  });

  test("nor is a final save inside the grace with no fling log, which spends nothing", async () => {
    startSession();
    expect(await run(finalSave({ flinglog: "" }))).toBeNull();
    await settle();
    expect(usage).toHaveLength(0);
  });
});
