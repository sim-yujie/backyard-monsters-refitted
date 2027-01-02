import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { repeatVerdict, type SavedPlan } from "../../../game-rules/autoAttack/verdict.js";
import { RULES_VERSION } from "../../defences/rulesVersion.js";
import { isHoldersQuery, repeatHoldersLike } from "../../../testing/repeatHolders.js";

/**
 * Auto-attack (issue #221), run for real — the plan, the checks, the
 * checkpoint, the finaliser's landing and its replay — against an in-memory
 * Redis and stand-in rows. The attack load's minting (`baseModeAttack`) and
 * the range check are stood in for: both have tests of their own.
 */

const SANDBOX = fileURLToPath(new URL("../../../../../web/test/fixtures/baseload-sandbox-yard.json", import.meta.url));
const sandbox = JSON.parse(readFileSync(SANDBOX, "utf8"));

const ATTACKER = 2505;
const CAMP_OWNER = 0;
const BASESAVEID = 88;
const WORLD = "w-1";
const HOME = "1000241207";
const CAMP = "1000241208";
const REPLAY_TIMEOUT_MS = 60_000;
const now = () => Math.floor(Date.now() / 1000);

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
};

/* ── Rows ───────────────────────────────────────────────────────────────── */

const PLAN = {
  v: 1,
  tick: 20_000,
  events: [
    { kind: "fling", t: 480, x: -615, y: 115, r: 300, monsters: { C1: 150 }, champion: { t: 5, l: 3 } },
    { kind: "bomb", t: 800, x: 180, y: -480, id: "pb1" },
    { kind: "retreat", t: 16_000 },
  ],
};

let camp: Record<string, any>;
let userSave: Record<string, any>;
/** The attacker's outposts, as `em.find` serves them. */
let outpostRows: Record<string, any>[];
let planRow: Record<string, any> | null;
/** Transactions run (Smart Repeat attack's moves and their undo). */
let transactions = 0;
const flush = mock(async () => {});
const upsert = mock(async () => {});
const mint = mock(async () => {});
const removeRow = mock((_row: unknown) => {});

/** Repeat attack's starts (`repeatCap.ts`, beta 12), as `bym.repeat_start` holds them. */
let repeatStarts: { id: number; userid: number; at: number }[] = [];
let repeatStartId = 0;
/**
 * The few statements `repeatCap.ts` runs, over {@link repeatStarts}, and Smart
 * Repeat attack's holder query (`HOLDERS_SQL`) over the outposts; other SQL reads nothing.
 */
const execute = async (sql: string, params: unknown[] = []): Promise<unknown[]> => {
  if (isHoldersQuery(sql)) return repeatHoldersLike(outpostRows, params);
  const [a, b] = params.map(Number);
  // Anything else (an alliance's bonuses, say) finds nothing, as it did before this stand-in had `execute`.
  if (!sql.includes("repeat_start")) return [];
  if (sql.trimStart().startsWith("SELECT")) {
    return repeatStarts.filter((row) => row.userid === a && row.at > b).sort((x, y) => x.at - y.at).map((row) => ({ at: String(row.at) }));
  }
  if (sql.trimStart().startsWith("INSERT")) {
    repeatStartId += 1;
    repeatStarts.push({ id: repeatStartId, userid: a, at: b });
    return [{ id: String(repeatStartId) }];
  }
  if (sql.includes("WHERE id = ?")) repeatStarts = repeatStarts.filter((row) => row.id !== a);
  else repeatStarts = repeatStarts.filter((row) => !(row.userid === a && row.at <= b));
  return [];
};

const reset = () => {
  repeatStarts = [];
  store.clear();
  sets.clear();
  flush.mockClear();
  upsert.mockClear();
  mint.mockClear();
  removeRow.mockClear();
  camp = {
    basesaveid: BASESAVEID,
    baseid: CAMP,
    saveuserid: CAMP_OWNER,
    type: "tribe",
    wmid: 11,
    level: 35,
    worldid: WORLD,
    attackid: 0,
    attacks: [],
    protected: 0,
    savetime: now() - 60,
    damage: 12,
    buildingdata: structuredClone(sandbox.buildingdata),
    buildinghealthdata: {},
    resources: { r1: 5_000_000, r2: 5_000_000, r3: 5_000_000, r4: 5_000_000 },
  };
  userSave = {
    basesaveid: 6,
    baseid: HOME,
    type: "main",
    attackid: 0,
    attacks: [],
    worldid: WORLD,
    mapversion: 2,
    // The camp's next-door cell; a level 4 Flinger reaches ten cells.
    homebase: ["241", "207"],
    flinger: 4,
    catapult: 2,
    buildingdata: {},
    outposts: [],
    resources: { r1: 1_000_000, r2: 1_000_000, r3: 5_000_000, r4: 1_000_000 },
    monsters: { housed: { C1: 200 }, space: 400 },
    academy: { C1: { level: 3 } },
    champion: [{ t: 5, l: 5, hp: 62000, status: 0 }],
    siege: null,
  };
  outpostRows = [];
  planRow = { userid: ATTACKER, wmid: 11, level: 35, slot: "last", baseid: "1000240208", plan: PLAN, recorded_at: new Date() };
};
reset();

const user = () => ({ userid: ATTACKER, username: "agenttester", alliance_id: null, save: userSave });

mock.module("../../../server.js", () => ({
  redis: fakeRedis,
  postgres: {
    orm: { em: {} },
    em: {
      findOne: async (entity: { name: string }, where: Record<string, unknown>) => {
        if (entity.name === "User") return where.userid === ATTACKER ? user() : null;
        if (entity.name === "AttackPlanRow") {
          return planRow && where.userid === planRow.userid && where.wmid === planRow.wmid && where.level === planRow.level
            ? planRow
            : null;
        }
        // The attacker's main row, locked with the camp's as the attack lands (audit P1, P2).
        if (where.basesaveid === userSave.basesaveid) return userSave;
        // An outpost, locked as Repeat attack's moves are made (Smart Repeat attack).
        const outpost = outpostRows.find((row) => row.basesaveid === where.basesaveid);
        if (outpost) return outpost;
        return where.basesaveid === BASESAVEID || where.baseid === camp.baseid ? camp : null;
      },
      find: async (_entity: unknown, where: { baseid?: { $in?: string[] } }) =>
        outpostRows.filter((row) => where?.baseid?.$in?.includes(row.baseid)),
      populate: async () => {},
      execute,
      persist: () => {},
      remove: removeRow,
      upsert,
      flush,
      // The transaction an attack lands in (audit P1, P2): the stand-in rows change
      // in place, so there is nothing to commit or roll back.
      begin: async () => {},
      commit: async () => {},
      rollback: async () => {},
      getTransactionContext: () => undefined,
      // Smart Repeat attack's moves: the stand-in rows change in place, so a
      // refused transaction is rolled back by putting back a copy.
      transactional: async (cb: (em: unknown) => Promise<unknown>) => {
        const before = structuredClone({ main: userSave.monsters, outposts: outpostRows.map((row) => row.monsters) });
        const em = (await import("../../../server.js")).postgres.em;
        try {
          return await cb(em);
        } catch (err) {
          userSave.monsters = before.main;
          outpostRows.forEach((row, index) => (row.monsters = before.outposts[index]));
          throw err;
        } finally {
          transactions += 1;
        }
      },
    },
  },
}));

const core = await import("@mikro-orm/core");
mock.module("@mikro-orm/core", () => ({
  ...core,
  // Object.create, not a spread: the static getEntityManager is non-enumerable and the
  // DB tests that run later in the same process need it.
  RequestContext: Object.assign(Object.create(core.RequestContext), {
    create: (_em: unknown, next: () => unknown) => next(),
  }),
}));

mock.module("../../../utils/logger.js", () => ({
  logger: { warn: mock(() => {}), error: mock(() => {}), info: mock(() => {}), debug: mock(() => {}) },
}));

// Bun keeps a module mock for every file that runs after this one, so each
// stand-in below hands over to the real module once this file is done.
let standIn = true;
/** What the stand-in attack load was last asked (Repeat attack's `keepShields`, desk card pvp-war1). */
let lastLoad: { keepShields?: boolean } | null = null;
afterAll(() => {
  standIn = false;
});

// The query makes each a real module no mock replaces; held in a constant so
// the type checker does not try to resolve it.
const REAL = {
  range: "../../maproom/v2/validateRange.ts?real",
  mapSaveData: "../mapSaveData.ts?real",
  load: "../../../controllers/base/load/modes/baseModeAttack.ts?real",
  runner: "../combat/replayRunner.ts?real",
  layouts: "../../maproom/v2/tribeLayouts.ts?real",
};

// Other files leave a stand-in session store behind, so this file puts back
// one that works as the real store does, over whichever Redis `server.js`
// holds at the time (this file's, or a later file's own).
const { attackSessionKey, parseAttackSession, serialiseAttackSession } = await import("../attackSession.js");
const redisNow = async () => (await import("../../../server.js")).redis as unknown as typeof fakeRedis;
mock.module("../attackSessionStore.js", () => ({
  startAttackSession: async (basesaveid: number, session: Parameters<typeof serialiseAttackSession>[0]) => {
    await (await redisNow()).setex(attackSessionKey(basesaveid), 480, serialiseAttackSession(session));
  },
  readAttackSession: async (basesaveid: number) =>
    parseAttackSession(await (await redisNow()).get(attackSessionKey(basesaveid))),
  readAttackSessions: async (basesaveids: readonly number[]) => {
    const redis = await redisNow();
    return Promise.all(basesaveids.map(async (basesaveid) => parseAttackSession(await redis.get(attackSessionKey(basesaveid)))));
  },
  endAttackSession: async (basesaveid: number) => {
    await (await redisNow()).del(attackSessionKey(basesaveid));
  },
}));

const realRange = (await import(REAL.range)) as typeof import("../../maproom/v2/validateRange.js");
let inRange = true;
mock.module("../../maproom/v2/validateRange.js", () => ({
  ...realRange,
  validateRange: async (...args: Parameters<typeof realRange.validateRange>) => {
    if (!standIn) return realRange.validateRange(...args);
    if (!inRange) throw new Error("out of range");
  },
  rangeCheckV2: async (...args: Parameters<typeof realRange.rangeCheckV2>) =>
    standIn
      ? { cell: null, verdict: inRange ? { ok: true } : { ok: false, reason: "out-of-range" } }
      : realRange.rangeCheckV2(...args),
}));

// The camp's fresh layout, which Repeat attack's plan check (beta 9,
// `planCheck.ts`) holds the plan against: open ground unless a test says
// otherwise, since the stand-in plan's fling lands on the sandbox yard's
// walls (`planCheck.test.ts` checks the plans themselves).
const realLayouts = (await import(REAL.layouts)) as typeof import("../../maproom/v2/tribeLayouts.js");
/** The fresh layout's buildings, when a test wants one other than the camp's. */
let freshLayout: Record<string, unknown> | null = null;
mock.module("../../maproom/v2/tribeLayouts.js", () => ({
  ...realLayouts,
  tribeLayoutFor: (...args: Parameters<typeof realLayouts.tribeLayoutFor>) =>
    standIn
      ? {
          from: args[1],
          save: { buildingdata: freshLayout ?? {}, resources: camp.resources },
          saved: false,
        }
      : realLayouts.tribeLayoutFor(...args),
}));

