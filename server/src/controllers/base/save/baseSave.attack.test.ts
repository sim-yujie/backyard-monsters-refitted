import { afterEach, beforeEach, describe, expect, mock, setSystemTime, test } from "bun:test";
import type { Context } from "koa";
import { RULES_VERSION } from "../../../services/defences/rulesVersion.js";
import { ATTACK_STATS_VERSION } from "../../../game-data/stats/attackStatsVersion.js";
import { gzipSync } from "node:zlib";
import type { BrainWeights, FrozenHabits } from "../../../game-rules/combat/index.js";

/**
 * Attack saves through `/base/save`. Loot (issue #163): only the save that
 * ends the attack credits anything, and it credits no more than the server's
 * replay of the battle gives. The army (issue #164): nothing the client sends
 * is written over it. The defender is a small wild monster camp so the replay
 * is quick; the rows are plain objects behind a stand-in ORM.
 */

const DEFENDER_OWNER = 1;
const ATTACKER = 2505;
const ATTACK_ID = 4242;
const HOME = "2000241207";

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

let defender: Record<string, any>;
/** Messages the save leaves in a mailbox. */
const notices: Record<string, unknown>[] = [];
let attackerSave: Record<string, any>;
const store = new Map<string, string>();
/** Plans written (issue #221). */
const upsert = mock(async (_entity: unknown, _row: Record<string, any>) => {});
/** Defence replays written (issue #359). */
const replays: Record<string, any>[] = [];
/** The landing's open transaction, and its commit (audit P1, P2). */
let transaction: object | undefined;
const commit = mock(async () => {
  transaction = undefined;
});
/** The event counter writes (`services/events/progressStore.ts`), as `[event, amount]`. */
const counted: [string, number][] = [];

