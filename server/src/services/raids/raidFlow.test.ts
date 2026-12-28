import { afterEach, beforeEach, describe, expect, mock, setSystemTime, test } from "bun:test";
import { withClock } from "../../testing/clockSwitches.js";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { LockMode, type EntityManager } from "@mikro-orm/core";
import { InfernoProgress } from "../../database/models/infernoprogress.model.js";
import type { User } from "../../database/models/user.model.js";
import { EVERYDAY_RUN } from "../../game-data/events/everydayWasteland.js";
import { experiencePoints } from "../../game-data/stats/experiencePoints.js";
import { memoryRedis } from "../../testing/memoryRedis.js";

/**
 * A wild monster raid end to end on the server (#226 WP3,
 * `docs/design/wild-raids.md` §4.2): the presence ping opens the warning,
 * "Prepare defences" and "Engage now", the fight run once at the start with
 * the yard locked, and the finish that lands it once — or cancels it when
 * the game was closed. Then the frequency choice.
 *
 * The database is one in-memory row behind a stand-in entity manager whose
 * locked reads queue as Postgres's do (as `yardAction.test.ts`'s); Redis is
 * the in-memory one. The fight runs in the real replay worker.
 */

const strings = new Map<string, string>();
const redis = memoryRedis(strings);

mock.module("../../server.js", () => ({
  postgres: { em: {} },
  redis,
}));

// The real replay runner, with stand-ins a test can put in for the slot and
// the fight (as `autoAttack.test.ts` does).
const REAL_RUNNER = "../base/combat/replayRunner.ts?real";
const runner = (await import(REAL_RUNNER)) as typeof import("../base/combat/replayRunner.js");
const standIn = {
  slot: null as null | (() => Promise<(() => void) | null>),
  fight: null as null | ((input: unknown) => Promise<never>),
};
mock.module("../base/combat/replayRunner.js", () => ({
  ...runner,
  reserveReplaySlot: (...args: Parameters<typeof runner.reserveReplaySlot>) =>
    standIn.slot ? standIn.slot() : runner.reserveReplaySlot(...args),
  fightRaidInWorker: (...args: Parameters<typeof runner.fightRaidInWorker>) =>
    standIn.fight ? standIn.fight(args[0]) : runner.fightRaidInWorker(...args),
}));

const {
  START_LOCK_SECONDS,
  engageRaid,
  finishRaid,
  prepareRaid,
  raidOnPing,
  raidView,
  setRaidPreference,
  settleRaidOnYardLoad,
  startRaid,
} = await import("./raidFlow.js");
const { fightRaid } = await import("./raidFight.js");
const { raidFighting } = await import("./raidLock.js");
const { RAID_MIN_GAP_SECONDS, RAID_PREFERENCES, countRaidSession, readSchedule } = await import("./raidSchedule.js");
const { planRaid } = await import("./raidPlan.js");
const {
  WARNING_SECONDS,
  cancelRaidOnYardLoad,
  dropOpenRaid,
  openFightingRaid,
  presenceLapsed,
  raidKey,
  readOpenRaid,
  recordRaidScreen,
  updateOpenRaid,
  earliestFinish,
  FIGHT_GRACE_SECONDS,
} = await import("./raidStore.js");
const { challengeKey, lastActionKey, lastSeenKey } = await import("../user/online.js");
const { damagedBuildings } = await import("../yard/repair.js");
const { openEmergenceRaid } = await import("../inferno/emergenceRaid.js");

type Row = Record<string, unknown>;

/** Redis's own read, put back before every test (`staleRead` swaps it). */
const realGet = redis.get;

/**
 * Another tab, in the middle of a request: the request's next read of the
 * open raid gets what Redis held, then the request stalls while `meanwhile`
 * runs to its end, and only then goes on with what it read (sol's fifth
 * review).
 */
const staleRead = (meanwhile: () => Promise<unknown>) => {
  redis.get = async (key: string) => {
    const held = await realGet(key);
    if (key !== raidKey(USER)) return held;
    redis.get = realGet;
    await meanwhile();
    return held;
  };
};

const db = {
  row: null as Row | null,
  /** The player's `inferno_progress` row, or none. */
  inferno: null as Row | null,
  /** The player has a Frostmaw chain and has not had its trophy. */
  trophyOpen: false,
  /** The steps the everyday Wasteland's chain was moved to (`markEverydayStep`). */
  everydaySteps: [] as unknown[],
  tail: Promise.resolve() as Promise<void>,
  /** Unlocked reads of the whole row (no `fields`), and locked reads. */
  fullReads: 0,
  locks: 0,
  /** The next this many flushes fail, as a lost database connection would: the transaction writes nothing. */
  failFlushes: 0,
};

/** Takes the row lock; resolves with its release once every earlier holder let go. */
const acquire = (): Promise<() => void> => {
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  const previous = db.tail;
  db.tail = previous.then(() => held);
  return previous.then(() => release);
};

const em = {
  async findOne(entity: unknown, _where: unknown, options?: { fields?: unknown }) {
    // The Inferno emergence's progress row (`emergenceHoldsRaids`).
    if (entity === InfernoProgress) return db.inferno;
    if (!options?.fields) db.fullReads++;
    return db.row && structuredClone(db.row);
  },
  // The bell's notices for what a catch-up finished: not under test here.
  insertMany: async () => [],
  nativeDelete: async () => 0,
  getConnection: () => ({ execute: async () => [] }),
  count: async () => 0,
  async transactional<T>(cb: (fork: unknown) => Promise<T>): Promise<T> {
    let release: (() => void) | undefined;
    let entity: Row | null = null;
    let pending: Row | null = null;
    const fork = {
      async findOne(_entity: unknown, _where: unknown, options?: { lockMode?: LockMode }) {
        if (options?.lockMode === LockMode.PESSIMISTIC_WRITE && !release) {
          db.locks++;
          release = await acquire();
        }
        entity = db.row && structuredClone(db.row);
        return entity;
      },
      async flush() {
        if (db.failFlushes > 0) {
          db.failFlushes--;
          throw new Error("the database went away");
        }
        if (entity) pending = structuredClone(entity);
      },
      transactional: (inner: (fork: unknown) => Promise<unknown>) => inner(fork),
      // The bell's notices for what a catch-up finished: not under test here.
      find: async () => [],
      insertMany: async () => [],
      nativeDelete: async () => 0,
      getConnection: () => ({ execute: async () => [] }),
      // Moloch's landing marks its stage played (`clearEmergencePending`), in this transaction.
      async execute(sql: string, params: unknown[]) {
        // Params: the landing time (unix seconds), the user, the stage.
        if (/SET emergence_pending = NULL/.test(sql) && db.inferno?.emergence_pending === params[2]) {
          db.inferno = { ...db.inferno, emergence_pending: null, emergence_last_at: params[0] };
        }
        if (/UPDATE bym.everyday_wasteland/.test(sql)) db.everydaySteps.push(params[0]);
        // Frostmaw's trophy, once ever (`markFrostPrize`).
        if (/SET prize_at = /.test(sql) && db.trophyOpen) {
          db.trophyOpen = false;
          return [{ userid: params[1] }];
        }
        return [];
      },
    };
    try {
      const result = await cb(fork);
      if (pending) db.row = pending;
      return result;
    } finally {
      release?.();
    }
  },
} as unknown as EntityManager;

const USER = 2505;
const BASESAVEID = 7;
const NOW = 1_900_000_000;
const DAY = 24 * 60 * 60;
const YARD = { where: "yard", planner: false } as const;
const user = { userid: USER, save: { basesaveid: BASESAVEID } } as unknown as User;

const SANDBOX = JSON.parse(
  readFileSync(fileURLToPath(new URL("../../../../web/test/fixtures/baseload-sandbox-yard.json", import.meta.url)), "utf8")
) as { buildingdata: Row; resources: Row };