const realMapSaveData = (await import(REAL.mapSaveData)) as typeof import("../mapSaveData.js");
mock.module("../mapSaveData.js", () => ({
  ...realMapSaveData,
  mapSaveData: async (...args: Parameters<typeof realMapSaveData.mapSaveData>) => {
    if (!standIn) return realMapSaveData.mapSaveData(...args);
    const save = args[0] as unknown as Record<string, unknown>;
    return {
      baseid: save.baseid,
      type: save.type,
      buildingdata: save.buildingdata,
      buildinghealthdata: save.buildinghealthdata,
    };
  },
}));

// The attack load's minting, as `baseModeAttack` does it for a camp: the
// attackid on the row, and a session recording what the player houses.
const { isCampInPlay } = await import("../../maproom/campInPlay.js");
const { baseUnderAttackErr } = await import("../../../errors/errors.js");
const realLoad = (await import(REAL.load)) as typeof import("../../../controllers/base/load/modes/baseModeAttack.js");
mock.module("../../../controllers/base/load/modes/baseModeAttack.js", () => ({
  ...realLoad,
  baseModeAttack: async (...args: Parameters<typeof realLoad.baseModeAttack>) => {
    if (!standIn) return realLoad.baseModeAttack(...args);
    // The real load's rule for a camp past its 12 hours: regrown in place,
    // never under someone else's attack (`regrowCamp.ts`, `campInPlay.ts`).
    if (camp.savetime < now() - 12 * 60 * 60 && (await isCampInPlay(BASESAVEID))) throw baseUnderAttackErr();
    lastLoad = args[0];
    await mint();
    if (mintRefuses) throw new Error("the attack load said no");
    // Someone spends putty between the checks and the commit.
    if (spendBeforeCommit) userSave.resources = { ...userSave.resources, r3: 0 };
    // Repeat attack's fee, charged at the commit as the real load does it.
    args[0].beforeCommit?.(userSave as never);
    if (mintFailsAfterCommit) throw new Error("the attack session could not be written");
    camp.attackid = 4242;
    camp.attacks.push({ starttime: now() });
    store.set(
      attackSessionKey(BASESAVEID),
      JSON.stringify({
        attackerid: ATTACKER,
        attackid: 4242,
        startedat: now(),
        entryHoused: { [HOME]: { ...userSave.monsters.housed } },
        defenderResources: camp.resources,
        attackerResources: userSave.resources,
        attackerlevel: 40,
        // Minted under these rules, as `newAttackSession` mints every session now.
        rules: RULES_VERSION,
      })
    );
    return { save: camp, defenderForces: undefined } as never;
  },
}));

const runner = (await import(REAL.runner)) as typeof import("../combat/replayRunner.js");
let slotFree = true;
/** What happens elsewhere while the Repeat waits its turn for a battle worker. */
let whileWaitingForSlot: (() => void | Promise<void>) | null = null;
/** The attack load refuses after the checks (Smart Repeat attack's all-or-nothing). */
let mintRefuses = false;
/** The attack load fails after its commit (the session's write). */
let mintFailsAfterCommit = false;
/** The pool's putty is spent elsewhere after the checks, before the commit. */
let spendBeforeCommit = false;
mock.module("../combat/replayRunner.js", () => ({
  ...runner,
  reserveReplaySlot: async (...args: Parameters<typeof runner.reserveReplaySlot>) => {
    if (!standIn) return runner.reserveReplaySlot(...args);
    await whileWaitingForSlot?.();
    return slotFree ? () => {} : null;
  },
}));

/** The dashboard's monster count rows written (`monsterUsage.ts`). */
const usage: Record<string, any>[] = [];
mock.module("../../stats/monsterUsageStore.js", () => ({
  insertUsageRow: async (row: Record<string, any>) => {
    usage.push(row);
  },
}));

const { runAutoAttack, autoAttackPlanFor, lastAutoAttackReplay, autoAttackLockKey } = await import("./autoAttack.js");
// The route itself (`POST /worldmapv2/autoattack`, `app.routes.ts`), over the real service and the stand-ins above.
const { autoAttack: autoAttackRoute } = await import("../../../controllers/maproom/v2/autoAttack.js");
const { attackCheckpointKey, MAX_CHECKPOINT_TICK } = await import("../attackCheckpoint.js");
const { replayAbandonedAttack } = await import("../combat/abandonedAttack.js");

const { ownYardsInReach } = await import("../../maproom/v2/ownYardsInReach.js");
const { isAttackActive } = await import("../isAttackActive.js");
const { findAttackPlan } = await import("./attackPlanStore.js");
const { savedPlanOf } = await import("./attackPlan.js");
const { catchUpArmyRow } = await import("../../yard/armies.js");
const { countsOf } = await import("../../yard/attackRoster.js");
const { PLAN_COMBAT } = await import("./planCombat.js");

beforeEach(() => {
  reset();
  inRange = true;
  slotFree = true;
  whileWaitingForSlot = null;
  mintRefuses = false;
  mintFailsAfterCommit = false;
  spendBeforeCommit = false;
  transactions = 0;
  freshLayout = null;
});

/** One of the attacker's outposts, at a cell with a Flinger level and housing. */
const addOutpost = (x: number, y: number, flinger: number, housed: Record<string, number>) => {
  const baseid = `1000${x}${y}`;
  userSave.outposts = [...userSave.outposts, [x, y, baseid]];
  outpostRows.push({
    baseid,
    basesaveid: 100 + outpostRows.length,
    saveuserid: ATTACKER,
    type: "outpost",
    worldid: WORLD,
    attackid: 0,
    attacks: [],
    flinger,
    savetime: now(),
    buildingdata: {},
    buildinghealthdata: {},
    monsters: { housed: { ...housed } },
  });
};

/** The refusal's reason, from a `ClientSafeError`. */
const refusal = async (run: Promise<unknown>): Promise<{ reason?: string; missing?: unknown[] } & Record<string, unknown>> => {
  try {
    await run;
  } catch (err) {
    return { ...((err as { data?: object }).data ?? {}), message: (err as Error).message };
  }
  throw new Error("expected a refusal");
};

/** Nothing written: the camp free, the army and the pool as they were. */
const nothingWritten = () => {
  expect(mint).not.toHaveBeenCalled();
  expect(flush).not.toHaveBeenCalled();
  expect(camp.attackid).toBe(0);
  expect(userSave.monsters.housed).toEqual({ C1: 200 });
  expect(userSave.resources).toEqual({ r1: 1_000_000, r2: 1_000_000, r3: 5_000_000, r4: 1_000_000 });
  expect(store.has(autoAttackLockKey(ATTACKER))).toBe(false);
};

describe("runAutoAttack lands the plan", () => {
  test("monsters spent, bomb charged, loot banked, the camp's damage kept, and the result says so", async () => {
    // Room in storage for the loot: no silos is a cap of 10,000, and twigs are
    // empty. Putty: exactly the camp's fee (level 35, 2,000,000), burned to 0.
    userSave.resources = { r1: 0, r2: 1_000_000, r3: 2_000_000, r4: 0 };
    const result = await runAutoAttack(user() as never, CAMP);

    // The attacker: 150 Pokeys spent, the pebble bomb's 100,000 charged, the loot banked.
    expect(userSave.monsters.housed).toEqual({ C1: 50 });
    expect(result.loot.r1).toBeGreaterThan(0);
    expect(userSave.resources.r1).toBe(result.loot.r1);
    // Pebbles stay over the cap after the bomb, so take nothing.
    expect(result.loot.r2).toBe(0);
    expect(userSave.resources.r2).toBe(900_000);
    // The fee burned before the attack: what putty is left is the loot alone.
    expect(result.fee).toBe(2_000_000);
    expect(userSave.resources.r3).toBe(result.loot.r3);
    // The camp lost at least what was banked.
    expect(5_000_000 - camp.resources.r1).toBeGreaterThanOrEqual(result.loot.r1);
    expect(result.flung).toEqual({ C1: 150 });
    expect(result.bombs).toEqual(["pb1"]);
    expect(result.champions).toEqual([{ t: 5, hp: userSave.champion[0].hp }]);

    // The camp: damage added on top of what it had, the attack over.
    expect(result.damageBefore).toBe(12);
    expect(result.damageAfter).toBe(camp.damage);
    expect(camp.damage).toBeGreaterThan(12);
    expect(result.damageAdded).toBe(camp.damage - 12);
    expect(result.conquered).toBe(camp.damage >= 90);
    expect(camp.attackid).toBe(0);
    expect(camp.resources.r1).toBeLessThan(5_000_000);
    expect(camp.attackreport).not.toContain("Left the attack");

    // Nothing left behind: no checkpoint, no session, no lock.
    expect(store.has(attackCheckpointKey(BASESAVEID))).toBe(false);
    expect(store.has(attackSessionKey(BASESAVEID))).toBe(false);
    expect(store.has(autoAttackLockKey(ATTACKER))).toBe(false);
    // An auto-attack never becomes the plan.
    expect(upsert).not.toHaveBeenCalled();

    expect(result.plan).toMatchObject({
      tribe: "Kozu",
      level: 35,
      recordedOn: { baseid: "1000240208", x: 240, y: 208 },
      monsters: { C1: 150 },
      champions: [{ t: 5, l: 5 }],
      bombs: ["pb1"],
      siege: false,
    });
  }, REPLAY_TIMEOUT_MS);

  test("runs when the window showed this plan and fee, and when an older page sends neither (patch 10.1)", async () => {
    const recordedAt = Math.floor(planRow!.recorded_at.getTime() / 1000);
    const shown = await runAutoAttack(user() as never, CAMP, undefined, undefined, { recordedAt, fee: 2_000_000 });
    expect(shown.fee).toBe(2_000_000);
    reset();
    const older = await runAutoAttack(user() as never, CAMP);
    expect(older.fee).toBe(2_000_000);
  });

  test("keeps the battle for Watch: the plan under a fresh seed, retreat included, to where the battle ended", async () => {
    await runAutoAttack(user() as never, CAMP);
    const replay = (await lastAutoAttackReplay(ATTACKER))!;
    expect(replay.baseid).toBe(CAMP);
    // The recorded Retreat at 16,000 ends it, as it ended the hand-played
    // attack; the plan's own end (20,000) no longer does (bug #77).
    expect(replay.tick).toBe(16_000);
    expect(replay.events.map((event) => (event as { kind: string }).kind)).toEqual(["fling", "bomb", "retreat"]);
    // The champion at the level it has now, not the one the plan was played at.
    expect(replay.events[0]).toMatchObject({ champion: { t: 5, l: 5 } });
    // Over the pool the attack was served, before its loot was taken.
    expect(replay.load).toMatchObject({ baseid: CAMP, resources: { r1: 5_000_000, r2: 5_000_000, r3: 5_000_000, r4: 5_000_000 } });
    expect(replay.levels).toEqual({ C1: 3 });
  }, REPLAY_TIMEOUT_MS);

  test("a camp past its 12 hours lands on its own row, which the attack load regrows and nothing deletes (B10-04)", async () => {
    camp.savetime = now() - 13 * 60 * 60;
    const result = await runAutoAttack(user() as never, CAMP);
    expect(removeRow).not.toHaveBeenCalled();
    expect(mint).toHaveBeenCalledTimes(1);
    expect(result.flung).toEqual({ C1: 150 });
  }, REPLAY_TIMEOUT_MS);

  test("the repeat retreats where the hand-played attack did", async () => {
    const result = await runAutoAttack(user() as never, CAMP);
    expect(result.report).toContain("etreat");
  }, REPLAY_TIMEOUT_MS);

  test("a plan that ended early with time left fights on past its end, and Watch ends where the result did (bug #77)", async () => {
    // The hand-played attack ended 10 s in, its army alive and the camp standing.
    planRow!.plan = {
      v: 1,
      tick: 800,
      events: [{ kind: "fling", t: 480, x: -615, y: 115, r: 300, monsters: { C1: 150 }, champion: { t: 5, l: 3 } }],
    };
    // The checkpoint the attack lands from says so, so a later landing (the sweep) fights on too.
    const written: string[] = [];
    const setex = fakeRedis.setex;
    fakeRedis.setex = async (key: string, ttl: number, value: string) => {
      if (key === attackCheckpointKey(BASESAVEID)) written.push(value);
      return setex(key, ttl, value);
    };
    let result;
    try {
      result = await runAutoAttack(user() as never, CAMP);
    } finally {
      fakeRedis.setex = setex;
    }
    expect(written).toHaveLength(1);
    expect(JSON.parse(written[0]!)).toMatchObject({ fightOn: true, tick: MAX_CHECKPOINT_TICK });

    const replay = (await lastAutoAttackReplay(ATTACKER))!;
    // Well past the plan's 800, and no later than the countdown's retreat.
    expect(replay.tick).toBeGreaterThan(800 + 80 * 30);
    expect(replay.tick).toBeLessThanOrEqual((300 + 120) * 80);
    // Watch's tick is where that battle ends, fought on from the plan's
    // drops, not a tick of the plan's.
    const again = replayAbandonedAttack({
      defender: {
        type: "tribe",
        buildingdata: replay.load.buildingdata as never,
        buildinghealthdata: replay.load.buildinghealthdata as never,
        resources: replay.load.resources as never,
      },
      attacker: { academy: userSave.academy, champion: null, siege: null },
      log: { v: 1, seed: replay.seed, events: replay.events as never },
      tick: MAX_CHECKPOINT_TICK,
      declareWar: false,
      left: false,
      fightOn: true,
      // What Watch is handed: the level the attack load served, and its defence.
      ...(typeof replay.load.attackerlevel === "number" && { playerLevel: replay.load.attackerlevel }),
      ...(replay.load.defenderforces !== undefined && { defence: replay.load.defenderforces as never }),
    });
    expect(again.tick).toBe(replay.tick);
    expect(result.damageAdded).toBeGreaterThan(0);
    expect(result.report).not.toContain("etreat");
  }, REPLAY_TIMEOUT_MS);
});