mock.module("../../../server.js", () => ({
  postgres: {
    em: {
      populate: async (user: Record<string, unknown>) => {
        user.save = attackerSave;
      },
      // `isBot` asks the request's context (bot neighbours, #241); nobody here is one.
      global: false,
      getContext() {
        return this;
      },
      findOne: async (entity: { name?: string }) => (entity?.name === "Bot" ? null : defender),
      find: async () => [],
      // The outpost owner's academy and buffs are read in a fork (issue #160).
      fork() {
        return this;
      },
      // The outpost owner's mail (outposts WP8, #187; issue #160).
      create: (_entity: unknown, data: Record<string, unknown>) => {
        notices.push(data);
        return data;
      },
      count: async () => 0,
      nativeUpdate: async () => 0,
      upsert,
      persist: () => {},
      flush: async () => {},
      // The transaction the save that ends an attack lands in (audit P1, P2): the
      // stand-in rows change in place, so only whether one is open is kept.
      begin: async () => {
        transaction = {};
      },
      commit,
      rollback: async () => {
        transaction = undefined;
      },
      getTransactionContext: () => transaction,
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
      // The attacker's main row, locked for an achievement event (#204).
      transactional: async (cb: (tx: unknown) => Promise<unknown>) =>
        cb({
          findOne: async (_entity: unknown, where: Record<string, unknown>) =>
            where.basesaveid === attackerSave.basesaveid ? attackerSave : null,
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
    del: async (key: string) => (store.delete(key) ? 1 : 0),
    // The takeover price's script (`takeoverGrantStore.ts`): no lower price was shown before.
    send: async () => null,
    srem: async () => 0,
    sadd: async () => 1,
  },
}));

const loggedInfo = mock((..._args: unknown[]) => {});
mock.module("../../../utils/logger.js", () => ({
  logger: { warn: mock(() => {}), error: mock(() => {}), info: loggedInfo, debug: mock(() => {}) },
}));

// The audit trail (issue #23, C7), kept here rather than on the stand-in rows.
const reports: string[] = [];
mock.module("../../../services/base/reportManager.js", () => ({
  logReport: async (_user: unknown, message: string) => {
    reports.push(message);
  },
  logAttackViolation: async () => {},
  logBanReport: async () => {},
}));

/** The private anticheat's save check, counted (beta 10: an old page's attack save skips it). */
const anticheatChecked = mock(async () => {});
mock.module("../../../scripts/anticheat/anticheat.js", () => ({
  initAnticheat: async () => {},
  validateSave: anticheatChecked,
}));

/** The defence the attack load served, when a test gives the session one (issue #195). */
let sessionForces: unknown;
/** The session's rules when a test changes them; null for a session minted before it had any. */
let sessionRules: string | null | undefined;
/** The session's attack-stats version when a test changes it; null for a session minted before beta 10. */
let sessionStats: string | null | undefined;
/** The champions' brains the attack froze at launch, when a test gives the session some (issue #219). */
let sessionBrains: Record<string, BrainWeights | FrozenHabits> | undefined;
/** The champions' health the attack froze at launch, when a test gives the session some. */
let sessionHealth: Record<string, number> | undefined;
/** What the attacker housed at entry, when a test changes it from {@link ENTRY}; null for none (Map Room 3). */
let sessionEntry: Record<string, Record<string, number>> | null | undefined;

mock.module("../../../services/base/attackSessionStore.js", () => ({
  startAttackSession: async () => {},
  readAttackSession: async () => ({
    attackerid: ATTACKER,
    attackid: ATTACK_ID,
    startedat: Math.floor(Date.now() / 1000),
    // Started on a page with this server's battle rules (`rulesStamp.ts`),
    // unless a test plays an attack started before sessions carried them.
    ...(sessionRules !== null && { rules: sessionRules ?? RULES_VERSION }),
    ...(sessionStats !== null && { stats: sessionStats ?? ATTACK_STATS_VERSION }),
    ...(sessionEntry !== null && { entryHoused: sessionEntry ?? ENTRY }),
    defenderResources: { r1: 5000, r2: 0, r3: 0, r4: 0 },
    ...(sessionForces ? { defenderForces: sessionForces } : {}),
    ...(sessionBrains ? { championBrains: sessionBrains } : {}),
    ...(sessionHealth ? { championHealth: sessionHealth } : {}),
  }),
  endAttackSession: async () => {},
}));

// The real replay runner, unless a test asks for a replay that times out
// (issue #23, C5). The query makes the real module one no mock replaces.
const REAL_RUNNER = "../../../services/base/combat/replayRunner.ts?real";
const realRunner = (await import(REAL_RUNNER)) as typeof import("../../../services/base/combat/replayRunner.js");
let replayTimesOut = false;
mock.module("../../../services/base/combat/replayRunner.js", () => ({
  ...realRunner,
  replayAbandonedInWorker: async (...args: Parameters<typeof realRunner.replayAbandonedInWorker>) => {
    if (replayTimesOut) throw new realRunner.ReplayTimeoutError(5_000);
    return realRunner.replayAbandonedInWorker(...args);
  },
}));

/** The dashboard's monster count rows written (`monsterUsage.ts`). */
const usage: Record<string, any>[] = [];
let usageFails = false;
mock.module("../../../services/stats/monsterUsageStore.js", () => ({
  insertUsageRow: async (row: Record<string, any>) => {
    if (usageFails) throw new Error("monster_usage is gone");
    usage.push(row);
  },
}));
/** Lets the landing's write, which it does not wait on, run. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

const { baseSave } = await import("./baseSave.js");
const { watchedHour } = await import("../../../testing/clockWatching.js");
const { withClock } = await import("../../../testing/clockSwitches.js");
const { combatConfig, dropCheckConfig } = await import("../../../config/CombatConfig.js");
/** The mode the suite runs in, put back after a test changes it (C7). */
const MODE = combatConfig.mode;
const setMode = (mode: typeof MODE) => {
  (combatConfig as { mode: typeof MODE }).mode = mode;
};
const { attackLootOf } = await import("../../../services/base/combat/attackLoot.js");
const { lootPoints } = await import("../../../services/base/combat/lootPoints.js");
const { withTribeGooBonus } = await import("../../../services/base/tribeGooBonus.js");
const { replayAbandonedAttack } = await import("../../../services/base/combat/abandonedAttack.js");
const { battleReplayInput, battleTick, foughtLoot } = await import("../../../services/base/combat/battle.js");
const { decodeReplay } = await import("../../../services/defences/defenceReplayStore.js");
const { defenceReplayInput } = await import("../../../services/defences/recordDefenceReplay.js");
const { championStatWithFood } = await import("../../../game-rules/combat/stats.js");

const ctxFor = (body: Record<string, string>) =>
  ({
    authUser: { userid: ATTACKER, username: "attacker" },
    request: { body: { baseid: "1234", basesaveid: "9", attackid: String(ATTACK_ID), ...body } },
    ip: "127.0.0.1",
    path: "/base/save",
  }) as unknown as Context;

const CLAIM = { r1: 1e9, r2: 1e9, r3: 1e9, r4: 1e9 };

/**
 * The loot rule over the server's own battle, worked out as the save that ends
 * the attack does: a save with no tick is replayed to the longest end.
 */
const serverLoot = (flinglog: unknown, buildingdata: unknown) => {
  const args = {
    sent: CLAIM,
    reported: undefined,
    flinglog,
    session: { attackerid: ATTACKER, attackid: ATTACK_ID, startedat: 0, entryHoused: ENTRY },
    defender: { type: "tribe", buildingdata: buildingdata as never, buildinghealthdata: {}, resources: defender.resources },
    attacker: attackerSave,
    mapRoom3: false,
  };
  const input = battleReplayInput({ ...args, tick: battleTick(undefined) });
  return attackLootOf({ ...args, fought: input && foughtLoot(replayAbandonedAttack(input)) });
};

/** What the server's replay allows this attack, worked out the same way. */
const replayCap = (flinglog: unknown = LOG) => serverLoot(flinglog, YARD).cap;

// The mock outlives this file (bun keeps module mocks across files), so it is
// left delegating to the real runner.
afterEach(() => {
  replayTimesOut = false;
  setMode(MODE);
});

beforeEach(() => {
  usage.length = 0;
  usageFails = false;
  replayTimesOut = false;
  sessionForces = undefined;
  sessionBrains = undefined;
  sessionHealth = undefined;
  sessionEntry = undefined;
  sessionRules = undefined;
  sessionStats = undefined;
  anticheatChecked.mockClear();
  loggedInfo.mockClear();
  setMode("log");
  reports.length = 0;
  replays.length = 0;
  transaction = undefined;
  notices.length = 0;
  counted.length = 0;
  store.clear();
  defender = {
    basesaveid: 9,
    baseid: "1234",
    saveuserid: DEFENDER_OWNER,
    userid: DEFENDER_OWNER,
    type: "tribe",
    attackid: ATTACK_ID,
    savetime: 0,
    damage: 0,
    buildingdata: structuredClone(YARD),
    buildinghealthdata: {},
    resources: { r1: 5000, r2: 0, r3: 0, r4: 0 },
  };
  attackerSave = {
    basesaveid: 5,
    baseid: HOME,
    saveuserid: ATTACKER,
    userid: ATTACKER,
    type: "main",
    academy: {},
    champion: [],
    buildingdata: {},
    resources: { r1: 100, r2: 100, r3: 100, r4: 100 },
  };
});

describe("the private anticheat and an old page's attack (beta 10)", () => {
  test("checks the save of an attack started under this server's rules and stats", async () => {
    await baseSave(ctxFor({ over: "1", tick: "3200", flinglog: JSON.stringify(LOG) }), async () => {});
    expect(anticheatChecked).toHaveBeenCalledTimes(1);
  });

  for (const [when, stats] of [
    ["under other monster numbers", "6164e7d8578cac11"],
    ["before sessions carried them (a server from before beta 10)", null],
  ] as const) {
    test(`skips the save of an attack started ${when}`, async () => {
      sessionStats = stats;
      await baseSave(ctxFor({ over: "1", tick: "3200", flinglog: JSON.stringify(LOG) }), async () => {});
      expect(anticheatChecked).not.toHaveBeenCalled();
      expect(loggedInfo.mock.calls.some((call) => (call[1] as { event?: string })?.event === "save-old-page")).toBe(true);
    });
  }

  test("skips the save of an attack started under other battle rules", async () => {
    sessionRules = "0ba3fde8701104af";
    await baseSave(ctxFor({ over: "1", tick: "3200", flinglog: JSON.stringify(LOG) }), async () => {});
    expect(anticheatChecked).not.toHaveBeenCalled();
  });
});

describe("the plan a hand-played camp attack leaves (issue #221)", () => {
  test("the save that ends a Map Room 2 camp attack keeps the log the server fought, to its tick", async () => {
    upsert.mockClear();
    Object.assign(defender, { wmid: 11, level: 35 });
    attackerSave.mapversion = 2;

    await baseSave(ctxFor({ over: "1", tick: "3200", flinglog: JSON.stringify(LOG) }), async () => {});

    expect(upsert).toHaveBeenCalledTimes(1);
    expect(upsert.mock.calls[0]![1]).toMatchObject({
      userid: ATTACKER,
      wmid: 11,
      level: 35,
      slot: "last",
      baseid: "1234",
      plan: { v: 1, tick: 3200, events: LOG.events },
    });
  });

  test("an untouched camp's plan is kept, and the answer says nothing about it (patch 8.2)", async () => {
    upsert.mockClear();
    Object.assign(defender, { wmid: 11, level: 35 });
    attackerSave.mapversion = 2;
    const ctx = ctxFor({ over: "1", tick: "3200", flinglog: JSON.stringify(LOG) });

    await baseSave(ctx, async () => {});

    expect(upsert).toHaveBeenCalledTimes(1);
    expect((ctx.body as { repeatplan?: unknown }).repeatplan).toBeUndefined();
  });

  test("a camp already damaged before the attack keeps the old plan, and the answer says why (patch 8.2)", async () => {
    upsert.mockClear();
    // One building below full health before the attack began.
    Object.assign(defender, { wmid: 11, level: 35, buildinghealthdata: { "1": 1 } });
    attackerSave.mapversion = 2;
    const ctx = ctxFor({ over: "1", tick: "3200", flinglog: JSON.stringify(LOG) });

    await baseSave(ctx, async () => {});

    expect(upsert).not.toHaveBeenCalled();
    expect((ctx.body as { repeatplan?: unknown }).repeatplan).toBe("camp-damaged");
  });

  test("a save that does not end it, or one off Map Room 2, keeps none", async () => {
    upsert.mockClear();
    Object.assign(defender, { wmid: 11, level: 35 });
    attackerSave.mapversion = 2;
    await baseSave(ctxFor({ flinglog: JSON.stringify(LOG) }), async () => {});
    attackerSave.mapversion = 1;
    await baseSave(ctxFor({ over: "1", flinglog: JSON.stringify(LOG) }), async () => {});
    expect(upsert).not.toHaveBeenCalled();
  });
});

describe("the Kozu Town Hall a save brings down (issue #204)", () => {
  const kozuCrusher = () => attackerSave.achievements?.c?.["10"];

  test("the save that ends a Kozu camp attack with its Town Hall down counts towards Kozu Crusher", async () => {
    Object.assign(defender, { wmid: 11, level: 35 });
    attackerSave.mapversion = 2;
    attackerSave.achievements = { v: 1, s: {}, c: {}, backfilledAt: 1 };

    await baseSave(ctxFor({ over: "1", tick: "20000", flinglog: JSON.stringify(LOG) }), async () => {});

    expect(defender.buildinghealthdata["0"]).toBe(0);
    expect(kozuCrusher()).toMatchObject({ shiny: 10 });
  });

  test("a save that does not end it, or another tribe's camp, counts nothing", async () => {
    Object.assign(defender, { wmid: 11, level: 35 });
    attackerSave.mapversion = 2;
    attackerSave.achievements = { v: 1, s: {}, c: {}, backfilledAt: 1 };
    await baseSave(ctxFor({ tick: "20000", flinglog: JSON.stringify(LOG) }), async () => {});
    expect(kozuCrusher()).toBeUndefined();

    defender.wmid = 1;
    defender.attackid = ATTACK_ID;
    await baseSave(ctxFor({ over: "1", tick: "20000", flinglog: JSON.stringify(LOG) }), async () => {});
    expect(defender.buildinghealthdata["0"]).toBe(0);
    expect(kozuCrusher()).toBeUndefined();
  });
});

describe("the champion's habits through the save (champion modes round 2)", () => {
  const HABITS = { tower: 60, loot: -40 };
  const FORGED = { tower: -150, loot: 150, hall: 150 };
  const GORGO_LOG = {
    v: 1,
    seed: 5,
    events: [
      {
        kind: "fling",
        t: 80,
        x: 400,
        y: 400,
        r: 200,
        monsters: { C4: 12 },
        champion: { t: 1, l: 4, hv: 1, h: FORGED, b: { tower: 200, loot: 0, finish: 0, focus: 0, threat: 0 } },
      },
    ],
  };
  const STATS = { n: 7, hyb: { n: 2, u: { main: 0, wild: 0, tribe: 0 } } };

  test("the save that ends the attack teaches the champion's Mode from the server's battle, once", async () => {
    const { learnHabits } = await import("../../../game-rules/combat/index.js");
    sessionBrains = { "1": { v: 1, hyb: HABITS } };
    attackerSave.champion = [{ t: 1, l: 4, hp: 100_000, status: 0, h: { hyb: HABITS }, hs: STATS }];
    // The battle the server fights: the frozen habits, never the log's forged ones nor its brain.
    const input = battleReplayInput({
      flinglog: GORGO_LOG,
      session: { attackerid: ATTACKER, attackid: ATTACK_ID, startedat: 0, entryHoused: ENTRY, championBrains: sessionBrains },
      defender: { type: "tribe", buildingdata: YARD as never, buildinghealthdata: {}, resources: defender.resources },
      attacker: structuredClone(attackerSave),
      tick: battleTick("3200"),
    })!;
    expect(input.log.events[0]).toMatchObject({ champion: { hv: 1, h: HABITS } });
    expect((input.log.events[0] as { champion: { b?: unknown } }).champion.b).toBeUndefined();
    const lesson = replayAbandonedAttack(input).lessons!.find((one) => one.t === 1)!;
    const learned = learnHabits({ hyb: HABITS }, STATS, lesson, "hybrid");

    // A save that does not end it teaches nothing.
    await baseSave(ctxFor({ tick: "3200", flinglog: JSON.stringify(GORGO_LOG) }), async () => {});
    expect(attackerSave.champion[0].hs).toEqual(STATS);

    await baseSave(
      ctxFor({
        over: "1",
        tick: "3200",
        flinglog: JSON.stringify(GORGO_LOG),
        // Forged habits on the reported champion are dropped like any other key.
        attackerchampion: JSON.stringify([{ t: 1, l: 4, hp: 1, status: 0, h: { hyb: FORGED }, hs: { n: 999 } }]),
      }),
      async () => {}
    );
    expect(attackerSave.champion[0]).toMatchObject({ h: learned.book, hs: learned.stats });
    expect(attackerSave.champion[0].hs.n).toBe(8);
    expect(attackerSave.champion[0].hs.hyb.n).toBe(3);

    // The attack is over: a copy of the save is refused and teaches nothing more.
    const after = structuredClone(attackerSave.champion);
    await baseSave(ctxFor({ over: "1", tick: "3200", flinglog: JSON.stringify(GORGO_LOG) }), async () => {}).catch(
      () => {}
    );
    expect(attackerSave.champion).toEqual(after);
  });
});

describe("the Krallen Hunt's loot through the save", () => {
  const FORCED = process.env.EVENTS_FORCE_ON;
  beforeEach(() => {
    // A day no hunt runs on its own; the forced one starts that midnight.
    setSystemTime(new Date("2026-10-20T12:00:00Z"));
    process.env.EVENTS_FORCE_ON = "krallen-2026-11";
    attackerSave.buildingdata = { "0": { id: 0, t: 14, l: 6, X: 0, Y: 0 } };
  });
  afterEach(() => {
    setSystemTime();
    if (FORCED === undefined) delete process.env.EVENTS_FORCE_ON;
    else process.env.EVENTS_FORCE_ON = FORCED;
  });

  const sum = (amounts: Record<string, number>) => amounts.r1! + amounts.r2! + amounts.r3! + amounts.r4!;

  test("the save that ends the attack counts the replay's credit once, loot that did not fit included", async () => {
    const cap = replayCap();
    expect(sum(cap)).toBeGreaterThan(0);
    // Storage far over any cap: nothing lands, all of it counts.
    attackerSave.resources = { r1: 1e9, r2: 1e9, r3: 1e9, r4: 1e9 };
    await baseSave(ctxFor({ over: "1", attackloot: JSON.stringify(CLAIM), flinglog: JSON.stringify(LOG) }), async () => {});

    expect(attackerSave.resources).toEqual({ r1: 1e9, r2: 1e9, r3: 1e9, r4: 1e9 });
    // What the server's battle took, not the 4 billion the save claimed.
    expect(counted).toEqual([["krallen-2026-11", sum(cap)]]);
  });

  test("a save that does not end the attack counts nothing", async () => {
    await baseSave(ctxFor({ attackloot: JSON.stringify(CLAIM), flinglog: JSON.stringify(LOG) }), async () => {});
    expect(counted).toEqual([]);
  });

  test("below Town Hall 6, or outside the event, nothing counts", async () => {
    attackerSave.buildingdata = { "0": { id: 0, t: 14, l: 5, X: 0, Y: 0 } };
    await baseSave(ctxFor({ over: "1", flinglog: JSON.stringify(LOG) }), async () => {});
    attackerSave.buildingdata = { "0": { id: 0, t: 14, l: 6, X: 0, Y: 0 } };
    delete process.env.EVENTS_FORCE_ON;
    defender.attackid = ATTACK_ID;
    await baseSave(ctxFor({ over: "1", flinglog: JSON.stringify(LOG) }), async () => {});
    expect(counted).toEqual([]);
  });

  test("an attack save cannot hand the attacker a Krallen", async () => {
    attackerSave.champion = [];
    await baseSave(
      ctxFor({
        over: "1",
        flinglog: JSON.stringify(LOG),
        attackerchampion: JSON.stringify([{ t: 5, hp: 62_000, l: 5, ft: 0, fd: 0, fb: 0, pl: 2, status: 0 }]),
      }),
      async () => {}
    );
    expect(attackerSave.champion).toEqual([]);
  });
});

describe("the shop boosts through the save (beta.4)", () => {
  // Two Pokeys at the Cannon Tower: it kills them before they finish it, so
  // how hard they hit and how much they take shows in the tower's health.
  const FEW = {
    v: 1,
    seed: 5,
    events: [{ kind: "fling", t: 80, x: 220, y: 220, r: 30, monsters: { C1: 2 } }],
  };
  const ALL = { monsterDamage: true, monsterArmour: true, monsterSpeed: true };
  const forces = (buffs?: unknown) => ({
    bunkers: {},
    defenderLevels: {},
    defenderChampions: [],
    ...(buffs ? { buffs } : {}),
  });

  /** The tower's health after the server's own battle against `defence`. */
  const serverHealth = (defence: unknown) => {
    const session = { attackerid: ATTACKER, attackid: ATTACK_ID, startedat: 0, entryHoused: ENTRY, defenderForces: defence };
    const input = battleReplayInput({
      flinglog: FEW,
      session: session as never,
      defender: { type: "tribe", buildingdata: YARD as never, buildinghealthdata: {}, resources: defender.resources },
      attacker: attackerSave,
      tick: battleTick(undefined),
    });
    return replayAbandonedAttack(input!).buildinghealthdata["1"];
  };

  const save = (body: Record<string, string> = {}) =>
    baseSave(
      ctxFor({ over: "1", flinglog: JSON.stringify(FEW), buildinghealthdata: JSON.stringify({}), ...body }),
      async () => {}
    );

  test("the attacker's boosts change the server's battle", () => {
    const plain = serverHealth(forces());
    expect(plain).toBeGreaterThan(0);
    expect(serverHealth(forces({ attacker: ALL }))).toBeLessThan(plain);
    // The same boosts, the same battle.
    expect(serverHealth(forces({ attacker: ALL }))).toBe(serverHealth(forces({ attacker: ALL })));
    // The defender's Tower Overdrive kills them sooner.
    expect(serverHealth(forces({ defender: { towerDamage: true } }))).toBeGreaterThan(plain);
  });

  test("the save is fought with the boosts the attack load froze", async () => {
    sessionForces = forces({ attacker: ALL });
    await save();
    expect(defender.buildinghealthdata["1"]).toBe(serverHealth(forces({ attacker: ALL })));
  });

  test("a client cannot claim a boost: the save's own say and the attacker's store are ignored", async () => {
    sessionForces = forces();
    // A boost bought after the load, and a save that claims every boost.
    attackerSave.storedata = { MOD: { q: 1, e: 4e9 }, MDOD: { q: 1, e: 4e9 }, MSOD: { q: 1, e: 4e9 } };
    await save({
      defenderforces: JSON.stringify(forces({ attacker: ALL })),
      buffs: JSON.stringify({ attacker: ALL }),
      attpowerups: JSON.stringify({ MOD: 1, MDOD: 1, MSOD: 1 }),
    });
    expect(defender.buildinghealthdata["1"]).toBe(serverHealth(forces()));
  });
});

describe("attack loot through the save", () => {
  test("a save that does not end the attack credits nothing, whatever it claims", async () => {
    await baseSave(
      ctxFor({ attackloot: JSON.stringify(CLAIM), resources: JSON.stringify({ r1: -5000 }), flinglog: JSON.stringify(LOG) }),
      async () => {}
    );

    expect(attackerSave.resources).toEqual({ r1: 100, r2: 100, r3: 100, r4: 100 });
    expect(defender.resources.r1).toBe(5000);
  });

  test("the save that ends it credits no more than the replay, and nothing else it sends", async () => {
    const cap = replayCap();
    expect(cap.r1).toBeGreaterThan(0);

    await baseSave(
      ctxFor({
        over: "1",
        attackloot: JSON.stringify({ ...CLAIM, r1max: 1e12, bogus: 5 }),
        flinglog: JSON.stringify(LOG),
      }),
      async () => {}
    );

    expect(attackerSave.resources).toEqual({
      r1: 100 + cap.r1,
      r2: 100 + cap.r2,
      r3: 100 + cap.r3,
      r4: 100 + cap.r4,
    });
    // The defender lost at least what the attacker banked.
    expect(defender.resources.r1).toBeLessThanOrEqual(5000 - cap.r1);
  });

  test("the attacker keeps only what fits in their storage; the defender still loses it (#166)", async () => {
    const cap = replayCap();
    // No silos: a cap of 10,000. r1 has 200 of room, r2 none, r3 is over.
    attackerSave.resources = { r1: 9_800, r2: 10_000, r3: 12_000, r4: 100 };
    const ctx = ctxFor({
      over: "1",
      attackloot: JSON.stringify(cap),
      resources: JSON.stringify({ r1: -cap.r1 }),
      flinglog: JSON.stringify(LOG),
    });

    await baseSave(ctx, async () => {});

    const kept = { r1: Math.min(200, cap.r1), r2: 0, r3: 0, r4: Math.min(9_900, cap.r4) };
    expect(cap.r1).toBeGreaterThan(200);
    expect(attackerSave.resources).toEqual({ r1: 9_800 + kept.r1, r2: 10_000, r3: 12_000, r4: 100 + kept.r4 });
    expect((ctx.body as { lootcredited?: unknown }).lootcredited).toEqual(kept);
    expect(defender.resources.r1).toBe(5000 - cap.r1);
  });

  test("a bomb's cost leaves the pool before the loot fills it", async () => {
    const log = { ...LOG, events: [{ kind: "bomb", t: 40, x: 200, y: 200, id: "tw0" }, ...LOG.events] };
    const cap = replayCap(log);
    expect(cap.r1).toBeGreaterThan(0);
    attackerSave.catapult = 1;
    attackerSave.resources = { r1: 10_000, r2: 0, r3: 0, r4: 0 };

    await baseSave(
      ctxFor({ over: "1", attackloot: JSON.stringify(cap), flinglog: JSON.stringify(log) }),
      async () => {}
    );

    // tw0 costs 10,000 twigs: the pool is emptied, then refilled by the loot.
    expect(attackerSave.resources.r1).toBe(Math.min(10_000, cap.r1));
  });

  test("a Krallen flung in the attack raises the attacker's cap", async () => {
    const log = { ...LOG, events: [...LOG.events, { kind: "fling", t: 90, x: 400, y: 400, r: 200, monsters: {}, champion: { t: 5, l: 1 } }] };
    attackerSave.champion = [{ t: 5, l: 1 }];
    const cap = replayCap(log);
    expect(cap.r1).toBeGreaterThan(0);
    attackerSave.resources = { r1: 10_000, r2: 0, r3: 0, r4: 0 };

    await baseSave(
      ctxFor({ over: "1", attackloot: JSON.stringify(cap), flinglog: JSON.stringify(log) }),
      async () => {}
    );

    // Level 1 Krallen: `buffs` 0.2, so the cap is 12,000 rather than the 10,000 held.
    expect(attackerSave.resources.r1).toBe(Math.min(12_000, 10_000 + cap.r1));
  });

  test("a claim with no fling log is credited nothing", async () => {
    await baseSave(ctxFor({ over: "1", attackloot: JSON.stringify(CLAIM) }), async () => {});

    expect(attackerSave.resources).toEqual({ r1: 100, r2: 100, r3: 100, r4: 100 });
    expect(defender.resources.r1).toBe(5000);
    // And it is an entry on the dashboard's Flagged list (owner, 17 Dec 2026).
    expect(reports).toHaveLength(1);
    expect(reports[0]).toMatch(/^ATTACK LOOT CAPPED: base 1234, claimed r1 \d+ of 0.* \(no-log\) \[save 9\]$/);
  });
});

describe("a drop on a building through the save (patch 11.4, owner's fix 1 on desk card sec-audit)", () => {
  /** The same twelve Bandits, dropped on the Town Hall, which the game never sends. */
  const ON_HALL = { ...LOG, events: [{ ...LOG.events[0]!, x: 0, y: 0 }] };
  beforeEach(() => {
    dropCheckConfig.on = true;
  });
  afterEach(() => {
    dropCheckConfig.on = false;
  });

  test("is not fought: the save that ends the attack lands the server's battle without it", async () => {
    await baseSave(
      ctxFor({ over: "1", attackloot: JSON.stringify(CLAIM), flinglog: JSON.stringify(ON_HALL) }),
      async () => {}
    );
    // Nothing fought, so nothing looted, whatever the save claims.
    expect(attackerSave.resources).toEqual({ r1: 100, r2: 100, r3: 100, r4: 100 });
    expect(defender.resources.r1).toBe(5000);
    expect(Number(defender.damage ?? 0)).toBe(0);
  });

  test("the same drop on open ground is fought and credited as before", async () => {
    await baseSave(ctxFor({ over: "1", attackloot: JSON.stringify(CLAIM), flinglog: JSON.stringify(LOG) }), async () => {});
    expect(attackerSave.resources.r1).toBeGreaterThan(100);
  });

  test("COMBAT_DROP_CHECK=off: the drop on the Town Hall is fought, as before patch 11.4", async () => {
    dropCheckConfig.on = false;
    await baseSave(
      ctxFor({ over: "1", attackloot: JSON.stringify(CLAIM), flinglog: JSON.stringify(ON_HALL) }),
      async () => {}
    );
    expect(attackerSave.resources.r1).toBeGreaterThan(100);
  });
});

describe("points for the loot through the save (patch 7.7.2, Flash's `BASE.PointsAdd`)", () => {
  /** What the attack takes: the replay's credit, with a wild tribe's Goo bonus. */
  const taken = () => withTribeGooBonus(replayCap(), true, Math.floor(Date.now() / 1000));

  test("the save that ends the attack adds one point per resource looted to the attacker's main save", async () => {
    attackerSave.points = "1000";
    const ctx = ctxFor({ over: "1", attackloot: JSON.stringify(CLAIM), flinglog: JSON.stringify(LOG) });
    // Worked out over the pool the attack was fought against, before it lands.
    const points = lootPoints(taken());

    await baseSave(ctx, async () => {});

    expect(points).toBeGreaterThan(0);
    expect(attackerSave.points).toBe(String(1000 + points));
    // Nothing was turned away by the storage, so the points are the banked loot.
    expect(lootPoints((ctx.body as { lootcredited: Record<string, number> }).lootcredited)).toBe(points);
  });

  test("loot that did not fit still counts: Flash's report held the whole take", async () => {
    attackerSave.points = "0";
    attackerSave.resources = { r1: 10_000, r2: 10_000, r3: 10_000, r4: 10_000 };
    const ctx = ctxFor({ over: "1", attackloot: JSON.stringify(CLAIM), flinglog: JSON.stringify(LOG) });
    const points = lootPoints(taken());
    expect(points).toBeGreaterThan(0);

    await baseSave(ctx, async () => {});

    expect(lootPoints((ctx.body as { lootcredited: Record<string, number> }).lootcredited)).toBe(0);
    expect(attackerSave.points).toBe(String(points));
  });

  test("a save that does not end the attack, or one with no fling log, adds none", async () => {
    attackerSave.points = "1000";
    await baseSave(ctxFor({ attackloot: JSON.stringify(CLAIM), flinglog: JSON.stringify(LOG) }), async () => {});
    await baseSave(ctxFor({ over: "1", attackloot: JSON.stringify(CLAIM) }), async () => {});

    expect(attackerSave.points).toBe("1000");
  });

  test("the attack's defender gains no points from it", async () => {
    defender.points = "70";
    await baseSave(
      ctxFor({ over: "1", attackloot: JSON.stringify(CLAIM), flinglog: JSON.stringify(LOG), points: "999999" }),
      async () => {}
    );

    expect(defender.points).toBe("70");
  });

  test("the same final save sent twice adds them once", async () => {
    attackerSave.points = "0";
    const body = { over: "1", attackloot: JSON.stringify(CLAIM), flinglog: JSON.stringify(LOG) };
    const first = ctxFor(body);
    await baseSave(first, async () => {});
    const once = attackerSave.points;
    expect(Number(once)).toBeGreaterThan(0);

    // The attack is closed now (`attackid` 0): the copy lands nothing, and is
    // told it is saved, with what the first banked (patch 10.2).
    const copy = ctxFor(body);
    await baseSave(copy, async () => {});
    expect((copy as unknown as { body: Record<string, unknown> }).body).toMatchObject({
      alreadysaved: 1,
      lootcredited: (first as unknown as { body: { lootcredited: unknown } }).body.lootcredited,
    });

    expect(attackerSave.points).toBe(once);
  });
});

describe("the attacker's army through the save (issue #164)", () => {
  const ARMY = { housed: { C4: 12 }, saved: 0 };

  test("a crafted monsterupdate or attackcreatures cannot overwrite the army", async () => {
    attackerSave.monsters = structuredClone(ARMY);
    const crafted = { housed: { C4: 5000, C20: 400 } };

    await baseSave(
      ctxFor({ monsterupdate: JSON.stringify(crafted), attackcreatures: JSON.stringify(crafted) }),
      async () => {}
    );
    await baseSave(
      ctxFor({ over: "1", monsterupdate: JSON.stringify(crafted), attackcreatures: JSON.stringify(crafted) }),
      async () => {}
    );

    expect(attackerSave.monsters).toEqual(ARMY);
  });
});

describe("a fallen bunker's garrison through the save (issue #130)", () => {
  // Three Pokeys dropped on a stocked Monster Bunker bring it down, and never
  // reach the far one; four would outlast the Cannon Tower, which shoots softer
  // as it is dented (#264).
  const RAID = {
    v: 1,
    seed: 5,
    events: [{ kind: "fling", t: 80, x: 440, y: 440, r: 200, monsters: { C1: 3 } }],
  };
  const BUNKERS = {
    "2": { id: 2, t: 22, l: 1, X: 420, Y: 420, m: { C1: 5 } },
    "3": { id: 3, t: 22, l: 1, X: -600, Y: -600, m: { C2: 4 } },
  };

  const armed = () => {
    defender.buildingdata = { ...structuredClone(YARD), ...structuredClone(BUNKERS) };
  };

  /** What the server's own battle brings down, as the save works it out. */
  const serverFallen = () => serverLoot(RAID, defender.buildingdata).fallen;

  const save = (health: Record<string, number>, over = true) =>
    baseSave(
      ctxFor({
        ...(over && { over: "1" }),
        flinglog: JSON.stringify(RAID),
        buildinghealthdata: JSON.stringify(health),
      }),
      async () => {}
    );

  test("a bunker the save and the server's battle both bring down loses its garrison", async () => {
    armed();
    expect(serverFallen()).toContain(2);

    await save({ "2": 0 });

    expect(defender.buildingdata["2"].m).toBeUndefined();
    expect(defender.buildingdata["2"]).toMatchObject({ id: 2, t: 22, l: 1 });
    expect(defender.buildingdata["3"].m).toEqual({ C2: 4 });
  });

  test("a save that claims a bunker the battle never reached fell empties nothing", async () => {
    armed();
    expect(serverFallen()).not.toContain(3);

    await save({ "2": 0, "3": 0 });

    expect(defender.buildingdata["3"].m).toEqual({ C2: 4 });
  });

  test("the server's battle decides, whatever the save reports (#23, C3)", async () => {
    armed();

    // The save says the bunker stands; the replay brought it down.
    await save({ "2": 1500 });

    expect(defender.buildingdata["2"].m).toBeUndefined();
    expect(defender.buildinghealthdata["2"]).toBe(0);
  });

  test("a save that does not end the attack empties nothing", async () => {
    armed();

    await save({ "2": 0 }, false);

    expect(defender.buildingdata["2"].m).toEqual({ C1: 5 });
  });
});

describe("a fallen Housing's monsters through the save (issue #160)", () => {
  // Three Pokeys dropped on a Housing bring it down, and never reach the far one;
  // four would outlast the Cannon Tower, which shoots softer as it is dented (#264).
  const RAID = {
    v: 1,
    seed: 5,
    events: [{ kind: "fling", t: 80, x: 440, y: 440, r: 200, monsters: { C1: 3 } }],
  };
  const HOUSINGS = {
    "2": { id: 2, t: 15, l: 1, X: 420, Y: 420 },
    "3": { id: 3, t: 15, l: 1, X: -600, Y: -600 },
  };

  const armed = (type = "main", housings: Record<string, unknown> = HOUSINGS) => {
    Object.assign(defender, { type, mapversion: 2, wmid: 0, attacks: [], attackid: ATTACK_ID });
    defender.buildingdata = { ...structuredClone(YARD), ...structuredClone(housings) };
    defender.buildinghealthdata = {};
    defender.monsters = { housed: { C1: 10, C2: 1 }, space: 400 };
  };

  const save = (over = true, tick?: number) =>
    baseSave(
      ctxFor({
        ...(over && { over: "1" }),
        ...(tick !== undefined && { tick: String(tick) }),
        flinglog: JSON.stringify(RAID),
      }),
      async () => {}
    );

  test("the fallen Housing's share goes when the attack lands, and the report says so", async () => {
    armed();

    await save();

    expect(defender.buildinghealthdata["2"]).toBe(0);
    expect(defender.buildinghealthdata["3"] ?? 1).toBeGreaterThan(0);
    // One of two: half of each stack, halves up.
    expect(defender.monsters).toEqual({ housed: { C1: 5 }, space: 400 });
    const lines = String(defender.attackreport).split("\n");
    expect(lines.at(-2)).toBe("A Housing fell: 5 Pokeys and 1 Octo-ooze were lost.");
    expect(lines.at(-1)).toStartWith("Result:");
  });

  test("a Map Room 2 outpost loses its own housed monsters, and its owner's notice keeps the count", async () => {
    armed("outpost");
    // The outpost's base id carries its cell (`rangeCheck.ts`).
    defender.baseid = "1000243206";
    notices.length = 0;

    await save();

    expect(defender.monsters.housed).toEqual({ C1: 5 });
    expect(notices).toHaveLength(1);
    // Kept in the numbers, not told in the words (owner, 27 Oct).
    expect(String(notices[0]!.message)).toEndWith("Nothing was looted.");
    expect(notices[0]!.attackstats).toMatchObject({ housedLost: 6 });
  });

  test("a Housing repaired before its owner's next load still lost them", async () => {
    armed();
    await save();

    // Repaired in full, then the owner's load catches the army up.
    const { catchUpMonsters } = await import("../../../services/yard/catchUpMonsters.js");
    const now = Math.floor(Date.now() / 1000);
    const yard: Record<string, any> = { ...structuredClone(defender), buildinghealthdata: {} };
    catchUpMonsters(yard, now, now, []);

    expect(yard.monsters.housed).toEqual({ C1: 5 });
  });

  test("with no Housing fallen, or nothing lost, the roster and the report are as they were", async () => {
    // Stopped before the Pokeys bring anything down.
    armed();
    await save(true, 100);
    expect(defender.buildinghealthdata["2"] ?? 1).toBeGreaterThan(0);
    expect(defender.monsters.housed).toEqual({ C1: 10, C2: 1 });
    expect(String(defender.attackreport)).not.toContain("Housing");

    armed();
    defender.monsters = { housed: {} };
    await save();
    expect(defender.buildinghealthdata["2"]).toBe(0);
    expect(String(defender.attackreport)).not.toContain("Housing");
  });

  test("a save that does not end the attack costs nothing", async () => {
    armed();

    await save(false);

    expect(defender.monsters.housed).toEqual({ C1: 10, C2: 1 });
  });

  test("a wild monster camp has no housing to lose", async () => {
    armed("tribe");

    await save();

    expect(defender.monsters.housed).toEqual({ C1: 10, C2: 1 });
  });
});

describe("the attacker's own row through the save (#23, C1)", () => {
  const champion = (hp: number, l = 2) => ({ t: 1, hp, l, ft: 0, fd: 0, fb: 0, pl: 0, status: 0 });
  const withGorgo = {
    ...LOG,
    events: [
      ...LOG.events,
      { kind: "fling", t: 90, x: 400, y: 400, r: 200, monsters: {}, champion: { t: 1, l: 2 } },
      { kind: "siege", t: 100, x: 400, y: 400, weapon: "jars" },
    ],
  };

  const save = (body: Record<string, string>) =>
    baseSave(ctxFor({ flinglog: JSON.stringify(withGorgo), ...body }), async () => {});

  beforeEach(() => {
    attackerSave.champion = [champion(500)];
    attackerSave.siege = { jars: { quantity: 2 } };
  });

  test("an attack save cannot hand the attacker a Krallen", async () => {
    attackerSave.champion = [];
    await save({
      over: "1",
      attackerchampion: JSON.stringify([{ t: 5, hp: 62_000, l: 5, ft: 0, fd: 0, fb: 0, pl: 2, status: 0 }]),
    });
    expect(attackerSave.champion).toEqual([]);
  });

  test("a crafted save cannot raise a champion's level or health, nor add siege", async () => {
    await save({
      over: "1",
      attackerchampion: JSON.stringify([champion(99_999, 6), { ...champion(1), t: 3 }]),
      attackersiege: JSON.stringify({ jars: { quantity: 99 }, rocket: { quantity: 5 } }),
    });

    // It fought, so it learned its habits from the battle (champion modes round 2); nothing else moved.
    expect(attackerSave.champion).toEqual([{ ...champion(500), h: expect.any(Object), hs: expect.objectContaining({ n: 1 }), hl: expect.objectContaining({ v: 1 }) }]);
    // The one jar the log used is spent, whatever the save said the stock was.
    expect(attackerSave.siege).toEqual({ jars: { quantity: 1 } });
  });

  test("an honest save's champion damage and siege use still land", async () => {
    await save({
      over: "1",
      attackerchampion: JSON.stringify([champion(180)]),
      attackersiege: JSON.stringify({ jars: { quantity: 1 } }),
    });

    expect(attackerSave.champion).toEqual([{ ...champion(180), h: expect.any(Object), hs: expect.objectContaining({ n: 1 }), hl: expect.objectContaining({ v: 1 }) }]);
    expect(attackerSave.siege).toEqual({ jars: { quantity: 1 } });
  });

  test("a save that does not end the attack changes neither", async () => {
    await save({ attackerchampion: JSON.stringify([champion(1)]) });

    expect(attackerSave.champion).toEqual([champion(500)]);
    expect(attackerSave.siege).toEqual({ jars: { quantity: 2 } });
  });
});

describe("a champion healed by Vorgs or Zafreeti keeps the heal through the save", () => {
  const FULL = championStatWithFood("G3", "health", 4, 0);
  const LOW = Math.floor(FULL * 0.05);
  const fomor = (hp: number) => ({ t: 3, hp, l: 4, ft: 0, fd: 0, fb: 0, pl: 0, status: 0 });
  /** A camp with a Sniper Tower that reaches the fling point. */
  const CAMP = { "0": { id: 0, t: 14, l: 1, X: 0, Y: 0 }, "1": { id: 1, t: 21, l: 3, X: 300, Y: 300 } };
  const TICK = 24_000;
  const vorgLog = (monsters: Record<string, number>) => ({
    v: 1,
    seed: 5,
    events: [{ kind: "fling", t: 80, x: 400, y: 400, r: 200, monsters, champion: { t: 3, l: 4 } }],
  });

  /** The server's own battle for it, as the save (and the finaliser) replays it. */
  const replayHp = (monsters: Record<string, number>, start: number) => {
    const input = battleReplayInput({
      flinglog: vorgLog(monsters),
      session: {
        attackerid: ATTACKER,
        attackid: ATTACK_ID,
        startedat: 0,
        entryHoused: sessionEntry ?? ENTRY,
        championHealth: { "3": start },
      },
      defender: { type: "tribe", buildingdata: CAMP as never, buildinghealthdata: {}, resources: defender.resources },
      attacker: attackerSave,
      tick: battleTick(TICK),
    })!;
    return replayAbandonedAttack(input).attackerchampion![0]!.hp;
  };

  const save = (monsters: Record<string, number>, reported: number, body: Record<string, string> = {}) =>
    baseSave(
      ctxFor({
        over: "1",
        tick: String(TICK),
        flinglog: JSON.stringify(vorgLog(monsters)),
        attackerchampion: JSON.stringify([fomor(reported)]),
        ...body,
      }),
      async () => {}
    );

  beforeEach(() => {
    defender.buildingdata = structuredClone(CAMP);
    sessionEntry = { [HOME]: { C16: 6 } };
    sessionHealth = { "3": LOW };
    attackerSave.champion = [fomor(LOW)];
  });

  test("the save that ends the attack stores the replay's healed health", async () => {
    const healed = replayHp({ C16: 6 }, LOW);
    expect(healed).toBeGreaterThan(LOW);

    await save({ C16: 6 }, healed);

    expect(attackerSave.champion).toEqual([{ ...fomor(healed), h: expect.any(Object), hs: expect.any(Object), hl: expect.objectContaining({ v: 1 }) }]);
  });

  test("a Zafreeti's heal is kept the same way (the other healer, `Zafreeti.as`)", async () => {
    sessionEntry = { [HOME]: { C15: 2 } };
    const healed = replayHp({ C15: 2 }, LOW);
    expect(healed).toBeGreaterThan(LOW);

    await save({ C15: 2 }, healed);

    expect(attackerSave.champion).toEqual([{ ...fomor(healed), h: expect.any(Object), hs: expect.any(Object), hl: expect.objectContaining({ v: 1 }) }]);
  });

  test("Vorgs and Zafreeti together: the replay's figure, never above full", async () => {
    sessionEntry = { [HOME]: { C15: 2, C16: 6 } };
    const healed = replayHp({ C15: 2, C16: 6 }, LOW);
    expect(healed).toBeGreaterThan(LOW);
    expect(healed).toBeLessThanOrEqual(FULL);

    await save({ C15: 2, C16: 6 }, FULL);

    expect(attackerSave.champion[0].hp).toBe(healed);
  });

  test("a forged save claiming full health stores the replay's figure", async () => {
    const healed = replayHp({ C16: 6 }, LOW);

    await save({ C16: 6 }, FULL);

    expect(attackerSave.champion[0].hp).toBe(healed);
    expect(attackerSave.champion[0].hp).toBeLessThan(FULL);
  });

  test("Vorgs the attacker never housed are cut from the log: no heal", async () => {
    sessionEntry = { [HOME]: { C4: 12 } };

    await save({ C16: 6 }, FULL);

    expect(attackerSave.champion[0].hp).toBeLessThanOrEqual(LOW);
    expect(attackerSave.champion[0].hp).toBe(replayHp({ C16: 6 }, LOW));
  });

  test("a champion with no Vorg keeps the damage it took, whatever the save says", async () => {
    sessionEntry = { [HOME]: {} };
    sessionHealth = { "3": FULL };
    attackerSave.champion = [fomor(FULL)];
    const hurt = replayHp({}, FULL);
    expect(hurt).toBeLessThan(FULL);

    await save({}, FULL);

    expect(attackerSave.champion[0].hp).toBe(hurt);
  });

  test("a save that does not end the attack changes nothing", async () => {
    await save({ C16: 6 }, FULL, { over: "" });

    expect(attackerSave.champion).toEqual([fomor(LOW)]);
  });

  test("a session with no frozen health keeps the only-downwards rule", async () => {
    sessionHealth = undefined;

    await save({ C16: 6 }, FULL);
    expect(attackerSave.champion[0].hp).toBe(LOW);
  });

  test("a replay past its deadline is refused and writes nothing; the checkpoint lands it", async () => {
    replayTimesOut = true;
    const caught = await save({ C16: 6 }, FULL).catch((err: unknown) => err as { data?: { reason?: string } });

    expect(caught?.data?.reason).toBe("replayTimeout");
    expect(attackerSave.champion).toEqual([fomor(LOW)]);
  });

  test("a Map Room 3 attack has no replay: the save's figure lands only downwards", async () => {
    sessionEntry = null;
    attackerSave.mapversion = 3;

    await save({ C16: 6 }, FULL);
    expect(attackerSave.champion).toEqual([fomor(LOW)]);

    defender.attackid = ATTACK_ID;
    await save({ C16: 6 }, 100);
    expect(attackerSave.champion).toEqual([fomor(100)]);
  });
});

describe("the defender's monsters through the save (#23, C2)", () => {
  const HOUSING = { housed: { C1: 40, C3: 6 }, h: [["", 0, [["C1", 5, 3]]]], hid: [9], space: 120 };

  test("an attack save cannot touch them, final or not", async () => {
    defender.monsters = structuredClone(HOUSING);
    const wiped = JSON.stringify({ housed: {}, h: [], hid: [], space: 0 });

    await baseSave(ctxFor({ monsters: wiped, flinglog: JSON.stringify(LOG) }), async () => {});
    await baseSave(ctxFor({ over: "1", monsters: wiped, flinglog: JSON.stringify(LOG) }), async () => {});

    expect(defender.monsters).toEqual(HOUSING);
  });
});

describe("a replay past its deadline (#23, C5)", () => {
  test("lands nothing and leaves the attack to the finaliser", async () => {
    replayTimesOut = true;
    const caught = await baseSave(
      ctxFor({ over: "1", attackloot: JSON.stringify(CLAIM), flinglog: JSON.stringify(LOG) }),
      async () => {}
    ).catch((err: unknown) => err as { data?: { reason?: string } });

    expect(caught?.data?.reason).toBe("replayTimeout");
    expect(attackerSave.resources).toEqual({ r1: 100, r2: 100, r3: 100, r4: 100 });
    expect(defender.resources.r1).toBe(5000);
    // The row still carries the attack, for the finaliser to finish.
    expect(defender.attackid).toBe(ATTACK_ID);
  });

  test("keeps the save's own battle for the finaliser, unless its tick is ahead of the clock (28 Dec 2026)", async () => {
    replayTimesOut = true;
    const key = `attack-checkpoint:${defender.basesaveid}`;
    const send = (tick: number) =>
      baseSave(ctxFor({ over: "1", tick: String(tick), flinglog: JSON.stringify(LOG) }), async () => {}).catch(() => {});
    await send(80 * 60);
    expect(store.has(key)).toBe(false);

    await send(400);
    expect(JSON.parse(store.get(key)!)).toMatchObject({ attackid: ATTACK_ID, tick: 400, saved: "ended", flinglog: LOG });
    // One shorter than it never takes its place.
    await send(300);
    expect(JSON.parse(store.get(key)!).tick).toBe(400);
    store.delete(key);
  });
});

describe("the battle is the server's (#23, C3)", () => {
  // The camp, and a Booby Trap far from where the Ogres land, which never fires.
  const WITH_TRAP = { ...YARD, "3": { id: 3, t: 24, l: 1, X: -800, Y: -800 } };
  const TICK = 2_000;

  /** What the server's own replay of LOG to TICK does to the camp. */
  const serverBattle = (left = false) =>
    replayAbandonedAttack(
      battleReplayInput({
        flinglog: LOG,
        session: { attackerid: ATTACKER, attackid: ATTACK_ID, startedat: 0, entryHoused: ENTRY },
        defender: { type: "tribe", buildingdata: WITH_TRAP as never, buildinghealthdata: {}, resources: { r1: 5000, r2: 0, r3: 0, r4: 0 } },
        attacker: attackerSave,
        tick: battleTick(TICK),
        left,
      })!
    );

  beforeEach(() => {
    defender.buildingdata = structuredClone(WITH_TRAP);
  });

  test("a crafted save's damage, health, destroyed and traps are never written", async () => {
    const battle = serverBattle();
    expect(battle.damage).toBeLessThan(100);

    await baseSave(
      ctxFor({
        over: "1",
        tick: String(TICK),
        flinglog: JSON.stringify(LOG),
        damage: "100",
        destroyed: "1",
        buildinghealthdata: JSON.stringify({ "0": 0, "1": 0, "3": 0 }),
        buildingdata: JSON.stringify({}),
        attackreport: "0:01 Flung 9999 Pokey\nResult: 100% damage, all of it",
      }),
      async () => {}
    );

    expect(defender.damage).toBe(Math.trunc(battle.damage));
    // The report is the replay's (C6), and says the battle as it went.
    expect(defender.attackreport).toBe(battle.attackreport);
    expect(String(defender.attackreport)).not.toContain("9999");
    expect(String(defender.attackreport)).not.toContain("Left the attack");
    expect(defender.destroyed).toBe(battle.destroyed);
    expect(defender.buildinghealthdata).toEqual(battle.buildinghealthdata);
    // The trap the battle never reached is still there.
    expect(defender.buildingdata["3"]).toMatchObject({ t: 24 });
  });

  test("an honest save lands exactly the figures its client showed", async () => {
    const battle = serverBattle();

    await baseSave(
      ctxFor({
        over: "1",
        tick: String(TICK),
        flinglog: JSON.stringify(LOG),
        damage: String(battle.damage),
        ...(battle.destroyed !== undefined && { destroyed: String(battle.destroyed) }),
        buildinghealthdata: JSON.stringify(battle.buildinghealthdata),
        attackloot: JSON.stringify(battle.attackloot),
      }),
      async () => {}
    );

    expect(defender.damage).toBe(Math.trunc(battle.damage));
    expect(defender.buildinghealthdata).toEqual(battle.buildinghealthdata);
    expect(attackerSave.resources.r1).toBe(100 + battle.attackloot.r1);
  });

  /** A save that claims the camp was wrecked and a fortune taken. */
  const crafted = () =>
    ctxFor({
      over: "1",
      tick: String(TICK),
      flinglog: JSON.stringify(LOG),
      damage: "100",
      destroyed: "1",
      buildinghealthdata: JSON.stringify({ "0": 0, "1": 0, "3": 0 }),
      attackloot: JSON.stringify(CLAIM),
    });

  test("log: a crafted save is flagged with one Report row, and the server's figures land (C7)", async () => {
    const battle = serverBattle();
    await baseSave(crafted(), async () => {});

    // The camp does fall (99%), so the claimed `destroyed` is the battle's own.
    expect(reports).toEqual([
      "Attack save on base 1234 flagged (log): disagrees with the replay on " +
        "damage, buildinghealthdata, attackloot [save 9]",
    ]);
    expect(defender.damage).toBe(Math.trunc(battle.damage));
  });

  test("reject: a crafted save is refused before anything is written, the attack left to the finaliser (C7)", async () => {
    setMode("reject");
    const caught = await baseSave(crafted(), async () => {}).catch(
      (err: unknown) => err as { data?: { reason?: string; fields?: string[] } }
    );

    expect(caught?.data?.reason).toBe("replayMismatch");
    expect(caught?.data?.fields).toEqual(["damage", "buildinghealthdata", "attackloot"]);
    expect(reports).toHaveLength(1);
    expect(defender.damage).toBe(0);
    expect(defender.buildinghealthdata).toEqual({});
    expect(defender.resources.r1).toBe(5000);
    expect(attackerSave.resources).toEqual({ r1: 100, r2: 100, r3: 100, r4: 100 });
    // The row still carries the attack, for the finaliser to land from its checkpoint.
    expect(defender.attackid).toBe(ATTACK_ID);
  });

  for (const [what, rules] of [
    ["before sessions carried rules (an 8.3 page)", null],
    ["on older rules", "0ba3fde8701104af"],
  ] as const) {
    test(`reject: a save from an attack started ${what} is refused as ever, but not flagged (23 Nov 2026)`, async () => {
      setMode("reject");
      sessionRules = rules;
      const caught = await baseSave(crafted(), async () => {}).catch((err: unknown) => err as { data?: { reason?: string } });

      expect(caught?.data?.reason).toBe("replayMismatch");
      expect(reports).toEqual([]);
      expect(defender.damage).toBe(0);
      expect(defender.attackid).toBe(ATTACK_ID);
      const oldPage = loggedInfo.mock.calls.filter((call) => (call[1] as { event?: string })?.event === "attack-save-old-page");
      expect(oldPage).toHaveLength(1);
    });
  }

  test("reject: an honest save lands as ever (C7)", async () => {
    setMode("reject");
    const battle = serverBattle();

    await baseSave(
      ctxFor({
        over: "1",
        tick: String(TICK),
        flinglog: JSON.stringify(LOG),
        damage: String(battle.damage),
        ...(battle.destroyed !== undefined && { destroyed: String(battle.destroyed) }),
        buildinghealthdata: JSON.stringify(battle.buildinghealthdata),
        buildingdata: JSON.stringify(WITH_TRAP),
        attackloot: JSON.stringify(battle.attackloot),
      }),
      async () => {}
    );

    expect(reports).toEqual([]);
    expect(defender.damage).toBe(Math.trunc(battle.damage));
    expect(attackerSave.resources.r1).toBe(100 + battle.attackloot.r1);
  });

  test("reject: a siege stock the log does not explain is logged, not refused, and never written (#201)", async () => {
    setMode("reject");
    attackerSave.siege = { jars: { quantity: 2 } };
    const battle = serverBattle();
    const caught = await baseSave(
      ctxFor({
        over: "1",
        tick: String(TICK),
        flinglog: JSON.stringify(LOG),
        damage: String(battle.damage),
        ...(battle.destroyed !== undefined && { destroyed: String(battle.destroyed) }),
        buildinghealthdata: JSON.stringify(battle.buildinghealthdata),
        attackloot: JSON.stringify(battle.attackloot),
        attackersiege: JSON.stringify({ jars: { quantity: 99 } }),
      }),
      async () => {}
    ).catch((err: unknown) => err);

    expect(caught).toBeUndefined();
    expect(defender.damage).toBe(Math.trunc(battle.damage));
    expect(attackerSave.siege).toEqual({ jars: { quantity: 2 } });
  });

  test("a save that says the player left gets the report's line for it, and nothing else changes", async () => {
    const battle = serverBattle(true);
    expect(battle.attackreport).toContain("Left the attack");

    await baseSave(ctxFor({ over: "1", tick: String(TICK), left: "1", flinglog: JSON.stringify(LOG) }), async () => {});

    expect(defender.attackreport).toBe(battle.attackreport);
    expect(defender.damage).toBe(Math.trunc(serverBattle().damage));
    expect(defender.buildinghealthdata).toEqual(serverBattle().buildinghealthdata);
  });

  test("a save that does not end the attack writes nothing of the battle", async () => {
    await baseSave(
      ctxFor({
        flinglog: JSON.stringify(LOG),
        damage: "100",
        buildinghealthdata: JSON.stringify({ "0": 0 }),
        buildingdata: JSON.stringify({}),
      }),
      async () => {}
    );

    expect(defender.damage).toBe(0);
    expect(defender.buildinghealthdata).toEqual({});
    expect(defender.attackreport ?? null).toBeNull();
    expect(defender.buildingdata["3"]).toMatchObject({ t: 24 });
  });
});

describe("the defence lands (#195)", () => {
  // The camp with a Monster Bunker holding three Pokeys and a Champion Cage,
  // both where the Finks land.
  const DEFENDED = {
    ...YARD,
    "5": { id: 5, t: 22, l: 1, X: 360, Y: 360, m: { C1: 3 } },
    "6": { id: 6, t: 114, l: 1, X: 440, Y: 440 },
  };
  const FORCES = {
    bunkers: { 5: { C1: 3 } },
    defenderLevels: { C1: 3 },
    defenderChampions: [{ t: 1, l: 1, hp: 3000, pl: 0 }],
  };
  const GORGO = { t: 1, l: 1, hp: 3000, pl: 0, status: 0, fd: 0, ft: 0, fb: 0 };
  const TICK = 4_000;

  const serverBattle = (forces: typeof FORCES = FORCES) =>
    replayAbandonedAttack(
      battleReplayInput({
        flinglog: LOG,
        session: {
          attackerid: ATTACKER,
          attackid: ATTACK_ID,
          startedat: 0,
          entryHoused: ENTRY,
          defenderForces: forces,
        },
        defender: {
          type: "tribe",
          buildingdata: DEFENDED as never,
          buildinghealthdata: {},
          resources: { r1: 5000, r2: 0, r3: 0, r4: 0 },
        },
        attacker: attackerSave,
        tick: battleTick(TICK),
        left: false,
      })!
    );

  beforeEach(() => {
    sessionForces = FORCES;
    defender.buildingdata = structuredClone(DEFENDED);
    defender.champion = [{ ...GORGO }];
  });

  test("the caged champion keeps the health the battle left it, and the bunker what it left", async () => {
    const battle = serverBattle();
    expect(battle.defenderChampions[0]?.hp).toBeLessThan(3000);
    expect(Object.keys(battle.bunkerLosses).length).toBeGreaterThan(0);

    await baseSave(ctxFor({ over: "1", tick: String(TICK), flinglog: JSON.stringify(LOG) }), async () => {});

    expect(defender.champion).toEqual([{ ...GORGO, hp: Math.floor(battle.defenderChampions[0]!.hp) }]);
    const garrison = battle.bunkerGarrisons[5]!;
    const entry = defender.buildingdata["5"] as { m?: unknown };
    if (Object.keys(garrison).length > 0) expect(entry.m).toEqual(garrison);
    else expect("m" in entry).toBe(false);
  });

  test("a save that sends the champion back unhurt is flagged over it", async () => {
    await baseSave(
      ctxFor({
        over: "1",
        tick: String(TICK),
        flinglog: JSON.stringify(LOG),
        champion: JSON.stringify([GORGO]),
      }),
      async () => {}
    );

    expect(reports.some((line) => line.includes("champion"))).toBe(true);
    expect((defender.champion as { hp: number }[])[0]!.hp).toBeLessThan(3000);
  });

  test("a champion hurt before its owner left heals up to the attack before savetime moves past it", async () => {
    // Stored at 1,000 two hours ago: a level 1 Gorgo is full (40,000) an hour
    // after that. Nothing of the champion fights here, so the healing alone shows.
    sessionForces = { ...FORCES, defenderChampions: [] };
    defender.savetime = Math.floor(Date.now() / 1000) - 2 * 3_600;
    defender.champion = [{ ...GORGO, hp: 1_000 }];

    await baseSave(ctxFor({ over: "1", tick: String(TICK), flinglog: JSON.stringify(LOG) }), async () => {});

    expect(defender.champion).toEqual([{ ...GORGO, hp: 40_000 }]);
  });

  test("the battle's health lands on the healed champion, not on the stale stored health", async () => {
    // The attack load served the champion healed to its full 40,000
    // (`servedDefenderForces`); its row still says 100 from an hour before,
    // and a level 1 Gorgo heals from empty to full in an hour.
    const served = { ...FORCES, defenderChampions: [{ t: 1, l: 1, hp: 40_000, pl: 0 }] };
    sessionForces = served;
    const left = Math.floor(serverBattle(served).defenderChampions[0]!.hp);
    expect(left).toBeGreaterThan(100);
    defender.savetime = Math.floor(Date.now() / 1000) - 3_600;
    defender.champion = [{ ...GORGO, hp: 100 }];

    await baseSave(ctxFor({ over: "1", tick: String(TICK), flinglog: JSON.stringify(LOG) }), async () => {});

    // What the battle left of the 40,000 it fought with, not the row's 100.
    expect(defender.champion).toEqual([{ ...GORGO, hp: left }]);
  });
});

describe("the defence replay a save lands (issue #359)", () => {
  const LOAD_KEY = "defence-replay-load:9";
  /** The defender as another player's Map Room 2 main yard, its attack load kept. */
  const asPlayerYard = () => {
    Object.assign(defender, { type: "main", mapversion: 2, damage: 7, attacks: [], protected: 0 });
    attackerSave.mapversion = 2;
    store.set(
      LOAD_KEY,
      JSON.stringify({
        attackid: ATTACK_ID,
        load: gzipSync(JSON.stringify({ type: "main", basename: "Their yard", buildingdata: YARD, credits: 5 })).toString("base64"),
      })
    );
  };

  test("the save that ends the attack records it once, from the battle the server fought", async () => {
    asPlayerYard();

    await baseSave(ctxFor({ over: "1", tick: "3200", flinglog: JSON.stringify(LOG) }), async () => {});

    expect(replays).toHaveLength(1);
    const row = replays[0]!;
    expect(row).toMatchObject({
      defender_userid: DEFENDER_OWNER,
      baseid: "1234",
      map_version: 2,
      attacker_userid: ATTACKER,
      attacker_username: "attacker",
      damage_before: 7,
      damage_after: defender.damage,
      attacker_left: false,
    });
    expect(defender.damage).toBeGreaterThan(7);
    const payload = decodeReplay(row.replay);
    expect(payload).toMatchObject({ seed: LOG.seed, tick: 3200, events: LOG.events });
    expect(payload.load.basename).toBe("Their yard");
    expect(payload.load).not.toHaveProperty("credits");

    // Played again from what was stored, it is the battle that landed.
    const again = replayAbandonedAttack(defenceReplayInput(payload));
    expect(Math.trunc(again.damage)).toBe(defender.damage);
    expect(again.buildinghealthdata).toEqual(defender.buildinghealthdata);

    // The kept load goes with the checkpoint.
    expect(store.has(LOAD_KEY)).toBe(false);
  });

  test("its owner is told as a Map Room 1 player is, the notice carrying the replay (#361)", async () => {
    asPlayerYard();

    await baseSave(ctxFor({ over: "1", tick: "3200", flinglog: JSON.stringify(LOG) }), async () => {});

    expect(replays).toHaveLength(1);
    expect(notices).toEqual([
      expect.objectContaining({
        userid: 0,
        targetid: DEFENDER_OWNER,
        messagetype: "yardattacked",
        subject: "attacker attacked your yard",
        coords: null,
        baseid: "1234",
        targetUnread: 1,
        replayid: 1,
      }),
    ]);
    expect(String(notices[0]!.message)).toStartWith(`It was left ${defender.damage}% damaged`);
  });

  // The stand-in rows change in place and cannot roll back, so the save sent
  // again, which lands it once, is `baseSave.landing.db.test.ts`'s.
  test("a landing that fails before its commit records none, and tells nobody", async () => {
    asPlayerYard();
    // The landing's commit fails: it rolls back, and nothing of it may stay.
    commit.mockImplementationOnce(async () => {
      throw new Error("connection reset");
    });

    await expect(
      baseSave(ctxFor({ over: "1", tick: "3200", flinglog: JSON.stringify(LOG) }), async () => {})
    ).rejects.toThrow("connection reset");

    expect(replays).toEqual([]);
    expect(notices).toEqual([]);
  });

  test("a Map Room 1 main yard's owner is told the same words, with no replay", async () => {
    asPlayerYard();
    defender.mapversion = 1;

    await baseSave(ctxFor({ over: "1", tick: "3200", flinglog: JSON.stringify(LOG) }), async () => {});

    expect(replays).toEqual([]);
    expect(notices).toEqual([
      expect.objectContaining({ targetid: DEFENDER_OWNER, messagetype: "yardattacked", subject: "attacker attacked your yard" }),
    ]);
    expect(notices[0]).not.toHaveProperty("replayid");
  });

  test("a save that does not end the attack tells nobody yet", async () => {
    asPlayerYard();
    await baseSave(ctxFor({ tick: "800", flinglog: JSON.stringify(LOG) }), async () => {});
    expect(notices).toEqual([]);
  });

  test("a save that left the attack says so", async () => {
    asPlayerYard();
    await baseSave(ctxFor({ over: "1", left: "1", tick: "3200", flinglog: JSON.stringify(LOG) }), async () => {});
    expect(replays[0]).toMatchObject({ attacker_left: true });
  });

  test("a save that does not end the attack records nothing and keeps the load", async () => {
    asPlayerYard();
    await baseSave(ctxFor({ tick: "800", flinglog: JSON.stringify(LOG) }), async () => {});
    expect(replays).toEqual([]);
    expect(store.has(LOAD_KEY)).toBe(true);
  });

  test("a save past its replay deadline records nothing and leaves the load to the finaliser", async () => {
    asPlayerYard();
    replayTimesOut = true;
    await baseSave(ctxFor({ over: "1", flinglog: JSON.stringify(LOG) }), async () => {}).catch(() => {});
    expect(replays).toEqual([]);
    expect(store.has(LOAD_KEY)).toBe(true);
  });

  test.each([
    ["a Map Room 1 main yard", { mapversion: 1 }],
    ["an outpost", { type: "outpost" }],
    ["a camp", { type: "tribe" }],
    ["the attacker's own yard", { saveuserid: ATTACKER }],
  ])("%s is not recorded", async (_name, overrides) => {
    asPlayerYard();
    Object.assign(defender, overrides);
    // The attacker's own yard is not an attack at all: that save is refused.
    await baseSave(ctxFor({ over: "1", tick: "3200", flinglog: JSON.stringify(LOG) }), async () => {}).catch(() => {});
    expect(replays).toEqual([]);
  });
});

describe("a countdown the attack save's catch-up finishes", () => {
  /** A Map Room 2 main yard saved 60 s ago with 30 s of a level 3 to 4 Flinger upgrade left. */
  const withFinishingFlinger = () => {
    Object.assign(defender, {
      type: "main",
      mapversion: 2,
      attacks: [],
      protected: 0,
      flinger: 3,
      savetime: Math.floor(Date.now() / 1000) - 60,
    });
    defender.buildingdata["2"] = { id: 2, t: 5, l: 3, X: -200, Y: -200, cU: 30, cL: 32_400 };
    store.set(`sight:${DEFENDER_OWNER}`, JSON.stringify({ sources: [], revealed: [] }));
  };

  test("a finished Flinger upgrade raises the yard's flinger level and drops its owner's cached sight", async () => {
    withFinishingFlinger();

    await withClock([], () => baseSave(ctxFor({ flinglog: JSON.stringify(LOG) }), async () => {}));

    expect(defender.buildingdata["2"].l).toBe(4);
    expect(defender.flinger).toBe(4);
    expect(store.has(`sight:${DEFENDER_OWNER}`)).toBe(false);
  });

  test("the silent timer comparison sees the landing, its unpaid finish by its cause (D5)", async () => {
    withFinishingFlinger();
    const save = () => watchedHour(() => baseSave(ctxFor({ over: "1", tick: "3200", flinglog: JSON.stringify(LOG) }), async () => {}));
    const { points, failed } = await withClock([], save);
    expect(defender.buildingdata["2"].l).toBe(4);
    expect(failed).toBe(0);
    expect(points.landing).toMatchObject({ compared: 1, unexplained: 0, causes: { D5: 1 } });
  });

  /** The attack settled the yard as it started (`settleAndClaim.ts`). */
  const settled = () => void (defender.attacks = [{ name: "a", starttime: defender.savetime, asof: defender.savetime }]);

  // `YARD_CLOCK_ATTACKS` on (W1 and W2 of `docs/design/yard-clock.md`): nothing is finished here, so nothing goes unpaid.
  // The attack's own entry says so: the switch turned off, or on, while it runs changes nothing.
  test("started before the switch was turned on: saved the old way", async () => {
    withFinishingFlinger();
    defender.attacks = [{ name: "a", starttime: defender.savetime }];
    await withClock(["attacks"], () => baseSave(ctxFor({ flinglog: JSON.stringify(LOG) }), async () => {}));
    expect(defender.buildingdata["2"].l).toBe(4);
  });

  test.each([[["attacks"]], [[]]] as const)("on, the switch now %p: a save in mid-attack leaves the timers and `savetime` alone", async (on) => {
    withFinishingFlinger();
    settled();
    const { savetime } = defender;
    await withClock(on, () => baseSave(ctxFor({ flinglog: JSON.stringify(LOG) }), async () => {}));
    expect(defender.buildingdata["2"]).toMatchObject({ l: 3, cU: 30 });
    expect(defender.savetime).toBe(savetime);
    expect(defender.flinger).toBe(3);
  });

  test.each([[["attacks"]], [[]]] as const)("on, the switch now %p: the last save finishes nothing; the owner's next load does, and is paid; the Flinger that fell keeps its time", async (on) => {
    withFinishingFlinger();
    settled();
    // A wall the attackers walk past.
    defender.buildingdata["9"] = { id: 9, t: 17, l: 1, X: 900, Y: 900, cU: 30 };
    Object.assign(defender, { points: "0", storedata: {} });
    const { savetime } = defender;
    const save = () => watchedHour(() => baseSave(ctxFor({ over: "1", tick: "3200", flinglog: JSON.stringify(LOG) }), async () => {}));
    const { points, failed } = await withClock(on, save);
    expect(defender.buildingdata["2"]).toMatchObject({ l: 3, cU: 30 });
    expect(defender.savetime).toBeLessThan(savetime + 65);
    // The comparison still sees what today's code would have made of it.
    expect(failed).toBe(0);
    expect(points.landing).toMatchObject({ compared: 1, unexplained: 0, causes: { D5: 2 } });

    const { catchUpYard } = await import("../../../services/yard/catchUp.js");
    catchUpYard(defender as never, Math.floor(Date.now() / 1000) + 3_600);
    expect(defender.buildingdata["9"].l).toBe(2);
    expect(Number(defender.points)).toBeGreaterThan(0);
    expect(defender.buildingdata["2"]).toMatchObject({ l: 3, cU: 30, hp: 0 });
  });

  test("a wild camp's flinger column is left alone", async () => {
    Object.assign(defender, { flinger: 7, savetime: Math.floor(Date.now() / 1000) - 60 });

    await baseSave(ctxFor({ flinglog: JSON.stringify(LOG) }), async () => {});

    expect(defender.flinger).toBe(7);
  });
});

describe("the Flinger's room (owner, 12 Nov 2026)", () => {
  const TICK = 2_000;
  const GORGO = { t: 1, l: 6 };
  /** One fling where LOG's lands; `old` leaves out the mark a page from before the release lacks. */
  const flingLog = (monsters: Record<string, number>, champion?: { t: number; l: number }, old = false) => ({
    v: 1,
    seed: 5,
    ...(!old && { championRoom: 1 }),
    events: [{ kind: "fling", t: 80, x: 400, y: 400, r: 200, monsters, ...(champion && { champion }) }],
  });
  /** Gorgo's 240 and 2,010 of monsters (C4 takes 20, C2 10): the Flinger's 2,250 exactly. */
  const EXACT = { C4: 100, C2: 1 };
  /** Then one C1 (7) more. */
  const OVER = { C4: 100, C2: 1, C1: 1 };

  /** What the server's own replay of `log` gives, as an honest page reports it. */
  const honestBody = (log: unknown): Record<string, string> => {
    const battle = replayAbandonedAttack(
      battleReplayInput({
        flinglog: log,
        session: { attackerid: ATTACKER, attackid: ATTACK_ID, startedat: 0, entryHoused: ENTRY },
        defender: {
          type: defender.type,
          buildingdata: YARD as never,
          buildinghealthdata: {},
          resources: { r1: 5000, r2: 0, r3: 0, r4: 0 },
        },
        attacker: attackerSave,
        tick: battleTick(TICK),
      })!
    );
    return {
      over: "1",
      tick: String(TICK),
      flinglog: JSON.stringify(log),
      damage: String(battle.damage),
      ...(battle.destroyed !== undefined && { destroyed: String(battle.destroyed) }),
      buildinghealthdata: JSON.stringify(battle.buildinghealthdata),
      attackloot: JSON.stringify(battle.attackloot),
    };
  };

  const refusal = (body: Record<string, string>) =>
    baseSave(ctxFor(body), async () => {}).then(
      () => null,
      (err: unknown) => err as { data?: { reason?: string; flings?: unknown } }
    );

  for (const type of ["tribe", "main", "outpost"]) {
    test(`reject: a ${type} attack with a fling over the room is refused before anything is written`, async () => {
      setMode("reject");
      defender.type = type;
      const caught = await refusal(honestBody(flingLog(OVER, GORGO)));

      expect(caught?.data?.reason).toBe("flingOverRoom");
      expect(caught?.data?.flings).toEqual([{ fling: 1, t: 80, used: 2257, room: 2250 }]);
      expect(reports).toEqual([
        "Attack save on base 1234 rejected (reject): fling over Flinger room, 2257 of 2250 in fling 1 [save 9]",
      ]);
      expect(defender.damage).toBe(0);
      expect(defender.buildinghealthdata).toEqual({});
      expect(attackerSave.resources).toEqual({ r1: 100, r2: 100, r3: 100, r4: 100 });
      // The row still carries the attack, for the finaliser to land from its last checkpoint.
      expect(defender.attackid).toBe(ATTACK_ID);
    });
  }

  test("reject: a champion and monsters that fill the room exactly land", async () => {
    setMode("reject");
    await baseSave(ctxFor(honestBody(flingLog(EXACT, GORGO))), async () => {});

    expect(reports).toEqual([]);
    expect(defender.attackid).toBe(0);
  });

  // Owner, 28 Dec 2026: the yard attacked is free as the result is saved, with nothing asked of the attacker.
  for (const type of ["tribe", "main", "outpost"]) {
    test(`the save that ends a ${type} attack frees the yard at once`, async () => {
      defender.type = type;
      defender.attacks = [];
      expect(defender.attackid).toBe(ATTACK_ID);
      await baseSave(ctxFor(honestBody(flingLog(EXACT, GORGO))), async () => {});
      expect(defender.attackid).toBe(0);
    });
  }

  test("reject: a page from before the release, its champion on top of a full Flinger, lands", async () => {
    setMode("reject");
    // 2,250 of monsters and Gorgo on top: what the page before the release sent.
    await baseSave(ctxFor(honestBody(flingLog({ C4: 112, C2: 1 }, GORGO, true))), async () => {});

    expect(reports).toEqual([]);
    expect(defender.attackid).toBe(0);
  });

  test("reject: that older page's log is still refused when its monsters alone are over", async () => {
    setMode("reject");
    const caught = await refusal(honestBody(flingLog({ C4: 113 }, GORGO, true)));

    expect(caught?.data?.reason).toBe("flingOverRoom");
  });

  test("log: an over-full fling is reported once and the server's battle lands", async () => {
    await baseSave(ctxFor(honestBody(flingLog(OVER, GORGO))), async () => {});

    expect(reports).toEqual([
      "Attack save on base 1234 flagged (log): fling over Flinger room, 2257 of 2250 in fling 1 [save 9]",
    ]);
  });

  test("off: nothing is checked", async () => {
    setMode("off");
    await baseSave(ctxFor(honestBody(flingLog(OVER, GORGO))), async () => {});

    expect(reports).toEqual([]);
  });
});

describe("the hatch quest through the save that ends the attack (patch 7.8)", () => {
  const now = () => Math.floor(Date.now() / 1000);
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
  const hatchHave = () => (attackerSave.dailyquests as { daily: { quests: { have: number }[] } }).daily.quests[0].have;

  test("monsters that finish hatching during the attack count once, and no later catch-up counts them again", async () => {
    const { catchUpYard } = await import("../../../services/yard/catchUp.js");
    const { jobQuestEvents } = await import("../../../services/quests/hooks.js");
    // The yard was caught up as the attack began, two minutes ago; a queue of
    // 4 Pokeys (8 s each at academy level 3) all hatch while it runs.
    Object.assign(attackerSave, {
      dailyquests: hatchQuest("C1", 50),
      academy: { C1: { level: 3 } },
      buildingdata: {
        "1": { id: 1, t: 15, l: 6 },
        "2": { id: 2, t: 15, l: 6 },
        "3": { id: 3, t: 15, l: 6 },
        "4": { id: 4, t: 15, l: 6 },
        "9": { id: 9, t: 13, l: 3 },
      },
      savetime: now() - 120,
      monsters: { saved: now() - 120, housed: { C4: 12, C1: 4 }, h: [["", 0, [["C1", 4, 3]]]], hid: [9], hstage: [0], hcc: [] },
    });
    const body = {
      over: "1",
      flinglog: JSON.stringify(LOG),
      monsterupdate: JSON.stringify([{ baseid: HOME, m: { housed: { C1: 4 } } }]),
    };

    await baseSave(ctxFor(body), async () => {});

    // The 12 Cyclops flung, the 4 Pokeys hatched meanwhile kept and counted.
    expect(attackerSave.monsters.housed.C1).toBe(8);
    expect(attackerSave.monsters.housed.C4 ?? 0).toBe(0);
    expect(hatchHave()).toBe(4);
    // The settle moved the production clock, so the owner's next catch-up finds none of them.
    expect(attackerSave.monsters.saved).toBeGreaterThanOrEqual(now() - 1);
    expect(jobQuestEvents(catchUpYard(attackerSave as never, now()))).toEqual({});

    // The same final save sent again lands nothing, so counts nothing.
    await baseSave(ctxFor(body), async () => {}).catch(() => {});
    expect(hatchHave()).toBe(4);
  });

  test("a save that does not end the attack counts none", async () => {
    Object.assign(attackerSave, {
      dailyquests: hatchQuest("C1", 50),
      academy: { C1: { level: 3 } },
      buildingdata: { "1": { id: 1, t: 15, l: 6 }, "9": { id: 9, t: 13, l: 3 } },
      savetime: now() - 120,
      monsters: { saved: now() - 120, housed: { C4: 12 }, h: [["", 0, [["C1", 4, 3]]]], hid: [9], hstage: [0], hcc: [] },
    });

    await baseSave(
      ctxFor({ flinglog: JSON.stringify(LOG), monsterupdate: JSON.stringify([{ baseid: HOME, m: { housed: {} } }]) }),
      async () => {}
    );

    expect(hatchHave()).toBe(0);
  });
});

describe("the dashboard's monster counts through the save (owner, 23 Nov 2026)", () => {
  const body = () => ({ over: "1", tick: "3200", flinglog: JSON.stringify(LOG) });

  test("an attack on a Map Room 2 camp: its tribe and level, each monster at its level, counted once", async () => {
    Object.assign(defender, { wmid: 11, level: 35 });
    attackerSave.mapversion = 2;
    attackerSave.academy = { C4: { level: 4 } };

    await baseSave(ctxFor(body()), async () => {});
    // The same final save sent again lands nothing, and counts nothing.
    await baseSave(ctxFor(body()), async () => {}).catch(() => {});
    await settle();

    expect(usage).toHaveLength(1);
    expect(usage[0]).toMatchObject({
      attackerUserid: ATTACKER,
      attackId: ATTACK_ID,
      mode: "camp",
      arena: "mr2",
      tribe: "kozu",
      campLevel: 35,
      defenderUserid: null,
      repeat: false,
      replayed: true,
      assumed: false,
      monsters: { C4: { f: 12 } },
    });
    expect(usage[0]!.monsters.C4.x).toBeGreaterThanOrEqual(0);
  });

  test("an attack on a player's yard names its owner", async () => {
    Object.assign(defender, { type: "main", attacks: [] });
    attackerSave.mapversion = 2;

    await baseSave(ctxFor(body()), async () => {});
    await settle();

    expect(usage).toHaveLength(1);
    expect(usage[0]).toMatchObject({ mode: "player", arena: "mr2", defenderUserid: DEFENDER_OWNER, baseType: "main", tribe: null });
  });

  test("a save that does not end the attack counts nothing", async () => {
    await baseSave(ctxFor({ flinglog: JSON.stringify(LOG) }), async () => {});
    await settle();
    expect(usage).toHaveLength(0);
  });

  test("a replay past its deadline counts nothing: the finaliser counts it when it lands it", async () => {
    replayTimesOut = true;
    await baseSave(ctxFor(body()), async () => {}).catch(() => {});
    await settle();
    expect(usage).toHaveLength(0);
  });

  test("a count that fails to write costs the landing nothing", async () => {
    usageFails = true;
    const ctx = ctxFor(body());

    await baseSave(ctx, async () => {});
    await settle();

    expect((ctx.body as { error?: unknown }).error).toBe(0);
    expect(defender.attackid).toBe(0);
  });
});