/** A small yard with nothing to defend it: a Town Hall, four harvesters holding their fill, a silo. */
const OPEN_YARD: Row = {
  "0": { id: 0, t: 14, X: 0, Y: 0, l: 1 },
  "1": { id: 1, t: 1, X: 120, Y: 0, l: 1, st: 400 },
  "2": { id: 2, t: 2, X: -120, Y: 0, l: 1, st: 400 },
  "3": { id: 3, t: 3, X: 0, Y: 120, l: 1, st: 400 },
  "4": { id: 4, t: 4, X: 0, Y: -120, l: 1, st: 400 },
  "5": { id: 5, t: 6, X: 120, Y: 120, l: 1 },
};

/** A level 9 main yard whose raid is due: 4 sessions, its time come, nothing damaged. */
const rowOf = (extra: Row = {}): Row => ({
  basesaveid: BASESAVEID,
  userid: USER,
  type: "main",
  mapversion: 2,
  mr2upgraded: true,
  wmid: 0,
  points: String(experiencePoints[8]),
  basevalue: "0",
  attackid: 0,
  attacks: [],
  protected: 0,
  savetime: NOW,
  credits: 100,
  damage: 0,
  aiattacks: { v: 2, lastattack: NOW - 3 * DAY, nextAttack: NOW - 10, sessionsSinceLastAttack: 4, attackPreference: 0, recent: [] },
  buildingdata: structuredClone(SANDBOX.buildingdata),
  buildinghealthdata: {},
  resources: { r1: 100_000, r2: 100_000, r3: 100_000, r4: 100_000 },
  firedtraps: [],
  storedata: {},
  monsters: {},
  lockerdata: {},
  academy: {},
  champion: [],
  mushrooms: {},
  researchdata: {},
  outposts: [],
  ...extra,
});

const at = (seconds: number) => setSystemTime(new Date(seconds * 1000));

/** The game open on the yard with the Planner closed, as the ping and the real-action tracker leave it. */
const present = async (now: number) => {
  await redis.set(lastSeenKey(USER), String(now));
  await redis.set(lastActionKey(USER), String(now));
  await recordRaidScreen(USER, YARD);
};

/** The reason a raid call was refused with. */
const refusal = async (call: Promise<unknown>): Promise<Record<string, unknown>> => {
  try {
    await call;
  } catch (err) {
    return (err as { data: Record<string, unknown> }).data;
  }
  throw new Error("the call was not refused");
};

/** Raid seeds whose fights are known: Abunakki holds the sandbox to 99.6%, Kozu flattens the open yard. */
const SANDBOX_HOLDS = 3;
const OPEN_YARD_FALLS = 2;

/**
 * Ping, "Engage now", start: the raid in its fight. The warning's random
 * plan is swapped for the plan of a fixed seed, so the fight is the same on
 * every run.
 */
const toStart = async (seed = SANDBOX_HOLDS) => {
  await present(NOW);
  const warning = (await raidOnPing(em, user, YARD, NOW))!;
  const open = (await readOpenRaid(USER))!;
  const plan = planRaid({
    buildingdata: db.row!.buildingdata as never,
    resources: db.row!.resources as never,
    level: 9,
    preference: 0,
    seed,
  })!;
  await updateOpenRaid(USER, { ...open, plan, seed, tribe: plan.tribe }, NOW, "warning");
  await engageRaid(USER, warning.id, NOW);
  return warning.id;
};

const toFight = async (seed = SANDBOX_HOLDS) => {
  const id = await toStart(seed);
  const start = await startRaid(em, user, id, NOW);
  return { id, start, finishFrom: start.raid.finishFrom! };
};

/** Resolves once `check` holds, looking every millisecond. */
const until = async (check: () => boolean) => {
  for (let tries = 0; !check(); tries++) {
    if (tries > 5_000) throw new Error("never happened");
    await Bun.sleep(1);
  }
};

/** The yard's fight lock as stored. */
const fightLock = () => readSchedule(db.row!.aiattacks).fight;

/** The finish, on time and with the game still open. */
const finishOnTime = async (id: string, finishFrom: number) => {
  at(finishFrom);
  await present(finishFrom);
  return finishRaid(em, user, id, finishFrom);
};

/**
 * An own-main-yard build load's raid steps, in `baseLoad`'s order: whether
 * the game had been closed, read before the load writes the presence mark;
 * a fight its finish could already land is landed (`settleRaidOnYardLoad`);
 * the catch-up's session count; then cancel rule 3. With `gameWasClosed`
 * the mark is dropped first, as a game closed for its whole life leaves it.
 */
const yardLoad = async (now: number, gameWasClosed = false) => {
  at(now);
  if (gameWasClosed) await redis.del(lastSeenKey(USER));
  const closed = await presenceLapsed(USER);
  await redis.set(lastSeenKey(USER), String(now));
  const settled = await settleRaidOnYardLoad(em, user, closed, now);
  await em.transactional(async (tx) => {
    const locked = (await tx.findOne(Object, {}, { lockMode: LockMode.PESSIMISTIC_WRITE })) as never;
    countRaidSession(locked, now, settled.keep);
    await tx.flush();
  });
  await cancelRaidOnYardLoad(USER, closed, settled.keep);
  return settled.landed;
};

beforeEach(() => {
  redis.get = realGet;
  redis.clear();
  db.row = rowOf();
  db.inferno = null;
  db.fullReads = 0;
  db.locks = 0;
  db.failFlushes = 0;
  standIn.slot = null;
  standIn.fight = null;
  at(NOW);
});

afterEach(() => setSystemTime());

const FIGHT_TIMEOUT_MS = 60_000;