describe("the dashboard's monster counts (owner, 23 Nov 2026)", () => {
  test("a Repeat attack is counted once, with the camps, marked as a Repeat", async () => {
    usage.length = 0;
    userSave.resources = { r1: 0, r2: 1_000_000, r3: 2_000_000, r4: 0 };
    await runAutoAttack(user() as never, CAMP);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(usage).toHaveLength(1);
    expect(usage[0]).toMatchObject({ repeat: true, mode: "camp", arena: "mr2", attackerUserid: ATTACKER, monsters: { C1: { f: 150 } } });
  });
});

describe("runAutoAttack refuses, writing nothing", () => {
  test("a monster short", async () => {
    userSave.monsters.housed = { C1: 149 };
    const refused = await refusal(runAutoAttack(user() as never, CAMP));
    expect(refused.reason).toBe("missing");
    expect(refused.missing).toEqual([{ kind: "monster", id: "C1", need: 150, have: 149 }]);
    expect(userSave.monsters.housed).toEqual({ C1: 149 });
    userSave.monsters.housed = { C1: 200 };
    nothingWritten();
  });

  test("the champion resting or away", async () => {
    userSave.champion = [{ t: 5, l: 5, hp: 0, status: 0 }];
    expect((await refusal(runAutoAttack(user() as never, CAMP))).missing).toEqual([
      { kind: "champion", t: 5, reason: "hurt" },
    ]);
    userSave.champion = [];
    expect((await refusal(runAutoAttack(user() as never, CAMP))).missing).toEqual([
      { kind: "champion", t: 5, reason: "none" },
    ]);
    nothingWritten();
  });

  test("a bomb the pool cannot pay for", async () => {
    userSave.resources = { r1: 1_000_000, r2: 99_999, r3: 5_000_000, r4: 1_000_000 };
    expect((await refusal(runAutoAttack(user() as never, CAMP))).missing).toEqual([
      { kind: "bomb", id: "pb1", reason: "cost" },
    ]);
    userSave.resources = { r1: 1_000_000, r2: 1_000_000, r3: 5_000_000, r4: 1_000_000 };
    nothingWritten();
  });

  test("anything but a Map Room 2 wild camp on the player's world", async () => {
    for (const change of [
      { type: "main", wmid: 0 },
      { type: "outpost", wmid: 0 },
      { type: "tribe", wmid: 5 },
      { type: "inferno", wmid: 11 },
      { worldid: "another-world" },
    ]) {
      reset();
      Object.assign(camp, change);
      expect((await refusal(runAutoAttack(user() as never, CAMP))).reason).toBe("notACamp");
      nothingWritten();
    }
  });

  test("a Map Room 1 tribe", async () => {
    const { MR1_TRIBE_IDS } = await import("../../../game-data/tribes/v1/index.js");
    const tribe = String([...MR1_TRIBE_IDS][0]);
    expect((await refusal(runAutoAttack(user() as never, tribe))).reason).toBe("notACamp");
    nothingWritten();
  });

  test("a player not on Map Room 2", async () => {
    userSave.mapversion = 3;
    expect((await refusal(runAutoAttack(user() as never, CAMP))).reason).toBe("notMapRoom2");
    nothingWritten();
  });

  test("no hand-played attack on that tribe and level yet", async () => {
    planRow = null;
    expect((await refusal(runAutoAttack(user() as never, CAMP))).reason).toBe("noPlan");
    reset();
    camp.level = 36;
    expect((await refusal(runAutoAttack(user() as never, CAMP))).reason).toBe("noPlan");
    nothingWritten();
  });

  test("a plan or fee other than the window showed (patch 10.1): planChanged, nothing spent", async () => {
    const recordedAt = Math.floor(planRow!.recorded_at.getTime() / 1000);
    const changed = await refusal(runAutoAttack(user() as never, CAMP, undefined, undefined, { recordedAt: recordedAt - 60, fee: 2_000_000 }));
    expect(changed.reason).toBe("planChanged");
    expect(changed.message).toBe("Your plan changed — check it again.");
    expect((await refusal(runAutoAttack(user() as never, CAMP, undefined, undefined, { recordedAt, fee: 1_500_000 }))).reason).toBe(
      "planChanged",
    );
    expect(userSave.monsters.housed).toEqual({ C1: 200 });
    expect(userSave.resources.r3).toBe(5_000_000);
    expect(store.has(autoAttackLockKey(ATTACKER))).toBe(false);
    nothingWritten();
  });

  test("one already in progress", async () => {
    store.set(autoAttackLockKey(ATTACKER), "1");
    expect((await refusal(runAutoAttack(user() as never, CAMP))).reason).toBe("inFlight");
    // The lock is the other request's: it stays.
    expect(store.has(autoAttackLockKey(ATTACKER))).toBe(true);
    expect(mint).not.toHaveBeenCalled();
  });

  test("a camp someone else is attacking", async () => {
    camp.attackid = 77;
    camp.attacks = [{ starttime: now() - 10 }];
    expect((await refusal(runAutoAttack(user() as never, CAMP))).message).toContain("under attack");
    expect(mint).not.toHaveBeenCalled();
    expect(camp.attackid).toBe(77);
  });

  test("a camp past its 12 hours that someone is attacking keeps its row", async () => {
    // A camp keeps its template's old `savetime` until an attack's save, and a
    // camp row never lists its attacks, so only the session says it is in play.
    camp.savetime = now() - 13 * 60 * 60;
    camp.attackid = 77;
    store.set(attackSessionKey(BASESAVEID), JSON.stringify({ attackerid: 999, attackid: 77, startedat: now() - 10 }));

    expect((await refusal(runAutoAttack(user() as never, CAMP))).message).toContain("under attack");
    expect(removeRow).not.toHaveBeenCalled();
    expect(mint).not.toHaveBeenCalled();
    expect(camp.attackid).toBe(77);
  });

  test("a camp past its 12 hours that someone starts on while the Repeat waits its turn keeps its row (B10-04)", async () => {
    camp.savetime = now() - 13 * 60 * 60;
    // Free when the Repeat looked; another player's attack starts on it during the wait.
    whileWaitingForSlot = () => {
      camp.attackid = 77;
      store.set(attackSessionKey(BASESAVEID), JSON.stringify({ attackerid: 999, attackid: 77, startedat: now() }));
    };

    expect((await refusal(runAutoAttack(user() as never, CAMP))).message).toContain("under attack");
    expect(removeRow).not.toHaveBeenCalled();
    expect(mint).not.toHaveBeenCalled();
    expect(camp.attackid).toBe(77);
    expect(store.has(attackSessionKey(BASESAVEID))).toBe(true);
  });

  test("out of range: refused in words, by the hand-played attack's range rule", async () => {
    inRange = false;
    const refused = await refusal(runAutoAttack(user() as never, CAMP));
    expect(refused.reason).toBe("outOfRange");
    expect(refused.message).toBe("This camp is out of your Flingers' range.");
    nothingWritten();
  });

  test("a plan whose biggest fling is more than the Flinger holds now, before the fee (patch 10.1)", async () => {
    // The plan flung 150 Pokeys (1,050) with a champion; a level 1 Flinger holds 500.
    userSave.flinger = 1;
    const refused = await refusal(runAutoAttack(user() as never, CAMP));
    expect(refused.reason).toBe("flingRoom");
    expect(refused.room).toBe(500);
    expect(refused.biggest).toBeGreaterThan(1050);
    expect(refused.message).toBe(
      "This plan flings more than your Flinger holds. Attack a fresh camp once by hand to record a new plan."
    );
    nothingWritten();
  });

  test("no replay worker free", async () => {
    slotFree = false;
    const refused = await refusal(runAutoAttack(user() as never, CAMP));
    expect(refused.reason).toBe("busy");
    nothingWritten();
  });
});