describe("the warning", () => {
  test("a ping that is not 'yard, Planner closed' opens nothing", async () => {
    await present(NOW);
    expect(await raidOnPing(em, user, null, NOW)).toBeUndefined();
    expect(await raidOnPing(em, user, { where: "yard", planner: true }, NOW)).toBeUndefined();
    expect(await raidOnPing(em, user, { where: "other", planner: false }, NOW)).toBeUndefined();
    expect(await readOpenRaid(USER)).toBeNull();
  });

  test("a raid not due yet opens nothing", async () => {
    db.row = rowOf({ aiattacks: { v: 2, lastattack: NOW - DAY, nextAttack: NOW + 100, sessionsSinceLastAttack: 4, attackPreference: 0, recent: [] } });
    await present(NOW);
    expect(await raidOnPing(em, user, YARD, NOW)).toBeUndefined();
  });

  test("a player who is not online gets no raid", async () => {
    await recordRaidScreen(USER, YARD);
    expect(await raidOnPing(em, user, YARD, NOW)).toBeUndefined();
  });

  /** The ping read the yard whole or caught it up. */
  const touchedYard = () => db.fullReads + db.locks > 0;

  test("an idle player (no real action in 10 minutes) is not raided, and the yard is not read whole or caught up", async () => {
    await present(NOW);
    await redis.set(lastActionKey(USER), String(NOW - 11 * 60));
    const before = structuredClone(db.row);

    expect(await raidOnPing(em, user, YARD, NOW)).toBeUndefined();
    expect(touchedYard()).toBe(false);
    expect(db.row).toEqual(before);
  });

  test("nor is a player with an in-game check pending", async () => {
    await present(NOW);
    await redis.set(challengeKey(USER), "1");

    expect(await raidOnPing(em, user, YARD, NOW)).toBeUndefined();
    expect(touchedYard()).toBe(false);
  });

  test("nor a yard under attack", async () => {
    db.row = rowOf({ attackid: 42, attacks: [{ starttime: NOW - 30 }] });
    await present(NOW);

    expect(await raidOnPing(em, user, YARD, NOW)).toBeUndefined();
    expect(touchedYard()).toBe(false);
  });

  test("Moloch's emergence holds wild raids back until its fifth raid (Inferno on, Town Hall 5+)", async () => {
    const saved = process.env.INFERNO_ENABLED;
    process.env.INFERNO_ENABLED = "on";
    try {
      db.row = rowOf({ thlevel: 10, tutorialstage: 205 });
      db.inferno = { userid: USER, emergence_level: 2 };
      await present(NOW);
      expect(await raidOnPing(em, user, YARD, NOW)).toBeUndefined();
      expect(touchedYard()).toBe(false);

      db.inferno = { userid: USER, emergence_level: 5 };
      expect(await raidOnPing(em, user, YARD, NOW)).toMatchObject({ phase: "warning" });
    } finally {
      if (saved === undefined) delete process.env.INFERNO_ENABLED;
      else process.env.INFERNO_ENABLED = saved;
    }
  });

  test("a repair not done yet is left to finish; once it is, the ping catches it up and warns", async () => {
    // A level 1 Silo at 1 of 750 health heals 25 a second: whole after 30 s.
    const repairing = (savetime: number) =>
      rowOf({
        savetime,
        buildingdata: { ...structuredClone(OPEN_YARD), "5": { id: 5, t: 6, X: 120, Y: 120, l: 1, hp: 1, rE: 1 } },
        buildinghealthdata: { "5": 1 },
      });
    await present(NOW);

    db.row = repairing(NOW - 29);
    const before = structuredClone(db.row);
    expect(await raidOnPing(em, user, YARD, NOW)).toBeUndefined();
    expect(db.locks).toBe(0);
    expect(db.row).toEqual(before);

    db.row = repairing(NOW - 30);
    expect(await raidOnPing(em, user, YARD, NOW)).toMatchObject({ phase: "warning" });
    // The catch-up's, and the opening's mark for the gap to the next raid.
    expect(db.locks).toBe(2);
    expect(damagedBuildings(db.row as never)).toEqual([]);
  });

  test("a due player on the yard is warned, and the next ping shows the same raid", async () => {
    await present(NOW);
    const view = (await raidOnPing(em, user, YARD, NOW))!;
    expect(view).toMatchObject({ phase: "warning", attackAt: NOW + WARNING_SECONDS, warned: 0 });
    expect(Object.values(view.monsters).reduce((sum, count) => sum + count, 0)).toBeGreaterThan(0);
    expect("outcome" in view).toBe(false);
    expect((await raidOnPing(em, user, null, NOW + 30))!.id).toBe(view.id);
  });

  test("a forced frost raid (the test hook) warns as a mystery led by Krampus, and uses the flag up", async () => {
    const aiattacks = { ...(rowOf().aiattacks as object), frostForce: true };
    db.row = rowOf({ points: String(experiencePoints[44]), aiattacks });
    await present(NOW);
    const view = (await raidOnPing(em, user, YARD, NOW))!;
    expect(view).toMatchObject({ phase: "warning", tribe: "Frost", frost: true, mystery: true, champion: { t: 6, l: 6 } });
    expect(readSchedule(db.row!.aiattacks).frostForce).toBeUndefined();
  });

  test("a player who has met Frostmaw is warned of a frost raid openly", async () => {
    const aiattacks = { ...(rowOf().aiattacks as object), frostForce: true, frostmaw: { at: 1, raidId: "r_first" } };
    db.row = rowOf({ points: String(experiencePoints[44]), aiattacks });
    await present(NOW);
    const view = (await raidOnPing(em, user, YARD, NOW))!;
    expect(view.frost).toBe(true);
    expect(view.mystery).toBeUndefined();
    expect(readSchedule(db.row!.aiattacks).frostmaw).toEqual({ at: 1, raidId: "r_first" });
  });

  test("with no Frostmaw run on a raid is no frost raid; the test flag forces one at any level", async () => {
    db.row = rowOf({ points: String(experiencePoints[44]) });
    await present(NOW);
    expect((await raidOnPing(em, user, YARD, NOW))!.frost).toBeUndefined();
    await dropOpenRaid(USER, (await readOpenRaid(USER))!.id);
    db.row = rowOf({ aiattacks: { ...(rowOf().aiattacks as object), frostForce: true } });
    expect((await raidOnPing(em, user, YARD, NOW))!.frost).toBe(true);
    expect(readSchedule(db.row!.aiattacks).frostForce).toBeUndefined();
  });

  test("'Prepare defences' starts the countdown; the fight is refused until it runs out", async () => {
    await present(NOW);
    const view = (await raidOnPing(em, user, YARD, NOW))!;
    expect(await prepareRaid(USER, view.id, NOW)).toMatchObject({ warned: 1, attackAt: NOW + WARNING_SECONDS });
    expect(await refusal(startRaid(em, user, view.id, NOW + 10))).toEqual({ reason: "notYet", attackAt: NOW + WARNING_SECONDS });
  });

  test("'Engage now' makes it due now; a wrong id or none is refused", async () => {
    await present(NOW);
    const view = (await raidOnPing(em, user, YARD, NOW))!;
    expect((await engageRaid(USER, view.id, NOW + 20)).attackAt).toBe(NOW + 20);
    expect(await refusal(engageRaid(USER, "r_other", NOW))).toEqual({ reason: "noRaid" });
    expect(await refusal(engageRaid(USER, 5, NOW))).toEqual({ reason: "badRequest" });
  });
});