describe("autoAttackPlanFor", () => {
  test("says what would be repeated and what is missing, writing nothing", async () => {
    userSave.monsters.housed = { C1: 100 };
    const answer = await autoAttackPlanFor(user() as never, CAMP);
    expect(answer.plan).toMatchObject({ tribe: "Kozu", level: 35, monsters: { C1: 150 }, bombs: ["pb1"] });
    expect(answer.missing).toEqual([{ kind: "monster", id: "C1", need: 150, have: 100 }]);
    expect(answer).toMatchObject({ outOfRange: false, underAttack: false, damage: 12 });
    expect(flush).not.toHaveBeenCalled();
    expect(mint).not.toHaveBeenCalled();
  });

  test("monsters in an outpost whose own Flinger cannot reach the camp are not flung from there (Repeat attack, 15 Nov)", async () => {
    userSave.monsters.housed = {};
    // In the sweep box, three cells from the camp; a level 2 outpost Flinger reaches two.
    addOutpost(244, 208, 2, { C1: 200 });
    // The main yard in range has no Monster Housing, so they cannot move in either.
    const answer = await autoAttackPlanFor(user() as never, CAMP);
    expect(answer.missing).toEqual([]);
    expect(answer.moves).toEqual([]);
    // (A yard with no Monster Housing at all is not listed.)
    expect(answer.noRoom).toEqual({ need: 1_500, free: [] });

    const refused = await refusal(runAutoAttack(user() as never, CAMP));
    expect(refused.reason).toBe("noRoom");
    expect(mint).not.toHaveBeenCalled();
    expect(outpostRows[0]!.monsters.housed).toEqual({ C1: 200 });
  });

  test("monsters in an outpost that reaches the camp count", async () => {
    userSave.monsters.housed = {};
    addOutpost(242, 208, 2, { C1: 200 });
    expect((await autoAttackPlanFor(user() as never, CAMP)).missing).toEqual([]);
  });

  test("the main yard's monsters do not count when only an outpost reaches the camp", async () => {
    // A level 1 main Flinger reaches four cells; the camp is eleven away.
    userSave.homebase = ["230", "208"];
    userSave.flinger = 1;
    addOutpost(242, 208, 2, { C1: 100 });
    const answer = await autoAttackPlanFor(user() as never, CAMP);
    // The other 50 would have to move in from the main yard, and the outpost has no housing.
    expect(answer.missing).toEqual([]);
    expect(answer.noRoom).toEqual({ need: 500, free: [] });
  });

  test("a camp no Flinger reaches says so, so Repeat attack is refused", async () => {
    inRange = false;
    const answer = await autoAttackPlanFor(user() as never, CAMP);
    expect(answer.plan).not.toBeNull();
    expect(answer.outOfRange).toBe(true);
  });

  test("a plan over the room the Flinger has now is refused in the plan check, with the numbers (patch 10.1)", async () => {
    userSave.flinger = 2;
    const answer = await autoAttackPlanFor(user() as never, CAMP);
    expect(answer.overRoom).toMatchObject({ room: 1000 });
    expect(answer.overRoom!.biggest).toBeGreaterThan(1050);
    expect(flush).not.toHaveBeenCalled();
    expect(mint).not.toHaveBeenCalled();
    // A level 4 Flinger's 2,250 holds it.
    userSave.flinger = 4;
    expect((await autoAttackPlanFor(user() as never, CAMP)).overRoom).toBeNull();
  });

  test("no plan for the camp's tribe and level", async () => {
    planRow = null;
    expect(await autoAttackPlanFor(user() as never, CAMP)).toMatchObject({ plan: null, missing: [] });
  });

  test("a regenerated camp reads as undamaged", async () => {
    camp.savetime = now() - 13 * 60 * 60;
    expect((await autoAttackPlanFor(user() as never, CAMP)).damage).toBe(0);
  });
});

/* ── Whether an attack would save a Repeat plan (patch 8.3, owner's B) ───── */

describe("autoAttackPlanFor says whether the camp is fresh", () => {
  test("a camp with no damaged building is fresh, plan or no plan", async () => {
    camp.damage = 0;
    camp.buildinghealthdata = {};
    expect((await autoAttackPlanFor(user() as never, CAMP)).fresh).toBe(true);
    planRow = null;
    expect(await autoAttackPlanFor(user() as never, CAMP)).toMatchObject({ plan: null, fresh: true });
  });

  test("a damaged camp is not fresh", async () => {
    planRow = null;
    camp.damage = 12;
    camp.buildinghealthdata = { "0": 120_000, "3": 40_000 };
    expect(await autoAttackPlanFor(user() as never, CAMP)).toMatchObject({ damage: 12, fresh: false });
  });

  test("a camp scratched below 1% reads 0% but is not fresh", async () => {
    planRow = null;
    camp.damage = 0;
    camp.buildinghealthdata = { "0": 360_000 };
    expect(await autoAttackPlanFor(user() as never, CAMP)).toMatchObject({ damage: 0, fresh: false });
  });

  test("a camp past its 12 hours has regrown, so it is fresh again", async () => {
    planRow = null;
    camp.damage = 40;
    camp.buildinghealthdata = { "0": 120_000 };
    camp.savetime = now() - 13 * 60 * 60;
    expect(await autoAttackPlanFor(user() as never, CAMP)).toMatchObject({ damage: 0, fresh: true });
  });

  test("a camp nobody has attacked yet has no row, and is fresh", async () => {
    planRow = null;
    // Known by its id alone: this world's id for the camp's cell, with no row behind it.
    const { generateBaseId } = await import("../../../utils/generateBaseId.js");
    const unattacked = generateBaseId(WORLD, 241, 208);
    expect(await autoAttackPlanFor(user() as never, unattacked)).toMatchObject({ plan: null, damage: 0, fresh: true });
  });
});

/* ── Smart Repeat attack (owner, 16 Nov 2026) ──────────────────────────── */

/** Monster Housing at level 6 (540 each), so a yard can take monsters in. */
const housing = (count: number) =>
  Object.fromEntries(Array.from({ length: count }, (_, index) => [`h${index}`, { id: `h${index}`, t: 15, l: 6 }]));