describe("the fight", () => {
  test(
    "is fought once at the start on the yard as it stood, and locks the yard",
    async () => {
      const { id, start } = await toFight();

      expect(start.raid).toMatchObject({ id, phase: "fighting", startedAt: NOW });
      expect(JSON.stringify(start)).not.toContain("digest");
      const open = (await readOpenRaid(USER))!;
      expect(open.phase).toBe("fighting");

      // The client replays what it was handed; the server's outcome is that very fight.
      const fresh = fightRaid({
        buildingdata: start.fight.yard.buildingdata as never,
        buildinghealthdata: start.fight.yard.buildinghealthdata,
        resources: start.fight.yard.resources as never,
        log: { v: 1, seed: start.fight.seed, events: start.fight.events },
        defence: start.fight.defence,
      });
      expect((open.outcome as { digest: string }).digest).toBe(fresh.digest);
      expect(start.fight.tick).toBe(fresh.ticks);

      expect(raidFighting(db.row!, NOW)).toBe(true);
      expect(readSchedule(db.row!.aiattacks).fight?.id).toBe(id);

      expect(await refusal(startRaid(em, user, id, NOW))).toEqual({ reason: "notWarning" });
    },
    FIGHT_TIMEOUT_MS
  );

  test(
    "defends with the player's running shop boosts, and gives the raiders none (beta.4)",
    async () => {
      db.row!.storedata = {
        TOD: { q: 1, s: NOW - 60, e: NOW + 3_600 },
        MDOD: { q: 1, s: NOW - 60, e: NOW + 3_600 },
        MOD: { q: 1, s: NOW - 90_000, e: NOW - 60 },
      };
      const { start } = await toFight();
      expect(start.fight.defence.buffs).toEqual({ defender: { towerDamage: 3_600, monsterArmour: 3_600 } });
    },
    FIGHT_TIMEOUT_MS
  );

  test(
    "runs outside any transaction: the yard's row is free meanwhile, held by a provisional fight lock",
    async () => {
      const id = await toStart();
      let started = false;
      const starting = startRaid(em, user, id, NOW).then((start) => {
        started = true;
        return start;
      });

      // The first transaction has committed: the yard is held, the row is not.
      await until(() => fightLock() !== undefined);
      expect(fightLock()).toEqual({ id, until: NOW + START_LOCK_SECONDS });
      expect(raidFighting(db.row!, NOW)).toBe(true);
      await setRaidPreference(em, user, 1);
      expect(started).toBe(false);

      const start = await starting;
      // The second transaction re-read the row: the preference written meanwhile stands.
      expect(readSchedule(db.row!.aiattacks).attackPreference).toBe(1);
      expect(fightLock()?.until).toBe(NOW + Math.ceil(start.fight.seconds) + 120);
      expect((await readOpenRaid(USER))?.phase).toBe("fighting");
    },
    FIGHT_TIMEOUT_MS
  );

  test(
    "two starts at once: one fight, and the second is refused",
    async () => {
      const id = await toStart();

      const [one, two] = await Promise.allSettled([startRaid(em, user, id, NOW), startRaid(em, user, id, NOW)]);

      const won = [one, two].filter((settled) => settled.status === "fulfilled");
      const lost = [one, two].filter((settled) => settled.status === "rejected");
      expect(won).toHaveLength(1);
      expect(lost).toHaveLength(1);
      expect((lost[0] as PromiseRejectedResult).reason.data).toEqual({ reason: "notWarning" });
      const open = (await readOpenRaid(USER))!;
      expect(open.phase).toBe("fighting");
      expect(open.fightSeconds).toBe((won[0] as PromiseFulfilledResult<{ fight: { seconds: number } }>).value.fight.seconds);
      expect(fightLock()?.id).toBe(id);
    },
    FIGHT_TIMEOUT_MS
  );

  test(
    "a yard load during the fight lifts its lock: the second transaction finds it gone, and the raid is called off",
    async () => {
      const id = await toStart();
      const starting = startRaid(em, user, id, NOW);

      await until(() => fightLock() !== undefined);
      // The load's session count, under the row lock, as `catchUpOwnerYard` does it.
      await em.transactional(async (tx) => {
        const locked = (await tx.findOne(Object, {}, { lockMode: LockMode.PESSIMISTIC_WRITE })) as never;
        countRaidSession(locked, NOW);
        await tx.flush();
      });

      expect(await refusal(starting)).toEqual({ reason: "noRaid" });
      expect(fightLock()).toBeUndefined();
      expect(raidFighting(db.row!, NOW)).toBe(false);
      expect(await readOpenRaid(USER)).toBeNull();
      // Still due: nothing landed, and the load counted its session.
      expect(readSchedule(db.row!.aiattacks)).toMatchObject({ nextAttack: NOW - 10, sessionsSinceLastAttack: 5, recent: [] });
    },
    FIGHT_TIMEOUT_MS
  );

  test(
    "starts when the fight comes back: the slot's wait and the worker's fight never shorten the yard's lock (B10-20)",
    async () => {
      const id = await toStart();
      standIn.fight = async (input) => {
        // The wait for a slot and the fight in the worker took 15 seconds.
        at(NOW + 15);
        return runner.fightRaidInWorker(input as never) as never;
      };
      const start = await startRaid(em, user, id, NOW);
      const open = (await readOpenRaid(USER))!;

      expect(start.raid.startedAt).toBe(NOW + 15);
      expect(open.startedAt).toBe(NOW + 15);
      // The yard stays locked as long as the raid's Redis entry lives, both from now.
      expect(fightLock()?.until).toBe(NOW + 15 + Math.ceil(start.fight.seconds) + FIGHT_GRACE_SECONDS);
      // The earliest finish the client is told is the server's own.
      expect(start.raid.finishFrom).toBe(earliestFinish(NOW + 15, start.fight.seconds));
    },
    FIGHT_TIMEOUT_MS
  );

  test("no replay slot free is busy, before the yard is touched; the raid stays in its warning", async () => {
    const id = await toStart();
    standIn.slot = async () => null;
    db.locks = 0;

    expect(await refusal(startRaid(em, user, id, NOW))).toEqual({ reason: "busy" });
    expect(db.locks).toBe(0);
    expect((await readOpenRaid(USER))?.phase).toBe("warning");
  });

  test("a fight the worker could not finish in time is busy: the yard is unlocked and the slot given back", async () => {
    const id = await toStart();
    let released = 0;
    standIn.slot = async () => () => released++;
    standIn.fight = async () => {
      throw new runner.ReplayTimeoutError(1);
    };

    expect(await refusal(startRaid(em, user, id, NOW))).toEqual({ reason: "busy" });
    expect(fightLock()).toBeUndefined();
    expect(released).toBe(1);
    expect((await readOpenRaid(USER))?.phase).toBe("warning");
  });

  test(
    "a provisional lock that lapsed before the fight came back is busy, and lifted",
    async () => {
      const id = await toStart();
      let fought!: () => void;
      const fightBegan = new Promise<void>((resolve) => (fought = resolve));
      standIn.fight = async (input) => {
        fought();
        // The fight outlasts the lock.
        at(NOW + START_LOCK_SECONDS);
        return runner.fightRaidInWorker(input as never) as never;
      };
      const starting = startRaid(em, user, id, NOW);
      await fightBegan;

      expect(await refusal(starting)).toEqual({ reason: "busy" });
      expect(fightLock()).toBeUndefined();
      expect((await readOpenRaid(USER))?.phase).toBe("warning");
    },
    FIGHT_TIMEOUT_MS
  );
});

describe("the finish", () => {
  test(
    "too early is refused with when it may come, and the raid stays open",
    async () => {
      const { id, finishFrom } = await toFight();
      expect(await refusal(finishRaid(em, user, id, NOW))).toEqual({ reason: "tooEarly", readyAt: finishFrom });
      expect((await readOpenRaid(USER))?.id).toBe(id);
    },
    FIGHT_TIMEOUT_MS
  );

  test(
    "with the game closed during the fight cancels it: nothing lands, the yard is unlocked, the raid still due",
    async () => {
      const { id, finishFrom } = await toFight();
      const before = structuredClone(db.row!);
      at(finishFrom);
      await redis.del(lastSeenKey(USER));

      expect(await refusal(finishRaid(em, user, id, finishFrom))).toEqual({ reason: "cancelled" });

      const schedule = readSchedule(db.row!.aiattacks);
      expect(schedule.fight).toBeUndefined();
      expect(schedule.nextAttack).toBe(NOW - 10);
      expect(schedule.recent).toEqual([]);
      expect(db.row!.resources).toEqual(before.resources);
      expect(db.row!.credits).toBe(100);
      expect(raidFighting(db.row!, finishFrom)).toBe(false);
      expect(await readOpenRaid(USER)).toBeNull();
    },
    FIGHT_TIMEOUT_MS
  );

  test(
    "a good defence lands once: 10 Shiny, the schedule starts again, a second finish applies nothing",
    async () => {
      const { id, finishFrom } = await toFight();
      const result = await finishOnTime(id, finishFrom);

      expect(result).toMatchObject({ id, defended: true, shiny: 10 });
      expect(result.health).toBeGreaterThanOrEqual(0.9);
      expect(db.row!.credits).toBe(110);
      const schedule = readSchedule(db.row!.aiattacks);
      expect(schedule.fight).toBeUndefined();
      expect(schedule).toMatchObject({ lastattack: NOW, nextAttack: NOW + RAID_PREFERENCES[0].waitSeconds, sessionsSinceLastAttack: 0, lastRaidId: id });
      expect(schedule.recent.map((raid) => raid.id)).toEqual([id]);
      expect(await readOpenRaid(USER)).toBeNull();

      const landed = structuredClone(db.row!);
      const again = await finishRaid(em, user, id, finishFrom + 5);
      expect(again).toMatchObject({ id, defended: true, shiny: 10, health: result.health, stolen: result.stolen });
      expect(db.row!.credits).toBe(110);
      expect(db.row!.resources).toEqual(landed.resources);
      expect(readSchedule(db.row!.aiattacks).recent).toHaveLength(1);
    },
    FIGHT_TIMEOUT_MS
  );

  test(
    "a poor defence pays nothing, steals no more than was there, and leaves every damaged building repairing",
    async () => {
      db.row = rowOf({ buildingdata: structuredClone(OPEN_YARD), resources: { r1: 500, r2: 500, r3: 500, r4: 500 } });
      const { id, finishFrom } = await toFight(OPEN_YARD_FALLS);
      const result = await finishOnTime(id, finishFrom);

      expect(result.defended).toBe(false);
      expect(result.shiny).toBe(0);
      expect(db.row!.credits).toBe(100);

      const bank = db.row!.resources as Record<string, number>;
      const buildings = db.row!.buildingdata as Record<string, { st?: number }>;
      for (const key of ["r1", "r2", "r3", "r4"]) expect(bank[key]).toBeGreaterThanOrEqual(0);
      for (const building of Object.values(buildings)) expect(building.st ?? 0).toBeGreaterThanOrEqual(0);
      expect(Object.values(result.stolen).reduce((sum, n) => sum + n, 0)).toBeGreaterThan(0);

      const damaged = damagedBuildings(db.row as never);
      expect(damaged.length).toBeGreaterThan(0);
      expect(damaged.every((damage) => damage.repairing)).toBe(true);
      expect(result.damaged).toEqual(damaged.map((damage) => damage.id));
    },
    FIGHT_TIMEOUT_MS
  );

  for (const on of [false, true]) {
    test(
      `with YARD_CLOCK_ATTACKS ${on ? "on, a building it hit keeps the time its upgrade had as the fight began" : "off, the upgrade of a building it hit runs on through the fight"}`,
      async () => {
        await withClock(on ? ["attacks"] : [], async () => {
          const buildingdata = Object.fromEntries(
            Object.entries(structuredClone(OPEN_YARD) as Record<string, Record<string, unknown>>).map(([id, one]) => [id, { ...one, cU: 9_000 }])
          );
          db.row = rowOf({ buildingdata: buildingdata as never });
          const { id, finishFrom } = await toFight(OPEN_YARD_FALLS);
          const began = structuredClone(db.row!.buildingdata) as Record<string, { cU: number }>;
          const from = Number(db.row!.savetime);
          await finishOnTime(id, finishFrom);

          const passed = Number(db.row!.savetime) - from;
          expect(passed).toBeGreaterThan(10);
          const hit = damagedBuildings(db.row as never).map((damage) => String(damage.id));
          const after = db.row!.buildingdata as Record<string, { cU?: number }>;
          expect(hit.length).toBeGreaterThan(0);
          for (const key of Object.keys(began)) {
            if (began[key]!.cU) expect(after[key]!.cU, key).toBe(began[key]!.cU - (on && hit.includes(key) ? 0 : passed));
          }
        });
      },
      FIGHT_TIMEOUT_MS
    );
  }
});