describe("Smart Repeat attack: moves into the yards in range", () => {
  /** The main yard reaches the camp and has room; an outpost out of reach holds the rest. */
  const split = () => {
    userSave.buildingdata = housing(3);
    userSave.monsters.housed = { C1: 60 };
    addOutpost(244, 208, 2, { C1: 200 });
  };
  const FAR = "1000244208";

  test("the plan answer lists the moves, their key and where each yard sits", async () => {
    split();
    const answer = await autoAttackPlanFor(user() as never, CAMP);
    expect(answer.missing).toEqual([]);
    expect(answer.noRoom).toBeNull();
    expect(answer.moves).toEqual([{ from: FAR, to: HOME, monsters: { C1: 90 } }]);
    expect(answer.movesKey).toBe(`${FAR}>${HOME}:C1=90`);
    expect(answer.yards).toEqual({ [FAR]: { main: false, x: 244, y: 208 }, [HOME]: { main: true, x: 241, y: 207 } });
    expect(transactions).toBe(0);
  });

  test("yards in range that hold the army: no moves, as before", async () => {
    const answer = await autoAttackPlanFor(user() as never, CAMP);
    expect(answer).toMatchObject({ missing: [], moves: [], movesKey: null, noRoom: null });
  });

  test("Move and attack: the moves are made, then the attack spends from the yard in range", async () => {
    split();
    const result = await runAutoAttack(user() as never, CAMP, `${FAR}>${HOME}:C1=90`);
    expect(mint).toHaveBeenCalledTimes(1);
    expect(result.moved).toEqual([{ from: FAR, to: HOME, monsters: { C1: 90 } }]);
    expect(result.yards[FAR]).toEqual({ main: false, x: 244, y: 208 });
    // The outpost gave 90; the main yard had 60 + 90 and flung 150.
    expect(outpostRows[0]!.monsters.housed).toEqual({ C1: 110 });
    expect(userSave.monsters.housed.C1 ?? 0).toBe(0);
    expect(result.flung).toEqual({ C1: 150 });
  });

  /**
   * Every lock and read of an outpost row while `run` runs: each `em.find`
   * (how many base ids it asked for, under a lock or not, its order) and each
   * outpost row `em.findOne` hands back.
   */
  const watchingReads = async <T,>(run: () => Promise<T>) => {
    const outpostIds = new Set(outpostRows.map((row) => row.basesaveid));
    const em = (await import("../../../server.js")).postgres.em as any;
    const { find, findOne } = em;
    const rowReads: number[] = [];
    const finds: { asked: string[]; locked: boolean; rows: number; orderBy?: unknown }[] = [];
    em.findOne = async (entity: unknown, where: any, options?: any) => {
      if (outpostIds.has(where?.basesaveid)) rowReads.push(where.basesaveid);
      return findOne(entity, where, options);
    };
    em.find = async (entity: unknown, where: any, options?: any) => {
      const rows = await find(entity, where, options);
      finds.push({
        asked: [...(where?.baseid?.$in ?? [])],
        locked: options?.lockMode !== undefined,
        rows: rows.length,
        ...(options?.orderBy && { orderBy: options.orderBy }),
      });
      return rows;
    };
    try {
      return { result: await run(), rowReads, finds, locks: () => finds.filter((one) => one.locked) };
    } finally {
      em.find = find;
      em.findOne = findOne;
    }
  };

  test("many outposts: the moves lock and read only the yards they name (fix B, 17 Dec 2026)", async () => {
    split();
    // A big empire: 400 more outposts, none in reach; every tenth holds a few Pokey the plan could use.
    for (let index = 0; index < 400; index++) addOutpost(100 + (index % 40), 150 + Math.floor(index / 40), 1, index % 10 ? {} : { C1: 5 });
    const watched = await watchingReads(() => runAutoAttack(user() as never, CAMP, `${FAR}>${HOME}:C1=90`));
    expect(watched.result.moved).toEqual([{ from: FAR, to: HOME, monsters: { C1: 90 } }]);
    // One locking query, for the one outpost the moves name, in save-id order; the main yard is locked on its own, after it.
    expect(watched.locks()).toEqual([{ asked: [FAR], locked: true, rows: 1, orderBy: { basesaveid: "asc" } }]);
    // It is older than the main yard, so it is locked before it.
    expect(watched.rowReads).toEqual([outpostRows[0]!.basesaveid]);
    expect(outpostRows[0]!.monsters.housed).toEqual({ C1: 110 });
  });

  test("many outposts: the undo locks and reads only the yards the moves named", async () => {
    split();
    for (let index = 0; index < 400; index++) addOutpost(100 + (index % 40), 150 + Math.floor(index / 40), 1, {});
    mintRefuses = true;
    const watched = await watchingReads(() => refusal(runAutoAttack(user() as never, CAMP, `${FAR}>${HOME}:C1=90`)));
    expect(watched.result.message).toBe("the attack load said no");
    // The moves, then their undo: each locks the one outpost named.
    expect(watched.locks()).toEqual([
      { asked: [FAR], locked: true, rows: 1, orderBy: { basesaveid: "asc" } },
      { asked: [FAR], locked: true, rows: 1, orderBy: { basesaveid: "asc" } },
    ]);
    expect(outpostRows[0]!.monsters.housed).toEqual({ C1: 200 });
    expect(userSave.monsters.housed).toEqual({ C1: 60 });
  });

  test("never moves without the player's say-so: no key, or another key, is refused and nothing moves", async () => {
    split();
    for (const key of [undefined, `${FAR}>${HOME}:C1=80`, "anything"]) {
      const refused = await refusal(runAutoAttack(user() as never, CAMP, key));
      expect(refused.reason).toBe("movesChanged");
    }
    expect(transactions).toBe(0);
    expect(mint).not.toHaveBeenCalled();
    expect(outpostRows[0]!.monsters.housed).toEqual({ C1: 200 });
    expect(userSave.monsters.housed).toEqual({ C1: 60 });
  });

  test("the yards changed since the prompt: the server's own plan wins and nothing moves", async () => {
    split();
    const key = (await autoAttackPlanFor(user() as never, CAMP)).movesKey!;
    // A monster hatched in range since: the plan now moves 89, not 90.
    userSave.monsters.housed = { C1: 61 };
    const refused = await refusal(runAutoAttack(user() as never, CAMP, key));
    expect(refused.reason).toBe("movesChanged");
    expect(outpostRows[0]!.monsters.housed).toEqual({ C1: 200 });
    expect(mint).not.toHaveBeenCalled();
  });

  /**
   * The Repeat passed its checks with the agreed moves; `change` happens while
   * it waits in the battle line, before the moves are made (fix B, 17 Dec 2026).
   */
  const changedInLine = async (change: () => void) => {
    split();
    whileWaitingForSlot = change;
    return refusal(runAutoAttack(user() as never, CAMP, `${FAR}>${HOME}:C1=90`));
  };
  const nothingMoved = () => {
    expect(mint).not.toHaveBeenCalled();
    expect(userSave.resources.r3).toBe(5_000_000);
    expect(store.has(autoAttackLockKey(ATTACKER))).toBe(false);
  };

  describe("an agreed move no longer possible by the time it is made: movesChanged, nothing moves", () => {
    test("the monsters left the outpost", async () => {
      const refused = await changedInLine(() => {
        outpostRows[0]!.monsters.housed = { C1: 50 };
      });
      expect(refused).toMatchObject({ reason: "movesChanged", rule: "holdings" });
      nothingMoved();
      expect(outpostRows[0]!.monsters.housed).toEqual({ C1: 50 });
      expect(userSave.monsters.housed).toEqual({ C1: 60 });
    });

    test("the yard it goes to has no room left", async () => {
      const refused = await changedInLine(() => {
        userSave.buildingdata = housing(1);
      });
      expect(refused).toMatchObject({ reason: "movesChanged", rule: "capacity" });
      nothingMoved();
      expect(outpostRows[0]!.monsters.housed).toEqual({ C1: 200 });
    });

    test("an attack started on a yard it names", async () => {
      const refused = await changedInLine(() => {
        outpostRows[0]!.attackid = 9;
        outpostRows[0]!.attacks = [{ starttime: now() }];
      });
      expect(refused).toMatchObject({ reason: "movesChanged", rule: "underAttack", baseid: FAR });
      nothingMoved();
      expect(outpostRows[0]!.monsters.housed).toEqual({ C1: 200 });
    });

    test("an attack session is open on a yard it names", async () => {
      const refused = await changedInLine(() => {
        store.set(attackSessionKey(outpostRows[0]!.basesaveid), JSON.stringify({ attackerid: 7, attackid: 1, startedat: now() }));
      });
      expect(refused).toMatchObject({ reason: "movesChanged", rule: "underAttack", baseid: FAR });
      nothingMoved();
    });

    test("the outpost is no longer the player's", async () => {
      const refused = await changedInLine(() => {
        userSave.outposts = [];
      });
      expect(refused).toMatchObject({ reason: "movesChanged", rule: "notYours", baseid: FAR });
      nothingMoved();
      expect(outpostRows[0]!.monsters.housed).toEqual({ C1: 200 });
    });

    test("the outpost's row is no longer an outpost of the player's world", async () => {
      const refused = await changedInLine(() => {
        outpostRows[0]!.worldid = "w-2";
      });
      expect(refused).toMatchObject({ reason: "movesChanged", rule: "notYours", baseid: FAR });
      nothingMoved();
    });
  });

  test("a better plan appeared since the prompt: the agreed moves are still made (fix B, 17 Dec 2026)", async () => {
    split();
    // A Pokey hatched in range while the Repeat waited: the planner would now move 89, the player agreed to 90.
    whileWaitingForSlot = () => {
      userSave.monsters.housed = { C1: 61 };
    };
    const result = await runAutoAttack(user() as never, CAMP, `${FAR}>${HOME}:C1=90`);
    expect(result.moved).toEqual([{ from: FAR, to: HOME, monsters: { C1: 90 } }]);
    expect(outpostRows[0]!.monsters.housed).toEqual({ C1: 110 });
    // 61 + 90, of which the plan flung 150.
    expect(userSave.monsters.housed.C1).toBe(1);
    expect(mint).toHaveBeenCalledTimes(1);
  });

  test("the Auto-attack log line says where the time went, step by step, in whole milliseconds", async () => {
    split();
    const { logger } = await import("../../../utils/logger.js");
    const info = logger.info as unknown as ReturnType<typeof mock>;
    info.mockClear();
    await runAutoAttack(user() as never, CAMP, `${FAR}>${HOME}:C1=90`);
    const line = info.mock.calls.find((call) => (call[1] as { event?: string })?.event === "auto-attack");
    const ms = (line![1] as { ms: Record<string, number> }).ms;
    expect(Object.keys(ms).sort()).toEqual(["check", "gate", "land", "moves", "prep", "start", "total"]);
    for (const value of Object.values(ms)) expect(Number.isInteger(value) && value >= 0).toBe(true);
    const steps = ms.prep! + ms.gate! + ms.check! + ms.moves! + ms.start! + ms.land!;
    expect(ms.total).toBeGreaterThanOrEqual(steps - 6);
  });

  test("all or nothing: the attack load refuses after the moves, and they go back", async () => {
    split();
    mintRefuses = true;
    const refused = await refusal(runAutoAttack(user() as never, CAMP, `${FAR}>${HOME}:C1=90`));
    expect(refused.message).toBe("the attack load said no");
    // The moves and their undo: two transactions, and every monster where it was.
    expect(transactions).toBe(2);
    expect(outpostRows[0]!.monsters.housed).toEqual({ C1: 200 });
    expect(userSave.monsters.housed).toEqual({ C1: 60 });
    expect(store.has(autoAttackLockKey(ATTACKER))).toBe(false);
  });

  test("no replay worker free: refused before anything moves", async () => {
    split();
    slotFree = false;
    const refused = await refusal(runAutoAttack(user() as never, CAMP, `${FAR}>${HOME}:C1=90`));
    expect(refused.reason).toBe("busy");
    expect(transactions).toBe(0);
    expect(outpostRows[0]!.monsters.housed).toEqual({ C1: 200 });
  });

  test("not gatherable from every yard: each short type, nothing moves", async () => {
    userSave.buildingdata = housing(3);
    userSave.monsters.housed = { C1: 60 };
    addOutpost(244, 208, 2, { C1: 50 });
    const answer = await autoAttackPlanFor(user() as never, CAMP);
    expect(answer.missing).toEqual([{ kind: "monster", id: "C1", need: 150, have: 110 }]);
    expect(answer.moves).toEqual([]);
    const refused = await refusal(runAutoAttack(user() as never, CAMP, "x"));
    expect(refused.reason).toBe("missing");
    expect(transactions).toBe(0);
  });

  test("not enough housing in range: its own refusal, with the room each yard has", async () => {
    userSave.buildingdata = housing(1);
    userSave.monsters.housed = { C1: 50 };
    addOutpost(244, 208, 2, { C1: 200 });
    const answer = await autoAttackPlanFor(user() as never, CAMP);
    expect(answer.missing).toEqual([]);
    // 100 Pokey take 1,000; the main yard houses 500 of its 540 already.
    expect(answer.noRoom).toEqual({ need: 1_000, free: [{ baseid: HOME, free: 40 }] });
    const refused = await refusal(runAutoAttack(user() as never, CAMP));
    expect(refused).toMatchObject({ reason: "noRoom", noRoom: answer.noRoom });
    expect(transactions).toBe(0);
  });

  /**
   * An outpost next to the camp whose two Housing were still building at its
   * last write, and a third mid-upgrade from level 5 (450) to 6 (540)
   * (patch, 24 Nov 2026): the main yard has 40 free, so the 100 Pokey
   * (1,000) only fit once the finished Housing counts.
   */
  const closedOutpost = (secondsSinceWrite: number) => {
    userSave.buildingdata = housing(1);
    userSave.monsters.housed = { C1: 50 };
    addOutpost(244, 208, 2, { C1: 200 });
    addOutpost(242, 208, 2, {});
    const near = outpostRows[1]!;
    near.savetime = now() - secondsSinceWrite;
    near.buildingdata = {
      h0: { id: "h0", t: 15, l: 1, cB: 1800, prefab: 6 },
      h1: { id: "h1", t: 15, l: 5, cU: 1800 },
      h2: { id: "h2", t: 15, l: 1, cB: 1800, prefab: 6 },
    };
    return near;
  };
  const NEAR = "1000242208";

  test("Housing that finished on a closed outpost counts: the moves go there and are made", async () => {
    const near = closedOutpost(3600);
    const stored = structuredClone(near.buildingdata);
    const answer = await autoAttackPlanFor(user() as never, CAMP);
    expect(answer.noRoom).toBeNull();
    expect(answer.moves).toEqual([{ from: FAR, to: NEAR, monsters: { C1: 100 } }]);
    // Counting it writes nothing on the outpost.
    expect(near.buildingdata).toEqual(stored);

    const result = await runAutoAttack(user() as never, CAMP, answer.movesKey!);
    expect(result.moved).toEqual(answer.moves);
    expect(mint).toHaveBeenCalledTimes(1);
  });

  test("Housing still building on an outpost does not count: no room in range", async () => {
    closedOutpost(60);
    const answer = await autoAttackPlanFor(user() as never, CAMP);
    // Only the upgrading Housing counts, at its old level (450).
    expect(answer.noRoom).toEqual({
      need: 1_000,
      free: expect.arrayContaining([
        { baseid: HOME, free: 40 },
        { baseid: NEAR, free: 450 },
      ]),
    });
    expect(answer.moves).toEqual([]);
  });

  /**
   * A resource-paid Regular Starter Kit on an outpost next to the camp, not
   * opened since (patch, 24 Nov 2026). The main yard (1,280) holds 50 Pokey
   * and has 780 free; the 100 more (1,000) fit only with the kit's Housing
   * (a level 2 prefab, 260).
   */
  const kittedOutpost = async (ago: (kitSeconds: number, housingSeconds: number) => number) => {
    const { kitBuildings, starterKit } = await import("../../yard/starterKit.js");
    const { buildingdata, seconds } = kitBuildings(starterKit(1)!, "resources", {});
    const housingSeconds = Number(Object.values(buildingdata).find((building) => Number(building.t) === 15)!.cB);
    userSave.buildingdata = { ...housing(2), h9: { id: "h9", t: 15, l: 1 } };
    userSave.monsters.housed = { C1: 50 };
    addOutpost(244, 208, 2, { C1: 200 });
    addOutpost(242, 208, 2, {});
    const near = outpostRows[1]!;
    near.savetime = now() - ago(seconds, housingSeconds);
    near.buildingdata = buildingdata;
    return near;
  };

  test("a Starter Kit past its last prefab's finish counts on the unopened outpost: moves are made", async () => {
    const near = await kittedOutpost((kitSeconds) => kitSeconds + 60);
    const answer = await autoAttackPlanFor(user() as never, CAMP);
    expect(answer.noRoom).toBeNull();
    const moved = answer.moves.reduce((sum, move) => sum + (move.monsters.C1 ?? 0), 0);
    expect(moved).toBe(100);
    expect(answer.moves.some((move) => move.to === NEAR)).toBe(true);
    const result = await runAutoAttack(user() as never, CAMP, answer.movesKey!);
    expect(result.moved).toEqual(answer.moves);
    // The far outpost gave the 100.
    expect(outpostRows[0]!.monsters.housed).toEqual({ C1: 100 });
    expect(near.savetime).toBeLessThan(now() - 60);
  });

  test("a Starter Kit whose Housing is still building does not count: no room in range", async () => {
    await kittedOutpost((_kitSeconds, housingSeconds) => housingSeconds - 60);
    const answer = await autoAttackPlanFor(user() as never, CAMP);
    expect(answer.noRoom).toMatchObject({ need: 1_000 });
    expect(answer.moves).toEqual([]);
  });

  test("a champion in the plan never moves; a champion not ready refuses before any move", async () => {
    split();
    expect(JSON.stringify((await autoAttackPlanFor(user() as never, CAMP)).moves)).not.toContain('"t"');
    userSave.champion = [{ t: 5, l: 5, hp: 62000, status: 1 }];
    // Refused anyway, so no moves are offered.
    expect(await autoAttackPlanFor(user() as never, CAMP)).toMatchObject({ moves: [], movesKey: null });
    const refused = await refusal(runAutoAttack(user() as never, CAMP, `${FAR}>${HOME}:C1=90`));
    expect(refused.reason).toBe("missing");
    expect(refused.missing).toEqual([{ kind: "champion", t: 5, reason: "away" }]);
    expect(transactions).toBe(0);
    expect(outpostRows[0]!.monsters.housed).toEqual({ C1: 200 });
  });

  test("an outpost under attack sends nothing", async () => {
    split();
    outpostRows[0]!.attackid = 9;
    outpostRows[0]!.attacks = [{ starttime: now() }];
    const answer = await autoAttackPlanFor(user() as never, CAMP);
    expect(answer.missing).toEqual([{ kind: "monster", id: "C1", need: 150, have: 60 }]);
    expect(answer.moves).toEqual([]);
  });
});