describe("the Krampus Skull Shrine from a frost raid (patch 12.6)", () => {
  /** A raid the sandbox holds, landed as the frost tribe's: after the chain, or its step `chainStep`. */
  const land = async (chainStep?: number, chainRun = NOW - DAY) => {
    redis.clear();
    at(NOW);
    db.row = rowOf({ researchdata: { b12: 2 } });
    const { id, finishFrom } = await toFight();
    const open = (await readOpenRaid(USER))!;
    const plan = { ...(open.plan as object), tribe: "Frost", ...(chainStep !== undefined && { chainStep, chainRun }) };
    await updateOpenRaid(USER, { ...open, plan: plan as never, tribe: "Frost" }, NOW, "fighting");
    return finishOnTime(id, finishFrom);
  };

  test(
    "a 90% hold after the chain pays it, and only once",
    async () => {
      db.trophyOpen = true;
      expect(await land()).toMatchObject({ tribe: "Frost", defended: true, decoration: 237 });
      expect(db.row!.researchdata).toEqual({ b12: 2, b237: 1 });
      expect((await land()).decoration).toBeUndefined();
      expect(db.row!.researchdata).toEqual({ b12: 2 });
    },
    FIGHT_TIMEOUT_MS * 2
  );

  test(
    "step 5 pays it; steps 3 and 4 do not",
    async () => {
      db.trophyOpen = true;
      expect((await land(4)).decoration).toBeUndefined();
      expect(db.trophyOpen).toBe(true);
      expect((await land(5)).decoration).toBe(237);
    },
    FIGHT_TIMEOUT_MS * 2
  );

  test(
    "the everyday Wasteland's step 5 counts on its own chain and pays no trophy",
    async () => {
      db.trophyOpen = true;
      db.everydaySteps = [];
      const landed = await land(5, EVERYDAY_RUN);
      expect(landed.defended).toBe(true);
      expect(landed.decoration).toBeUndefined();
      expect(db.trophyOpen).toBe(true);
      expect(db.everydaySteps).toEqual([5]);
    },
    FIGHT_TIMEOUT_MS
  );
});

describe("a frost raid landed by a yard load (beta 10)", () => {
  test(
    "the player's first still reveals Frostmaw, on the load's result and the late finish's",
    async () => {
      db.row = rowOf({
        points: String(experiencePoints[44]),
        buildingdata: structuredClone(OPEN_YARD),
        resources: { r1: 500, r2: 500, r3: 500, r4: 500 },
      });
      await present(NOW);
      const warning = (await raidOnPing(em, user, YARD, NOW))!;
      const open = (await readOpenRaid(USER))!;
      // A forced frost raid of a fixed seed, so the fight is the same on every run.
      const plan = planRaid({
        buildingdata: db.row!.buildingdata as never,
        resources: db.row!.resources as never,
        level: 45,
        preference: 0,
        seed: OPEN_YARD_FALLS,
        frost: "force",
      })!;
      expect(plan.frost).toBe(true);
      await updateOpenRaid(USER, { ...open, plan, seed: OPEN_YARD_FALLS, tribe: plan.tribe }, NOW, "warning");
      await engageRaid(USER, warning.id, NOW);
      const start = await startRaid(em, user, warning.id, NOW);
      const finishFrom = start.raid.finishFrom!;
      // The page reloaded mid-fight: the yard's load lands it.
      await present(finishFrom);
      const landed = await yardLoad(finishFrom + 3);
      expect(landed).toMatchObject({ id: warning.id, tribe: "Frost", reveal: true });
      expect(readSchedule(db.row!.aiattacks).frostmaw?.raidId).toBe(warning.id);
      expect((await finishRaid(em, user, warning.id, finishFrom + 6)).reveal).toBe(true);
    },
    FIGHT_TIMEOUT_MS
  );
});