describe("POST /worldmapv2/autoattack with moves (Smart Repeat attack, the route)", () => {
  const FAR = "1000244208";
  const KEY = `${FAR}>${HOME}:C1=90`;
  const split = () => {
    userSave.buildingdata = housing(3);
    userSave.monsters.housed = { C1: 60 };
    addOutpost(244, 208, 2, { C1: 200 });
  };
  /** Calls the controller as the router does, with the body the web client posts. */
  const post = async (body: Record<string, unknown>, meetsDiscordAgeCheck = true) => {
    const ctx = {
      request: { body: { rules: RULES_VERSION, ...body } },
      authUser: user(),
      meetsDiscordAgeCheck,
      status: 0,
      body: undefined as unknown,
    };
    await autoAttackRoute(ctx as never, async () => {});
    return ctx;
  };
  const refusalOf = async (body: Record<string, unknown>) => {
    try {
      await post(body);
    } catch (err) {
      return { ...((err as { data?: object }).data ?? {}), message: (err as Error).message } as Record<string, unknown>;
    }
    throw new Error("expected a refusal");
  };

  test("a page with older battle rules, or none, is refused with New version before anything moves (23 Nov 2026)", async () => {
    split();
    for (const rules of ["0ba3fde8701104af", undefined]) {
      expect(await refusalOf({ baseid: FAR, moves: KEY, rules })).toMatchObject({ reason: "newVersion" });
    }
    expect(userSave.monsters.housed).toEqual({ C1: 60 });
    expect(outpostRows[0]!.monsters.housed).toEqual({ C1: 200 });
  });

  test("the key of the moves shown: the moves are made and the attack lands", async () => {
    split();
    const ctx = await post({ baseid: CAMP, moves: KEY });
    expect(ctx.status).toBe(200);
    expect(ctx.body).toMatchObject({ error: 0, moved: [{ from: FAR, to: HOME, monsters: { C1: 90 } }], flung: { C1: 150 } });
    expect(outpostRows[0]!.monsters.housed).toEqual({ C1: 110 });
  });

  test("no key or another key: movesChanged, nothing moved, nothing minted", async () => {
    split();
    expect((await refusalOf({ baseid: CAMP })).reason).toBe("movesChanged");
    expect((await refusalOf({ baseid: CAMP, moves: `${FAR}>${HOME}:C1=91` })).reason).toBe("movesChanged");
    expect(transactions).toBe(0);
    expect(mint).not.toHaveBeenCalled();
    expect(outpostRows[0]!.monsters.housed).toEqual({ C1: 200 });
  });

  test("all or nothing: the attack load refuses after the moves, and the route leaves every yard as it was", async () => {
    split();
    mintRefuses = true;
    expect((await refusalOf({ baseid: CAMP, moves: KEY })).message).toBe("the attack load said no");
    expect(transactions).toBe(2);
    expect(outpostRows[0]!.monsters.housed).toEqual({ C1: 200 });
    expect(userSave.monsters.housed).toEqual({ C1: 60 });
  });

  test("a key that is not a string, or too long, is refused before anything runs", async () => {
    split();
    for (const moves of [42, "x".repeat(4_001)]) {
      await expect(post({ baseid: CAMP, moves })).rejects.toThrow();
    }
    expect(transactions).toBe(0);
    expect(mint).not.toHaveBeenCalled();
  });

  test("the Discord age rule still applies", async () => {
    split();
    await expect(post({ baseid: CAMP, moves: KEY }, false)).rejects.toThrow(/discord/i);
    expect(transactions).toBe(0);
  });
});

describe("Repeat attack's putty fee (owner, 20 Nov 2026)", () => {
  // The camp is level 35: 2,000,000 putty.
  const FEE = 2_000_000;
  /** A plan that flings one Pokey: the camp stands, the attack is lost. */
  const LOST_PLAN = { v: 1, tick: 2_000, events: [{ kind: "fling", t: 480, x: -615, y: 115, r: 300, monsters: { C1: 1 } }] };
  /** The plan with a putty shot (100,000) instead of the pebble one; a level 3 Catapult fires it. */
  const puttyPlan = () => ({
    ...PLAN,
    events: PLAN.events.map((event) => (event.kind === "bomb" ? { ...event, id: "pu1" } : event)),
  });

  test("the plan answer carries the fee by the camp's level, and is short when the pool cannot pay it", async () => {
    expect((await autoAttackPlanFor(user() as never, CAMP)).fee).toBe(FEE);
    expect((await autoAttackPlanFor(user() as never, CAMP)).missing).toEqual([]);

    userSave.resources.r3 = FEE - 1;
    const answer = await autoAttackPlanFor(user() as never, CAMP);
    expect(answer.missing).toEqual([{ kind: "fee", need: FEE, have: FEE - 1 }]);
    expect(flush).not.toHaveBeenCalled();

    // A camp of another band: level 29 is 1,000,000.
    camp.level = 29;
    planRow!.level = 29;
    expect((await autoAttackPlanFor(user() as never, CAMP)).fee).toBe(1_000_000);
  });

  test("short of putty: refused before anything is written, the pool untouched", async () => {
    userSave.resources.r3 = FEE - 1;
    const refused = await refusal(runAutoAttack(user() as never, CAMP));
    expect(refused.reason).toBe("missing");
    expect(refused.missing).toEqual([{ kind: "fee", need: FEE, have: FEE - 1 }]);
    expect(mint).not.toHaveBeenCalled();
    expect(flush).not.toHaveBeenCalled();
    expect(camp.attackid).toBe(0);
    expect(userSave.resources.r3).toBe(FEE - 1);
    expect(userSave.monsters.housed).toEqual({ C1: 200 });
  });

  test("the fee and the Catapult's putty shots come out of one purse", async () => {
    userSave.catapult = 3;
    planRow!.plan = puttyPlan();
    userSave.resources.r3 = FEE + 100_000 - 1;
    // One line for the putty, not the fee and the shot apart.
    expect((await autoAttackPlanFor(user() as never, CAMP)).missing).toEqual([
      { kind: "fee", need: FEE + 100_000, have: FEE + 100_000 - 1 },
    ]);
    expect((await refusal(runAutoAttack(user() as never, CAMP))).missing).toEqual([
      { kind: "fee", need: FEE + 100_000, have: FEE + 100_000 - 1 },
    ]);
    expect(camp.attackid).toBe(0);
    expect(userSave.resources.r3).toBe(FEE + 100_000 - 1);

    // Enough for both: the fee goes before the attack, the shot as it is fired.
    userSave.resources = { r1: 0, r2: 0, r3: FEE + 100_000, r4: 0 };
    const result = await runAutoAttack(user() as never, CAMP);
    expect(result.bombs).toEqual(["pu1"]);
    expect(userSave.resources.r3).toBe(result.loot.r3);
  }, REPLAY_TIMEOUT_MS);

  test("a lost attack: the fee is gone all the same", async () => {
    planRow!.plan = LOST_PLAN;
    userSave.resources = { r1: 0, r2: 0, r3: 10_000_000, r4: 0 };
    const result = await runAutoAttack(user() as never, CAMP);
    expect(result.destroyed).toBe(0);
    expect(result.fee).toBe(FEE);
    expect(userSave.resources.r3).toBe(10_000_000 - FEE + result.loot.r3);
    expect(userSave.monsters.housed).toEqual({ C1: 199 });
  }, REPLAY_TIMEOUT_MS);

  test("putty spent between the checks and the commit: refused at the commit, nothing charged", async () => {
    spendBeforeCommit = true;
    const refused = await refusal(runAutoAttack(user() as never, CAMP));
    expect(refused.missing).toEqual([{ kind: "fee", need: FEE, have: 0 }]);
    expect(camp.attackid).toBe(0);
    expect(userSave.resources.r3).toBe(0);
    expect(store.has(attackCheckpointKey(BASESAVEID))).toBe(false);
  });

  test("an attack that started but can never land gives the fee back", async () => {
    mintFailsAfterCommit = true;
    expect((await refusal(runAutoAttack(user() as never, CAMP))).message).toBe("the attack session could not be written");
    expect(userSave.resources.r3).toBe(5_000_000);
    expect(flush).toHaveBeenCalled();
    expect(store.has(attackCheckpointKey(BASESAVEID))).toBe(false);
  });
});

describe("Repeat attack's cap: 100 in a rolling 23 hours (owner, desk repeat-cap2, beta 12)", () => {
  const DAY = 23 * 60 * 60;
  /** `count` starts by the attacker, the oldest `oldest` seconds ago, the rest a minute apart after it. */
  const startsAgo = (count: number, oldest: number) => {
    const t = now();
    for (let i = 0; i < count; i += 1) repeatStarts.push({ id: 10_000 + i, userid: ATTACKER, at: t - oldest + i * 60 });
  };

  test("the plan answer carries the Repeats left and when the next one comes back", async () => {
    expect((await autoAttackPlanFor(user() as never, CAMP)).repeats).toEqual({ left: 100, cap: 100, nextBackAt: null });
    startsAgo(27, 3_600);
    const answer = await autoAttackPlanFor(user() as never, CAMP);
    expect(answer.repeats.left).toBe(73);
    expect(answer.repeats.nextBackAt).toBe(repeatStarts[0]!.at + DAY);
    // Another player's starts are theirs alone.
    repeatStarts.push({ id: 1, userid: ATTACKER + 1, at: now() });
    expect((await autoAttackPlanFor(user() as never, CAMP)).repeats.left).toBe(73);
  });

  test("a Repeat counts as it starts, and its result says how many are left", async () => {
    startsAgo(2, 600);
    const result = await runAutoAttack(user() as never, CAMP);
    expect(repeatStarts.filter((row) => row.userid === ATTACKER)).toHaveLength(3);
    expect(result.repeats.left).toBe(97);
    // The oldest seeded start is the next back.
    expect(result.repeats.nextBackAt).toBe(repeatStarts[0]!.at + DAY);
  });

  test("the 101st start in 23 hours is refused capReached, saying when the next comes back, nothing spent", async () => {
    startsAgo(100, DAY - 120);
    const refused = await refusal(runAutoAttack(user() as never, CAMP));
    expect(refused.reason).toBe("capReached");
    expect(refused.repeats).toEqual({ left: 0, cap: 100, nextBackAt: repeatStarts[0]!.at + DAY });
    nothingWritten();
    expect(repeatStarts).toHaveLength(100);
    // The window greys its button on the plan answer's own count.
    expect((await autoAttackPlanFor(user() as never, CAMP)).repeats.left).toBe(0);
  });

  test("a start 23 hours and 1 second old no longer counts, and is cleared as the next is written", async () => {
    startsAgo(1, DAY + 1);
    startsAgo(99, 3_600);
    expect((await autoAttackPlanFor(user() as never, CAMP)).repeats.left).toBe(1);
    const result = await runAutoAttack(user() as never, CAMP);
    expect(result.repeats.left).toBe(0);
    // The old one is gone from the table; the 99 and the new one stay.
    expect(repeatStarts).toHaveLength(100);
    expect(repeatStarts.every((row) => row.at > now() - DAY)).toBe(true);
    expect((await refusal(runAutoAttack(user() as never, CAMP))).reason).toBe("capReached");
  });

  test("a start exactly 23 hours old is back", async () => {
    startsAgo(100, DAY);
    expect((await autoAttackPlanFor(user() as never, CAMP)).repeats.left).toBe(1);
  });

  test("a refused Repeat does not count", async () => {
    userSave.monsters.housed = { C1: 149 };
    expect((await refusal(runAutoAttack(user() as never, CAMP))).reason).toBe("missing");
    slotFree = false;
    userSave.monsters.housed = { C1: 200 };
    expect((await refusal(runAutoAttack(user() as never, CAMP))).reason).toBe("busy");
    expect(repeatStarts).toHaveLength(0);
  });

  test("a Repeat the attack load refuses, or that can never land, is taken back with its fee", async () => {
    mintRefuses = true;
    await refusal(runAutoAttack(user() as never, CAMP));
    expect(repeatStarts).toHaveLength(0);
    mintRefuses = false;
    mintFailsAfterCommit = true;
    await refusal(runAutoAttack(user() as never, CAMP));
    expect(repeatStarts).toHaveLength(0);
    expect(userSave.resources.r3).toBe(5_000_000);
  });
});