describe("a yard load while the finish is on its way (patch 7.5, sol's review)", () => {
  test(
    "a load that beats the finish lands the raid on the yard it reads, and the late finish answers the same whole result",
    async () => {
      db.row = rowOf({ buildingdata: structuredClone(OPEN_YARD), resources: { r1: 500, r2: 500, r3: 500, r4: 500 } });
      const { id, finishFrom } = await toFight(OPEN_YARD_FALLS);
      // The raid screen kept the game open; "Back to yard" loads the yard first.
      await present(finishFrom);
      const landed = await yardLoad(finishFrom + 3);

      expect(landed).toMatchObject({ id, defended: false, shiny: 0 });
      expect(landed!.damaged.length).toBeGreaterThan(0);
      expect(await readOpenRaid(USER)).toBeNull();
      // The yard the load goes on to read has it: damaged buildings repairing, the lock gone, counted once.
      const damaged = damagedBuildings(db.row as never);
      expect(damaged.map((damage) => damage.id)).toEqual([...landed!.damaged]);
      expect(damaged.every((damage) => damage.repairing)).toBe(true);
      const schedule = readSchedule(db.row!.aiattacks);
      expect(schedule.fight).toBeUndefined();
      expect(schedule.recent.map((raid) => raid.id)).toEqual([id]);
      expect(schedule).toMatchObject({ lastRaidId: id, lastattack: NOW, sessionsSinceLastAttack: 1 });

      // The finish arrives afterwards: the same result, whole, and nothing lands twice.
      const after = structuredClone(db.row!);
      expect(await finishRaid(em, user, id, finishFrom + 6)).toEqual(landed!);
      expect(db.row!.resources).toEqual(after.resources);
      expect(readSchedule(db.row!.aiattacks).recent).toHaveLength(1);
    },
    FIGHT_TIMEOUT_MS
  );

  /**
   * A load and a finish for the same fight at once, `first` taking the yard's
   * row lock first: the row is held while both check the raid and queue for
   * the lock, then let go.
   */
  const race = async (first: "load" | "finish") => {
    const { id, finishFrom } = await toFight();
    await present(finishFrom);
    const release = await acquire();
    const queued = () => db.locks;
    const before = queued();
    const startLoad = () => yardLoad(finishFrom + 1);
    const startFinish = () => finishRaid(em, user, id, finishFrom + 1);
    const one = first === "load" ? startLoad() : startFinish();
    await until(() => queued() === before + 1);
    const two = first === "load" ? startFinish() : startLoad();
    await until(() => queued() === before + 2);
    // Both have seen the raid open and wait on the row: nothing has left Redis.
    expect(await readOpenRaid(USER)).not.toBeNull();
    release();
    const [a, b] = await Promise.all([one, two]);
    const [fromLoad, fromFinish] = first === "load" ? [a, b] : [b, a];
    return { id, fromLoad: fromLoad as Awaited<ReturnType<typeof yardLoad>>, fromFinish: fromFinish as Awaited<ReturnType<typeof finishRaid>> };
  };

  test(
    "the load takes the yard's lock first: it lands the raid, the finish waits and answers the same; Shiny once",
    async () => {
      const { id, fromLoad, fromFinish } = await race("load");
      expect(fromLoad).toMatchObject({ id, defended: true, shiny: 10 });
      expect(fromFinish).toEqual(fromLoad!);
      expect(db.row!.credits).toBe(110);
      expect(readSchedule(db.row!.aiattacks).recent).toHaveLength(1);
      expect(await readOpenRaid(USER)).toBeNull();
    },
    FIGHT_TIMEOUT_MS
  );

  test(
    "the finish takes the yard's lock first (sol's order): it lands the raid, the load answers the same; Shiny once",
    async () => {
      const { id, fromLoad, fromFinish } = await race("finish");
      expect(fromFinish).toMatchObject({ id, defended: true, shiny: 10 });
      expect(fromLoad).toEqual(fromFinish);
      expect(db.row!.credits).toBe(110);
      expect(readSchedule(db.row!.aiattacks).recent).toHaveLength(1);
      expect(await readOpenRaid(USER)).toBeNull();
    },
    FIGHT_TIMEOUT_MS
  );

  test(
    "Redis refusing to keep the whole result does not lose the landing: it stands, and a late finish answers it",
    async () => {
      const { id, finishFrom } = await toFight();
      await present(finishFrom);
      const setex = redis.setex;
      redis.setex = (async (key: string, ttl: number, value: string) => {
        if (key.startsWith("wild-raid-landed:")) throw new Error("Redis said no");
        return setex(key, ttl, value);
      }) as typeof redis.setex;
      try {
        const landed = await yardLoad(finishFrom + 1);
        expect(landed).toMatchObject({ id, shiny: 10 });
      } finally {
        redis.setex = setex;
      }
      expect(db.row!.credits).toBe(110);
      expect(readSchedule(db.row!.aiattacks).recent.map((raid) => raid.id)).toEqual([id]);
      expect(await readOpenRaid(USER)).toBeNull();
      // The late finish: the record `recent` keeps, without the damaged list.
      expect(await finishRaid(em, user, id, finishFrom + 4)).toMatchObject({ id, shiny: 10, defended: true });
      expect(db.row!.credits).toBe(110);
    },
    FIGHT_TIMEOUT_MS
  );

  test(
    "a landing the database fails on the load keeps the fight open: the finish after it lands it",
    async () => {
      const { id, finishFrom } = await toFight();
      await present(finishFrom);
      db.failFlushes = 1;
      expect(await yardLoad(finishFrom + 1)).toBeNull();

      // Not landed, and not cancelled by the load either: still there to land,
      // and the yard still locked for it, so nothing changes it before the
      // finish lands the fight on it (sol's third review).
      expect(db.row!.credits).toBe(100);
      expect(readSchedule(db.row!.aiattacks).recent).toEqual([]);
      expect((await readOpenRaid(USER))?.id).toBe(id);
      expect(fightLock()?.id).toBe(id);
      expect(raidFighting(db.row!, finishFrom + 1)).toBe(true);

      const result = await finishRaid(em, user, id, finishFrom + 3);
      expect(result).toMatchObject({ id, shiny: 10 });
      expect(db.row!.credits).toBe(110);
      expect(await readOpenRaid(USER)).toBeNull();
      expect(fightLock()).toBeUndefined();
    },
    FIGHT_TIMEOUT_MS
  );

  test(
    "a fight the finish called off never lands, even when Redis kept it (its drop failed) and presence came back",
    async () => {
      const { id, finishFrom } = await toFight();
      at(finishFrom);
      await redis.del(lastSeenKey(USER));
      const send = redis.send;
      redis.send = (async (command: string, args: string[]) => {
        if (command === "EVAL") throw new Error("Redis said no");
        return send(command, args);
      }) as typeof redis.send;
      try {
        expect(await refusal(finishRaid(em, user, id, finishFrom))).toEqual({ reason: "cancelled" });
      } finally {
        redis.send = send;
      }
      expect((await readOpenRaid(USER))?.id).toBe(id);
      expect(readSchedule(db.row!.aiattacks)).toMatchObject({ lastCancelledId: id, recent: [] });
      expect(fightLock()).toBeUndefined();

      // The game comes back and asks again: still called off, nothing lands, and the raid goes.
      await present(finishFrom + 5);
      expect(await refusal(finishRaid(em, user, id, finishFrom + 5))).toEqual({ reason: "cancelled" });
      expect(await yardLoad(finishFrom + 6)).toBeNull();
      expect(db.row!.credits).toBe(100);
      expect(readSchedule(db.row!.aiattacks).recent).toEqual([]);
      expect(await readOpenRaid(USER)).toBeNull();
    },
    FIGHT_TIMEOUT_MS
  );

  test(
    "a landing the database fails on the finish keeps the fight open: asking again lands it, once",
    async () => {
      const { id, finishFrom } = await toFight();
      await present(finishFrom);
      db.failFlushes = 1;
      await expect(finishRaid(em, user, id, finishFrom)).rejects.toThrow("the database went away");
      expect((await readOpenRaid(USER))?.id).toBe(id);
      expect(db.row!.credits).toBe(100);

      expect(await finishRaid(em, user, id, finishFrom + 2)).toMatchObject({ id, shiny: 10 });
      expect(await finishRaid(em, user, id, finishFrom + 3)).toMatchObject({ id, shiny: 10 });
      expect(db.row!.credits).toBe(110);
      expect(readSchedule(db.row!.aiattacks).recent).toHaveLength(1);
    },
    FIGHT_TIMEOUT_MS
  );

  test(
    "a reload before the finish could come still calls the fight off, as before (owner Q1)",
    async () => {
      const { id, finishFrom } = await toFight();
      const before = structuredClone(db.row!);
      await present(finishFrom - 1);
      expect(await yardLoad(finishFrom - 1)).toBeNull();

      expect(await readOpenRaid(USER)).toBeNull();
      expect(await refusal(finishRaid(em, user, id, finishFrom))).toEqual({ reason: "noRaid" });
      const schedule = readSchedule(db.row!.aiattacks);
      expect(schedule.recent).toEqual([]);
      expect(schedule.fight).toBeUndefined();
      expect(schedule.nextAttack).toBe(NOW - 10);
      expect(db.row!.credits).toBe(before.credits);
    },
    FIGHT_TIMEOUT_MS
  );

  test(
    "a game closed during the fight is not landed by the next load: the fight is cancelled, nothing lands",
    async () => {
      const { id, finishFrom } = await toFight();
      const before = structuredClone(db.row!);
      expect(await yardLoad(finishFrom + 30, true)).toBeNull();

      expect(await readOpenRaid(USER)).toBeNull();
      expect(await refusal(finishRaid(em, user, id, finishFrom + 31))).toEqual({ reason: "noRaid" });
      const schedule = readSchedule(db.row!.aiattacks);
      expect(schedule.recent).toEqual([]);
      expect(schedule.fight).toBeUndefined();
      expect(db.row!.resources).toEqual(before.resources);
      expect(db.row!.credits).toBe(before.credits);
    },
    FIGHT_TIMEOUT_MS
  );

  test(
    "a finish that lands first: the load after it lands nothing more",
    async () => {
      const { id, finishFrom } = await toFight();
      const result = await finishOnTime(id, finishFrom);
      expect(await yardLoad(finishFrom + 2)).toBeNull();
      expect(db.row!.credits).toBe(110);
      expect(readSchedule(db.row!.aiattacks).recent.map((raid) => raid.id)).toEqual([id]);
      expect(await finishRaid(em, user, id, finishFrom + 3)).toEqual(result);
    },
    FIGHT_TIMEOUT_MS
  );
});