describe("Repeat attack's plan check (beta 9, owner's fix 2)", () => {
  test("a fling on a building of the camp's fresh layout: refused in the owner's words, nothing spent", async () => {
    // The stand-in plan's fling lands on the sandbox yard's walls.
    freshLayout = sandbox.buildingdata;
    const refused = await refusal(runAutoAttack(user() as never, CAMP));
    expect(refused.reason).toBe("planOnBuilding");
    expect(refused.message).toBe("Attack once by hand on a fresh camp to record a new plan.");
    expect(refused.fling).toEqual({ t: 480, x: -615, y: 115 });
    // No fee, no attack, no monsters, no moves.
    expect(mint).not.toHaveBeenCalled();
    expect(flush).not.toHaveBeenCalled();
    expect(transactions).toBe(0);
    expect(camp.attackid).toBe(0);
    expect(userSave.resources.r3).toBe(5_000_000);
    expect(userSave.monsters.housed).toEqual({ C1: 200 });
    expect(store.has(attackCheckpointKey(BASESAVEID))).toBe(false);
    expect(store.has(autoAttackLockKey(ATTACKER))).toBe(false);
  });

  test("the same plan on a fresh layout with that ground open still lands, fee and all", async () => {
    const open = Object.fromEntries(
      Object.entries(sandbox.buildingdata as Record<string, { t: number }>).filter(([, building]) => building.t !== 17)
    );
    freshLayout = open;
    const result = await runAutoAttack(user() as never, CAMP);
    expect(result.fee).toBe(2_000_000);
    expect(userSave.resources.r3).toBeLessThan(5_000_000);
  }, REPLAY_TIMEOUT_MS);
});

/**
 * Smart moving for hand attacks (beta 9, owner's grilling of 24 Nov 2026,
 * `smartMove.ts`): the offer on Attack, and the moves the hand attack load
 * makes before it starts the attack, put back should it not start.
 */
const { smartMoveFor, startWithSmartMoves } = await import("./smartMove.js");

describe("shielded outposts in reach (desk card pvp-war1, owner 15 Dec 2026)", () => {
  const NEAR = "1000242208";
  const FAR = "1000244208";
  const shield = () => now() + 8 * 3600;
  /** A shielded outpost in reach holds the army; the main yard, in reach too, holds none. */
  const shieldedArmy = (mainRoom: boolean) => {
    userSave.buildingdata = mainRoom ? housing(3) : {};
    userSave.monsters.housed = {};
    addOutpost(242, 208, 2, { C1: 200 });
    outpostRows[0]!.protected = shield();
  };

  test("Repeat gathers the army out of the shielded outpost into the main yard, leaving the shield alone", async () => {
    shieldedArmy(true);
    const answer = await autoAttackPlanFor(user() as never, CAMP);
    expect(answer.shielded).toEqual([]);
    expect(answer.moves).toEqual([{ from: NEAR, to: HOME, monsters: { C1: 150 } }]);

    lastLoad = null;
    const ends = outpostRows[0]!.protected;
    await runAutoAttack(user() as never, CAMP, answer.movesKey!);
    // The attack load leaves the shielded outpost out of the roster.
    expect((lastLoad as { keepShields?: boolean } | null)?.keepShields).toBe(true);
    expect(outpostRows[0]!.protected).toBe(ends);
    expect(outpostRows[0]!.monsters.housed).toEqual({ C1: 50 });
  });

  test("Repeat with only the shielded outpost able to fling: refused `shielded`, nothing spent or moved", async () => {
    shieldedArmy(false);
    const answer = await autoAttackPlanFor(user() as never, CAMP);
    expect(answer.shielded).toEqual([{ baseid: NEAR, x: 242, y: 208, ends: outpostRows[0]!.protected }]);
    expect(answer.moves).toEqual([]);
    expect(answer.noRoom).toBeNull();

    const refused = await refusal(runAutoAttack(user() as never, CAMP));
    expect(refused.reason).toBe("shielded");
    expect(refused.shielded).toEqual(answer.shielded);
    expect(mint).not.toHaveBeenCalled();
    expect(transactions).toBe(0);
    expect(outpostRows[0]!.monsters.housed).toEqual({ C1: 200 });
  });

  test("a shield that has run out is no shield: Repeat flings from that outpost as before", async () => {
    shieldedArmy(false);
    outpostRows[0]!.protected = now() - 5;
    const answer = await autoAttackPlanFor(user() as never, CAMP);
    expect(answer).toMatchObject({ shielded: [], moves: [], missing: [], noRoom: null });
  });

  /** The army out of reach; only the shielded outpost in reach has room for it. */
  const onlyShieldedRoom = () => {
    userSave.buildingdata = {};
    userSave.monsters.housed = {};
    addOutpost(242, 208, 2, {});
    outpostRows[0]!.buildingdata = housing(3);
    outpostRows[0]!.protected = shield();
    addOutpost(244, 208, 2, { C1: 200 });
  };
  const KEY = `${FAR}>${NEAR}:C1=150`;
  const start = (seen: boolean[]) => async (keepShields: boolean) => {
    seen.push(keepShields);
    return { save: camp, started: true };
  };

  test("smart moving offers moves that keep shields with nothing to ask", async () => {
    shieldedArmy(true);
    const answer = await smartMoveFor(user() as never, CAMP);
    expect(answer).toMatchObject({ verdict: "moves", shielded: [] });

    const seen: boolean[] = [];
    await startWithSmartMoves(user() as never, CAMP, answer.movesKey!, start(seen));
    expect(seen).toEqual([true]);
  });

  test("smart moving that needs the shielded outpost names it, and moves only on the player's yes", async () => {
    onlyShieldedRoom();
    const answer = await smartMoveFor(user() as never, CAMP);
    expect(answer).toMatchObject({ verdict: "moves", movesKey: KEY });
    expect(answer.shielded.map((yard) => yard.baseid)).toEqual([NEAR]);

    const seen: boolean[] = [];
    const refused = await refusal(startWithSmartMoves(user() as never, CAMP, KEY, start(seen)));
    expect(refused.reason).toBe("shielded");
    expect(seen).toEqual([]);
    expect(transactions).toBe(0);
    expect(outpostRows[1]!.monsters.housed).toEqual({ C1: 200 });

    await startWithSmartMoves(user() as never, CAMP, KEY, start(seen), true);
    // The attack may fling from the shielded outpost: not started with keepShields.
    expect(seen).toEqual([false]);
    expect(outpostRows[0]!.monsters.housed).toEqual({ C1: 150 });
  });
});

/**
 * The map answers a camp's window itself (`repeatVerdict`, shared rule) from
 * what it holds; this is the server's answer, held side by side over random
 * yards, plans, champions, pools and camps. A change to one that the other
 * does not make fails here.
 */
describe("the map's own verdict is the server's (docs/design/auto-attack.md §9)", () => {
  /** A small seeded generator, so a failure is the same every run. */
  const seeded = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  test("the same answer over 3,000 random cases, or a question only when monsters must move", async () => {
    const random = seeded(20270102);
    const upTo = (most: number) => Math.floor(random() * (most + 1));
    const chance = (share: number) => random() < share;
    const pick = <T>(from: readonly T[]): T => from[upTo(from.length - 1)]!;
    const army = (most: number) =>
      Object.fromEntries(["C1", "C2", "C5", "C12", "IC1"].filter(() => chance(0.4)).map((id) => [id, upTo(most)]));
    const seen = { ready: 0, asked: 0, short: 0, shielded: 0, outOfRange: 0, overRoom: 0, noPlan: 0, other: 0 };

    for (let round = 0; round < 3_000; round += 1) {
      reset();
      const t = now();
      camp.level = 25 + upTo(19);
      camp.damage = pick([0, 0, 0, 12, 95]);
      camp.buildinghealthdata = chance(0.3) ? { 4: 10 } : {};
      camp.savetime = t - pick([60, 13 * 3600]);
      if (chance(0.2)) {
        camp.attackid = 7;
        camp.attacks = [{ starttime: t - pick([10, 5_000]) }];
      }
      userSave.flinger = upTo(4);
      userSave.homebase = [String(241 + upTo(9)), "207"];
      userSave.catapult = upTo(3);
      userSave.academy = { C1: { level: 1 + upTo(5) }, C12: { level: 1 + upTo(5) } };
      userSave.resources = { r1: upTo(3) * 900_000, r2: upTo(3) * 900_000, r3: upTo(4) * 1_100_000, r4: 0 };
      userSave.monsters.housed = army(300);
      userSave.champion = [1, 5].filter(() => chance(0.8)).map((type) => ({
        t: type,
        l: 1 + upTo(5),
        fb: upTo(4),
        ...(chance(0.5) && { pl: upTo(3) }),
        hp: pick([0, 500.5, 900_000]),
        status: pick([0, 0, 0, 1]),
      }));
      const many = upTo(5);
      for (let index = 0; index < many; index += 1) {
        addOutpost(242 + index * 2, 204 + upTo(8), upTo(4), army(300));
        const row = outpostRows.at(-1)!;
        row.protected = chance(0.3) ? t + 3_600 : chance(0.3) ? t - 10 : 0;
        if (chance(0.5)) row.buildingdata = housing(3);
        if (chance(0.3)) Object.assign(row, { attackid: 9, attacks: [{ starttime: t - 10 }] });
      }
      repeatStarts = Array.from({ length: pick([0, 3, 100]) }, (_, index) => ({ id: index, userid: ATTACKER, at: t - 90_000 + index * 800 }));
      const events = Array.from({ length: 1 + upTo(3) }, (_, index) => ({
        kind: "fling",
        t: 100 * index,
        x: 0,
        y: 0,
        r: 300,
        monsters: army(pick([2, 2, 10, 60])),
        ...(chance(0.3) && { champion: { t: pick([1, 5]), l: 1 + upTo(5) } }),
      }));
      const bombs = Array.from({ length: upTo(2) }, (_, index) => ({ kind: "bomb", t: 900 + index, x: 0, y: 0, id: pick(["tw1", "pb1", "pu1", "pu4"]) }));
      planRow = chance(0.9)
        ? {
            userid: ATTACKER,
            wmid: 11,
            level: camp.level,
            slot: "last",
            baseid: "1000240208",
            plan: { v: 1, tick: 2_000, events: [...events, ...bombs] },
            recorded_at: new Date(1_790_000_000_000),
          }
        : null;

      const reaching = new Set(await ownYardsInReach(user() as never, { x: 241, y: 208 }));
      inRange = reaching.size > 0;
      const answer = await autoAttackPlanFor(user() as never, CAMP);

      // What the map holds of the same player and camp: its cells, its own-yard load, its plan book.
      const regrown = camp.savetime + 12 * 3600 < t;
      const stored = await findAttackPlan(ATTACKER, { wmid: 11, level: camp.level });
      const verdict = repeatVerdict(
        {
          camp: {
            baseid: CAMP,
            level: camp.level,
            underAttack: !regrown && isAttackActive(camp as never),
            damage: regrown ? 0 : camp.damage,
            fresh: regrown || Object.keys(camp.buildinghealthdata).length === 0,
          },
          plan: stored && (JSON.parse(JSON.stringify(savedPlanOf({ wmid: 11, level: camp.level }, stored))) as SavedPlan),
          starts: repeatStarts.map((row) => row.at),
          yards: [userSave, ...outpostRows].map((row, index) => ({
            baseid: row.baseid,
            main: index === 0,
            x: Number(index === 0 ? userSave.homebase[0] : userSave.outposts[index - 1][0]),
            y: Number(index === 0 ? userSave.homebase[1] : userSave.outposts[index - 1][1]),
            reaches: reaching.has(row.baseid),
            flinger: row.flinger,
            // As the map's cells carry it: caught up (a yard without room for its army holds less).
            housed: countsOf(catchUpArmyRow(row as never, userSave as never, t).monsters?.housed),
            shieldEnds: index === 0 ? 0 : (row.protected ?? 0),
            busy: isAttackActive(row as never),
          })),
          champions: userSave.champion,
          levels: Object.fromEntries(Object.entries(userSave.academy as Record<string, { level: number }>).map(([id, one]) => [id, one.level])),
          catapultLevel: userSave.catapult,
          resources: userSave.resources,
          now: t,
        },
        PLAN_COMBAT
      );

      if (!verdict) {
        seen.asked += 1;
        // Only for an army that has to be gathered first, or shields that have to be weighed with it.
        const shields = outpostRows.some((row) => reaching.has(row.baseid) && row.protected > t);
        expect(answer.moves.length > 0 || answer.noRoom !== null || shields).toBe(true);
        continue;
      }
      expect(verdict).toEqual(answer);
      if (!answer.plan) seen.noPlan += 1;
      else if (answer.outOfRange) seen.outOfRange += 1;
      else if (answer.overRoom) seen.overRoom += 1;
      else if (answer.shielded.length > 0) seen.shielded += 1;
      else if (answer.missing.some((item) => item.kind === "monster")) seen.short += 1;
      else if (answer.missing.length === 0) seen.ready += 1;
      else seen.other += 1;
    }
    // Every kind of answer was among them.
    for (const [kind, count] of Object.entries(seen)) expect(`${kind}: ${count > 0}`).toBe(`${kind}: true`);
  }, 60_000);
});