describe("two tabs: a request that read the raid, then came late (patch 7.6, sol's fifth review)", () => {
  /** A raid opened after the first had gone: a Trojan Horse's fight, holding the yard. */
  const replacement = (now: number) =>
    ({
      id: "r_replacement",
      phase: "fighting",
      tribe: "Trojan",
      plan: { army: { C1: 4 } },
      seed: 99,
      attackAt: now,
      warned: 0,
      startedAt: now,
      fightSeconds: 120,
      outcome: { ticks: 1 },
    }) as const;

  test(
    "a 'Prepare defences' that read the warning while another tab started the fight changes nothing: the finish lands it",
    async () => {
      const id = await toStart();
      let started: Awaited<ReturnType<typeof startRaid>> | undefined;
      staleRead(async () => (started = await startRaid(em, user, id, NOW)));

      expect(await refusal(prepareRaid(USER, id, NOW))).toEqual({ reason: "noRaid" });

      expect(await readOpenRaid(USER)).toMatchObject({ id, phase: "fighting", startedAt: NOW });
      expect((await readOpenRaid(USER))?.outcome).toBeDefined();
      const result = await finishOnTime(id, started!.raid.finishFrom!);
      expect(result).toMatchObject({ id, defended: true, shiny: 10 });
      expect(db.row!.credits).toBe(110);
    },
    FIGHT_TIMEOUT_MS
  );

  test(
    "so does a late 'Engage now'",
    async () => {
      const id = await toStart();
      staleRead(() => startRaid(em, user, id, NOW));

      expect(await refusal(engageRaid(USER, id, NOW))).toEqual({ reason: "noRaid" });
      expect(await readOpenRaid(USER)).toMatchObject({ id, phase: "fighting" });
    },
    FIGHT_TIMEOUT_MS
  );

  test(
    "a late 'Prepare defences' for a raid fought and landed since leaves the raid opened after it alone",
    async () => {
      const id = await toStart();
      let after = 0;
      staleRead(async () => {
        const started = await startRaid(em, user, id, NOW);
        after = started.raid.finishFrom!;
        await finishOnTime(id, after);
        await openFightingRaid(USER, replacement(after), after);
      });
      expect(await refusal(prepareRaid(USER, id, NOW))).toEqual({ reason: "noRaid" });

      expect(strings.get(raidKey(USER))).toBe(JSON.stringify(replacement(after)));
      expect(readSchedule(db.row!.aiattacks).recent.map((raid) => raid.id)).toEqual([id]);
    },
    FIGHT_TIMEOUT_MS
  );

  test(
    "a late start of a raid fought and landed since neither takes over the raid opened after it nor lifts its lock",
    async () => {
      const id = await toStart();
      let after = 0;
      staleRead(async () => {
        const started = await startRaid(em, user, id, NOW);
        after = started.raid.finishFrom!;
        await finishOnTime(id, after);
        // The Trojan Horse springs: its fight is open and holds the yard.
        const horse = replacement(after);
        await openFightingRaid(USER, horse, after);
        const schedule = readSchedule(db.row!.aiattacks);
        db.row!.aiattacks = { ...schedule, fight: { id: horse.id, until: after + 300 } };
      });

      const answer = await refusal(startRaid(em, user, id, NOW));

      expect(answer).toEqual({ reason: "busy" });
      expect(strings.get(raidKey(USER))).toBe(JSON.stringify(replacement(after)));
      expect(readSchedule(db.row!.aiattacks).fight).toEqual({ id: "r_replacement", until: after + 300 });
    },
    FIGHT_TIMEOUT_MS
  );
});

describe("the gap between raids (owner, 2026-10-19)", () => {

  test("opening a raid marks the save, before anything can cancel it", async () => {
    await present(NOW);
    expect(await raidOnPing(em, user, YARD, NOW)).toBeDefined();
    expect(readSchedule(db.row!.aiattacks).lastOpenedAt).toBe(NOW);
  });

  test(
    "a reload during the fight: nothing lands, and no new raid comes until 3 hours after the first opened",
    async () => {
      const { id } = await toFight();
      at(NOW + 20);
      await yardLoad(NOW + 20);

      // The fight is called off and nothing landed (the yard as it was).
      expect(await readOpenRaid(USER)).toBeNull();
      expect(await refusal(finishRaid(em, user, id, NOW + 200))).toEqual({ reason: "noRaid" });
      expect(readSchedule(db.row!.aiattacks)).toMatchObject({ recent: [], lastOpenedAt: NOW });

      // Before the gap no ping opens another raid, however often the player loads the yard.
      for (const now of [NOW + 30, NOW + 60 * 60, NOW + RAID_MIN_GAP_SECONDS - 1]) {
        at(now);
        await yardLoad(now);
        await present(now);
        expect(await raidOnPing(em, user, YARD, now)).toBeUndefined();
      }
      expect(await readOpenRaid(USER)).toBeNull();

      // Once the gap is over the cancelled raid comes back.
      const later = NOW + RAID_MIN_GAP_SECONDS;
      at(later);
      await present(later);
      const next = await raidOnPing(em, user, YARD, later);
      expect(next?.phase).toBe("warning");
      expect(next?.id).not.toBe(id);
      expect(readSchedule(db.row!.aiattacks).lastOpenedAt).toBe(later);
    },
    FIGHT_TIMEOUT_MS
  );

  test("a warning cancelled because the game was closed counts too", async () => {
    await present(NOW);
    await raidOnPing(em, user, YARD, NOW);
    at(NOW + 600);
    await yardLoad(NOW + 600, true);
    expect(await readOpenRaid(USER)).toBeNull();

    await present(NOW + 600);
    expect(await raidOnPing(em, user, YARD, NOW + 600)).toBeUndefined();
  });
});

describe("the frequency choice", () => {
  test("sets the preference and times the next raid from the last", async () => {
    expect(await setRaidPreference(em, user, 1)).toEqual({ preference: 1, nextAttack: NOW - 3 * DAY + RAID_PREFERENCES[1].waitSeconds });
    expect(readSchedule(db.row!.aiattacks).attackPreference).toBe(1);
  });
});