describe("Smart moving for hand attacks", () => {
  const FAR = "1000244208";
  const KEY = `${FAR}>${HOME}:C1=90`;
  /** The main yard reaches the camp and has room; an outpost out of reach holds the rest. */
  const split = () => {
    userSave.buildingdata = housing(3);
    userSave.monsters.housed = { C1: 60 };
    addOutpost(244, 208, 2, { C1: 200 });
  };
  const off = () => ({ ...user(), smart_moving_off: true });
  /** A stand-in for the attack load's start, recording what the yard in range held when it ran. */
  const starter = (refuse?: Error) => {
    const seen: Record<string, number>[] = [];
    const start = async () => {
      seen.push({ ...userSave.monsters.housed });
      if (refuse) throw refuse;
      return { save: camp, started: true };
    };
    return { seen, start };
  };

  describe("the offer", () => {
    test("the moves that gather the saved plan's army, their key and where each yard sits; nothing written", async () => {
      split();
      const answer = await smartMoveFor(user() as never, CAMP);
      expect(answer).toMatchObject({
        verdict: "moves",
        camp: { tribe: expect.any(String), level: 35, damage: 12 },
        monsters: { C1: 150 },
        moves: [{ from: FAR, to: HOME, monsters: { C1: 90 } }],
        movesKey: KEY,
        missing: [],
        noRoom: null,
      });
      expect(answer.yards).toEqual({ [FAR]: { main: false, x: 244, y: 208 }, [HOME]: { main: true, x: 241, y: 207 } });
      expect(transactions).toBe(0);
      expect(outpostRows[0]!.monsters.housed).toEqual({ C1: 200 });
    });

    test("monsters only: a champion not ready, no bombs' resources and no putty for a Repeat fee change nothing", async () => {
      split();
      userSave.champion = [{ t: 5, l: 5, hp: 0, status: 1 }];
      userSave.resources = { r1: 0, r2: 0, r3: 0, r4: 0 };
      expect(await smartMoveFor(user() as never, CAMP)).toMatchObject({ verdict: "moves", movesKey: KEY });
    });

    test("a damaged camp still gets the whole plan's army", async () => {
      split();
      camp.damage = 64;
      expect(await smartMoveFor(user() as never, CAMP)).toMatchObject({ verdict: "moves", camp: { damage: 64 }, monsters: { C1: 150 } });
    });

    test("the army already in range: ready, nothing to offer", async () => {
      expect(await smartMoveFor(user() as never, CAMP)).toMatchObject({ verdict: "ready", moves: [], movesKey: null });
    });

    test("no saved plan for the camp's tribe and level: none", async () => {
      split();
      planRow = null;
      expect(await smartMoveFor(user() as never, CAMP)).toMatchObject({ verdict: "none", moves: [] });
    });

    test("the setting off: off, whatever the yards hold", async () => {
      split();
      expect(await smartMoveFor(off() as never, CAMP)).toMatchObject({ verdict: "off", camp: null, moves: [] });
    });

    test("no Flinger reaches the camp: outOfRange, nothing to move", async () => {
      split();
      inRange = false;
      expect(await smartMoveFor(user() as never, CAMP)).toMatchObject({ verdict: "outOfRange", moves: [] });
    });

    test("not gatherable from every yard: short, each type with what the yards hold", async () => {
      userSave.buildingdata = housing(3);
      userSave.monsters.housed = { C1: 60 };
      addOutpost(244, 208, 2, { C1: 50 });
      expect(await smartMoveFor(user() as never, CAMP)).toMatchObject({
        verdict: "short",
        missing: [{ kind: "monster", id: "C1", need: 150, have: 110 }],
        moves: [],
      });
    });

    test("no room in range: housing, with the room each yard has", async () => {
      userSave.buildingdata = housing(1);
      userSave.monsters.housed = { C1: 50 };
      addOutpost(244, 208, 2, { C1: 200 });
      const answer = await smartMoveFor(user() as never, CAMP);
      expect(answer).toMatchObject({ verdict: "housing", noRoom: { need: 1_000, free: [{ baseid: HOME, free: 40 }] } });
      expect(answer.yards[HOME]).toEqual({ main: true, x: 241, y: 207 });
    });

    test("anything but a Map Room 2 camp on the player's world is refused (the web opens the Attack window)", async () => {
      expect((await refusal(smartMoveFor(user() as never, HOME))).reason).toBe("notACamp");
    });
  });

  describe("Move & attack", () => {
    test("the moves are made, then the attack starts with the army in range", async () => {
      split();
      const { seen, start } = starter();
      const result = await startWithSmartMoves(user() as never, CAMP, KEY, start);
      expect(result.started).toBe(true);
      expect(result.smartMoved.moves).toEqual([{ from: FAR, to: HOME, monsters: { C1: 90 } }]);
      // The start saw the 60 the main yard had and the 90 that moved in.
      expect(seen).toEqual([{ C1: 150 }]);
      expect(outpostRows[0]!.monsters.housed).toEqual({ C1: 110 });
      expect(transactions).toBe(1);
      expect(store.has(autoAttackLockKey(ATTACKER))).toBe(false);
    });

    test("the attack does not start (any refusal): every monster goes back, and the refusal goes on", async () => {
      split();
      const { seen, start } = starter(new Error("New version — reload the page."));
      await expect(startWithSmartMoves(user() as never, CAMP, KEY, start)).rejects.toThrow("New version");
      expect(seen).toEqual([{ C1: 150 }]);
      // The moves and their undo.
      expect(transactions).toBe(2);
      expect(outpostRows[0]!.monsters.housed).toEqual({ C1: 200 });
      expect(userSave.monsters.housed).toEqual({ C1: 60 });
      expect(store.has(autoAttackLockKey(ATTACKER))).toBe(false);
    });

    /** Refused before anything moves: no transaction, no start, every yard as it was. */
    const refusedBeforeMoving = async (who: unknown, key: string, reason: string | RegExp) => {
      const { seen, start } = starter();
      const before = structuredClone({ main: userSave.monsters.housed, outposts: outpostRows.map((row) => row.monsters.housed) });
      const refused = await refusal(startWithSmartMoves(who as never, CAMP, key, start));
      if (typeof reason === "string") expect(refused.reason).toBe(reason);
      else expect(String(refused.message)).toMatch(reason);
      expect(seen).toEqual([]);
      expect(transactions).toBe(0);
      expect({ main: userSave.monsters.housed, outposts: outpostRows.map((row) => row.monsters.housed) }).toEqual(before);
    };

    test("never without the player's say-so: another key, or one the yards no longer match, is movesChanged", async () => {
      split();
      await refusedBeforeMoving(user(), `${FAR}>${HOME}:C1=80`, "movesChanged");
      // A monster hatched in range since the offer: the plan now moves 89.
      userSave.monsters.housed = { C1: 61 };
      await refusedBeforeMoving(user(), KEY, "movesChanged");
    });

    test("the setting off: refused, nothing moves", async () => {
      split();
      await refusedBeforeMoving(off(), KEY, "smartMoveOff");
    });

    test("no saved plan: refused, nothing moves", async () => {
      split();
      planRow = null;
      await refusedBeforeMoving(user(), KEY, "noPlan");
    });

    test("out of range: refused, nothing moves", async () => {
      split();
      inRange = false;
      await refusedBeforeMoving(user(), KEY, "outOfRange");
    });

    test("a camp someone else is attacking: refused, nothing moves", async () => {
      split();
      camp.attackid = 77;
      camp.attacks = [{ starttime: now() - 10 }];
      await refusedBeforeMoving(user(), KEY, /under attack/);
    });

    test("a Repeat attack or another smart move already running: inFlight, its lock kept", async () => {
      split();
      store.set(autoAttackLockKey(ATTACKER), "1");
      await refusedBeforeMoving(user(), KEY, "inFlight");
      expect(store.has(autoAttackLockKey(ATTACKER))).toBe(true);
    });

    test("the army can no longer be gathered, or housed: missing / noRoom, nothing moves", async () => {
      userSave.buildingdata = housing(3);
      userSave.monsters.housed = { C1: 60 };
      addOutpost(244, 208, 2, { C1: 50 });
      await refusedBeforeMoving(user(), KEY, "missing");
      reset();
      userSave.buildingdata = housing(1);
      userSave.monsters.housed = { C1: 50 };
      addOutpost(244, 208, 2, { C1: 200 });
      await refusedBeforeMoving(user(), KEY, "noRoom");
    });
  });
});