describe("bought protection (owner, 2026-10-23)", () => {
  /** Protection for a day, bought in the shop as `buyProtection` records it. */
  const bought = (now: number): Row => ({ protected: now + DAY, storedata: { PRO1: { q: 1, s: now, e: now + DAY } } });

  test("pauses raids: none opens while it lasts, and one does once it is over", async () => {
    db.row = rowOf(bought(NOW));
    await present(NOW);
    expect(await raidOnPing(em, user, YARD, NOW)).toBeUndefined();
    expect(await readOpenRaid(USER)).toBeNull();

    const later = NOW + DAY;
    at(later);
    await present(later);
    expect((await raidOnPing(em, user, YARD, later))?.phase).toBe("warning");
  });

  test("free protection, after being attacked or a new player's, does not", async () => {
    db.row = rowOf({ protected: NOW + DAY, storedata: {} });
    await present(NOW);
    expect((await raidOnPing(em, user, YARD, NOW))?.phase).toBe("warning");
  });

  test("bought during the warning, calls the raid off: the next ping has none, and the start is refused", async () => {
    await present(NOW);
    const warning = (await raidOnPing(em, user, YARD, NOW))!;
    expect(warning.phase).toBe("warning");
    db.row = { ...db.row!, ...bought(NOW + 30) };

    at(NOW + 30);
    expect(await raidOnPing(em, user, YARD, NOW + 30)).toBeUndefined();
    expect(await readOpenRaid(USER)).toBeNull();
    expect(await refusal(startRaid(em, user, warning.id, NOW + 30))).toMatchObject({ reason: "noRaid" });
  });

  test("bought between the last ping and the start, the start calls it off", async () => {
    const id = await toStart();
    db.row = { ...db.row!, ...bought(NOW) };
    expect(await refusal(startRaid(em, user, id, NOW))).toMatchObject({ reason: "noRaid" });
    expect(await readOpenRaid(USER)).toBeNull();
    // Nothing held the yard for it.
    expect(fightLock()).toBeUndefined();
  });

  test(
    "a fight already started goes on",
    async () => {
      const { start } = await toFight();
      db.row = { ...db.row!, ...bought(NOW) };
      const seen = await raidOnPing(em, user, YARD, NOW);
      expect(seen?.id).toBe(start.raid.id);
      expect(seen?.phase).toBe("fighting");
    },
    FIGHT_TIMEOUT_MS
  );
});

describe("Moloch's emergence raid (docs/design/inferno.md §2.3, owner I14/R5)", () => {
  /** The wild raids' timetable as stored. */
  const timetable = () => {
    const { lastattack, nextAttack, sessionsSinceLastAttack, attackPreference, lastOpenedAt } = readSchedule(db.row!.aiattacks);
    return { lastattack, nextAttack, sessionsSinceLastAttack, attackPreference, lastOpenedAt };
  };

  /** Moloch's raid for cave level 1, opened as the load that raised the cave opens it, then started. */
  const molochFight = async () => {
    const raid = (await openEmergenceRaid(USER, db.row as never, 1, NOW))!;
    await present(NOW);
    const start = await startRaid(em, user, raid.id, NOW);
    return { id: raid.id, start, finishFrom: start.raid.finishFrom! };
  };

  test("its warning is due at once, the ping shows it, and no wild raid opens beside it", async () => {
    const raid = (await openEmergenceRaid(USER, db.row as never, 1, NOW))!;
    await present(NOW);
    const seen = await raidOnPing(em, user, YARD, NOW);
    expect(seen).toMatchObject({ id: raid.id, phase: "warning", tribe: "moloch", attackAt: NOW });
    expect(seen?.monsters).toEqual({ IC1: 2 });
    expect(timetable().lastOpenedAt).toBeUndefined();
  });

  test(
    "fought and landed through the raid routes: no Shiny, and the wild raids' timetable as it was",
    async () => {
      const before = timetable();
      const { id, start, finishFrom } = await molochFight();
      expect(start.raid).toMatchObject({ id, phase: "fighting", tribe: "moloch" });
      const result = await finishOnTime(id, finishFrom);
      expect(result).toMatchObject({ id, tribe: "moloch", shiny: 0 });
      expect(db.row!.credits).toBe(100);
      expect(timetable()).toEqual(before);
      const schedule = readSchedule(db.row!.aiattacks);
      expect(schedule.fight).toBeUndefined();
      expect(schedule.lastRaidId).toBe(id);
      expect(schedule.recent[0]).toMatchObject({ id, tribe: "moloch" });
      expect(await readOpenRaid(USER)).toBeNull();
    },
    FIGHT_TIMEOUT_MS
  );

  test(
    "landed: its stage is marked played, so the next load does not play it again, and the next rise waits from the landing (patch 7.12)",
    async () => {
      db.inferno = { userid: USER, emergence_level: 1, emergence_pending: 1 };
      const { id, finishFrom } = await molochFight();
      expect(db.inferno.emergence_pending).toBe(1);
      await finishOnTime(id, finishFrom);
      expect(db.inferno.emergence_pending).toBeNull();
      expect(db.inferno.emergence_last_at).toBe(finishFrom);
    },
    FIGHT_TIMEOUT_MS
  );

  test(
    "called off because the game was closed: its stage stays to be played (patch 7.12)",
    async () => {
      db.inferno = { userid: USER, emergence_level: 1, emergence_pending: 1 };
      const { id, finishFrom } = await molochFight();
      at(finishFrom);
      await redis.del(lastSeenKey(USER));
      expect(await refusal(finishRaid(em, user, id, finishFrom))).toEqual({ reason: "cancelled" });
      expect(db.inferno.emergence_pending).toBe(1);
    },
    FIGHT_TIMEOUT_MS
  );

  test(
    "bought protection stops neither the warning nor the start (Flash's UpgradePortal never looked)",
    async () => {
      db.row = rowOf({ protected: NOW + DAY, storedata: { PRO1: { q: 1, s: NOW, e: NOW + DAY } } });
      const raid = (await openEmergenceRaid(USER, db.row as never, 1, NOW))!;
      await present(NOW);
      expect((await raidOnPing(em, user, YARD, NOW))?.id).toBe(raid.id);
      const start = await startRaid(em, user, raid.id, NOW);
      expect(start.raid.phase).toBe("fighting");
    },
    FIGHT_TIMEOUT_MS
  );

  test(
    "quitting during the fight calls the raid off with nothing landed and the timetable as it was",
    async () => {
      const before = structuredClone(db.row!);
      const { id, finishFrom } = await molochFight();
      at(finishFrom);
      await redis.del(lastSeenKey(USER));
      expect(await refusal(finishRaid(em, user, id, finishFrom))).toEqual({ reason: "cancelled" });
      expect(db.row!.resources).toEqual(before.resources);
      expect(readSchedule(db.row!.aiattacks)).toMatchObject({ recent: [], nextAttack: NOW - 10, sessionsSinceLastAttack: 4 });
      expect(fightLock()).toBeUndefined();
      expect(await readOpenRaid(USER)).toBeNull();
    },
    FIGHT_TIMEOUT_MS
  );
});

/** Beta 10: what the alert is told of a threat-raised raid. */
describe("raidView: the threat's fields", () => {
  const open = (plan: Record<string, unknown>) =>
    ({ id: "r_t", phase: "warning", tribe: "Kozu", plan, seed: 1, attackAt: 100, warned: 0 }) as never;

  test("threat, sides (two or more) and the champion's type and level", () => {
    const view = raidView(
      open({ army: { C1: 3 }, threat: 9, sides: [0, 90, 180], champion: { t: 2, l: 2, pl: 0, leave: 9600 }, log: { v: 1, seed: 1, events: [] } }),
    );
    expect(view.threat).toBe(9);
    expect(view.sides).toBe(3);
    expect(view.champion).toEqual({ t: 2, l: 2 });
  });

  test("one side, no champion and a raid from before beta 10 say nothing of them", () => {
    const one = raidView(open({ army: { C1: 3 }, threat: 0, sides: [45], log: { v: 1, seed: 1, events: [] } }));
    expect(one.threat).toBe(0);
    expect(one.sides).toBeUndefined();
    expect(one.champion).toBeUndefined();
    const old = raidView(open({ army: { C1: 3 }, log: { v: 1, seed: 1, events: [] } }));
    expect(old.threat).toBeUndefined();
    expect(old.monsters).toEqual({ C1: 3 });
  });
});
