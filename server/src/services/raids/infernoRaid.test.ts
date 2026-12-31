import { afterEach, beforeEach, describe, expect, mock, setSystemTime, test } from "bun:test";
import { LockMode, type EntityManager } from "@mikro-orm/core";
import { InfernoProgress } from "../../database/models/infernoprogress.model.js";
import type { User } from "../../database/models/user.model.js";
import { memoryRedis } from "../../testing/memoryRedis.js";

/**
 * Moloch's raids on the Inferno yard (beta 11, `infernoRaid.ts`,
 * `docs/design/wild-raids.md` §13): the ladder, the due rule on the Inferno
 * row's own clock, the landing's stakes, and the whole raid end to end on two
 * rows (the main row and the Inferno row) behind a stand-in entity manager.
 * The fight is the real one (`fightRaid`), run in process.
 */

const strings = new Map<string, string>();
const redis = memoryRedis(strings);

mock.module("../../server.js", () => ({
  postgres: { em: {} },
  redis,
}));

const REAL_RUNNER = "../base/combat/replayRunner.ts?real";
const runner = (await import(REAL_RUNNER)) as typeof import("../base/combat/replayRunner.js");
const { fightRaid } = await import("./raidFight.js");
/** A share of the yard every fight leaves standing, or null for the real fight's. */
const forcedShare: { value: number | null } = { value: null };
const fought: {
  kind?: string;
  resources?: unknown;
  bunkers?: unknown;
  outcome?: Awaited<ReturnType<typeof fightRaid>>;
}[] = [];
mock.module("../base/combat/replayRunner.js", () => ({
  ...runner,
  reserveReplaySlot: async () => () => {},
  fightRaidInWorker: async (input: Parameters<typeof fightRaid>[0]) => {
    const entry: (typeof fought)[number] = { kind: input.kind, resources: input.resources, bunkers: input.defence?.bunkers };
    fought.push(entry);
    const real = await fightRaid(input);
    // The pit raid's tests may hold the yard whole (`forcedShare`).
    entry.outcome = forcedShare.value === null ? real : { ...real, health: {}, damage: 0, healthShare: forcedShare.value, destroyedIds: [] };
    return entry.outcome;
  },
}));

const { INFERNO_RAID_SWAP } = await import("../../config/InfernoRaidConfig.js");
const {
  INFERNO_RAID_TRIBE,
  KORATH_TYPE,
  countInfernoRaidSession,
  infernoArmy,
  infernoRaidDueCheck,
  infernoRaidForceAllowed,
  planInfernoRaid,
} = await import("./infernoRaid.js");
const { monsterStat } = await import("../../game-rules/combat/stats.js");
const { landInfernoRaid } = await import("./infernoRaidLanding.js");
const { engageRaid, finishRaid, forceInfernoRaid, raidOnPing, setRaidPreference, startRaid } = await import(
  "./raidFlow.js"
);
const { RAID_PREFERENCES, readSchedule } = await import("./raidSchedule.js");
const { WARNING_SECONDS, newRaidId, openRaid, readOpenRaid, recordRaidScreen } = await import("./raidStore.js");
const { lastActionKey, lastSeenKey } = await import("../user/online.js");
const { openEmergenceRaid } = await import("../inferno/emergenceRaid.js");
const { THREAT_FREE_TRIBES, raidThreatStep } = await import("./raidThreat.js");
const { pitRaidArmy } = await import("./pitRaid.js");

type Row = Record<string, unknown>;

const USER = 2503;
const MAIN_ID = 7;
const INFERNO_ID = 8;
const INFERNO_BASEID = "4163";
const NOW = 1_900_000_000;
const DAY = 24 * 60 * 60;
const INFERNO = { where: "inferno", planner: false } as const;
const YARD = { where: "yard", planner: false } as const;
const user = { userid: USER, save: { basesaveid: MAIN_ID } } as unknown as User;

/** An Inferno yard with nothing to defend it: the Under Hall, the four harvesters holding their fill, a pod. */
const OPEN_INFERNO: Row = {
  "1": { id: 1, t: 14, X: -100, Y: 0, l: 1 },
  "2": { id: 2, t: 1, X: 60, Y: 0, l: 1, st: 400 },
  "3": { id: 3, t: 2, X: 60, Y: 70, l: 1, st: 400 },
  "4": { id: 4, t: 3, X: -60, Y: 90, l: 1, st: 400 },
  "5": { id: 5, t: 4, X: -60, Y: -90, l: 1, st: 400 },
  "6": { id: 6, t: 6, X: 130, Y: 0, l: 3 },
};

/** A Compound (Housing Bunker) at level 5, beside the Under Hall. */
const COMPOUND_ID = 7;
const COMPOUND: Row = { id: COMPOUND_ID, t: 128, X: -100, Y: 80, l: 5 };
const WITH_COMPOUND: Row = { ...OPEN_INFERNO, [String(COMPOUND_ID)]: COMPOUND };
/** The Inferno row's `monsters` as live keeps it: the housing record, its monsters under `housed`. */
const LIVE_HOUSING = { h: [], hcc: [], hid: [], space: 0, hcount: 60, housed: { IC2: 60 } };

const PURSE = { r1: 5_000, r2: 5_000, r3: 5_000, r4: 5_000, r1max: 70_000, r2max: 70_000, r3max: 70_000, r4max: 70_000 };

/** A due Inferno schedule: 4 Inferno loads, its time come. */
const DUE = { v: 2, lastattack: NOW - 3 * DAY, nextAttack: NOW - 10, sessionsSinceLastAttack: 4, attackPreference: 0, recent: [] };
/** The main yard's own schedule, not due, at threat 5. */
const MAIN_NOT_DUE = {
  v: 2,
  lastattack: NOW - DAY,
  nextAttack: NOW + DAY,
  sessionsSinceLastAttack: 4,
  attackPreference: 0,
  recent: [],
  threat: 5,
};

const mainRow = (extra: Row = {}): Row => ({
  basesaveid: MAIN_ID,
  userid: USER,
  type: "main",
  baseid: "3502",
  baseid_inferno: Number(INFERNO_BASEID),
  mapversion: 2,
  wmid: 0,
  // Player level 1: the Inferno raid has no player level gate.
  points: "0",
  basevalue: "0",
  thlevel: 1,
  attackid: 0,
  attacks: [],
  protected: 0,
  savetime: NOW,
  credits: 100,
  aiattacks: structuredClone(MAIN_NOT_DUE),
  buildingdata: {},
  buildinghealthdata: {},
  resources: { r1: 100_000, r2: 100_000, r3: 100_000, r4: 100_000 },
  iresources: { ...PURSE },
  storedata: {},
  monsters: {},
  academy: {},
  champion: [],
  ...extra,
});

const infernoRow = (extra: Row = {}): Row => ({
  basesaveid: INFERNO_ID,
  userid: USER,
  type: "inferno",
  baseid: INFERNO_BASEID,
  points: "0",
  basevalue: "0",
  attackid: 0,
  attacks: [],
  protected: 0,
  savetime: NOW,
  credits: 0,
  damage: 0,
  aiattacks: structuredClone(DUE),
  buildingdata: structuredClone(OPEN_INFERNO),
  buildinghealthdata: {},
  resources: {},
  firedtraps: [],
  storedata: {},
  monsters: {},
  academy: {},
  champion: [],
  ...extra,
});

const db = { rows: [] as Row[], progress: null as Row | null };

const rowFor = (where: Record<string, unknown>): Row | undefined =>
  db.rows.find((row) =>
    where.basesaveid !== undefined
      ? row.basesaveid === where.basesaveid
      : where.baseid !== undefined
        ? row.baseid === String(where.baseid)
        : row.userid === where.userid && row.type === where.type
  );

/** One lock per row, queued as Postgres's are. */
const tails = new Map<unknown, Promise<void>>();
const acquire = (id: unknown): Promise<() => void> => {
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  const previous = tails.get(id) ?? Promise.resolve();
  tails.set(
    id,
    previous.then(() => held)
  );
  return previous.then(() => release);
};

const em = {
  async findOne(entity: unknown, where: Record<string, unknown>) {
    if (entity === InfernoProgress) return db.progress ? structuredClone(db.progress) : null;
    const row = rowFor(where);
    return row ? structuredClone(row) : null;
  },
  insertMany: async () => [],
  nativeDelete: async () => 0,
  getConnection: () => ({ execute: async () => [] }),
  count: async () => 0,
  async transactional<T>(cb: (fork: unknown) => Promise<T>): Promise<T> {
    const releases: (() => void)[] = [];
    const held = new Map<unknown, Row>();
    const pending = new Map<unknown, Row>();
    const fork = {
      async findOne(entity: unknown, where: Record<string, unknown>, options?: { lockMode?: LockMode }) {
        if (entity === InfernoProgress) return db.progress;
        const found = rowFor(where);
        if (!found) return null;
        const id = found.basesaveid;
        if (options?.lockMode === LockMode.PESSIMISTIC_WRITE && !held.has(id)) releases.push(await acquire(id));
        const entityRow = structuredClone(rowFor(where)!);
        held.set(id, entityRow);
        return entityRow;
      },
      async flush() {
        for (const [id, row] of held) pending.set(id, structuredClone(row));
      },
      transactional: (inner: (f: unknown) => Promise<unknown>) => inner(fork),
      execute: async () => [],
      create: (_entity: unknown, data: Row) => (db.progress = { ...data }),
      persist: () => {},
    };
    try {
      const result = await cb(fork);
      for (const [id, row] of pending) db.rows = db.rows.map((other) => (other.basesaveid === id ? row : other));
      return result;
    } finally {
      for (const release of releases) release();
    }
  },
} as unknown as EntityManager;

const main = () => rowFor({ basesaveid: MAIN_ID })!;
const inferno = () => rowFor({ basesaveid: INFERNO_ID })!;
const at = (seconds: number) => setSystemTime(new Date(seconds * 1000));

/** The game open, the last ping from `screen`. */
const present = async (now: number, screen: { where: "yard" | "inferno" | "other"; planner: boolean } = INFERNO) => {
  await redis.set(lastSeenKey(USER), String(now));
  await redis.set(lastActionKey(USER), String(now));
  await recordRaidScreen(USER, screen);
};

const refusal = async (call: Promise<unknown>): Promise<Record<string, unknown>> => {
  try {
    await call;
  } catch (err) {
    return (err as { data: Record<string, unknown> }).data;
  }
  throw new Error("the call was not refused");
};

beforeEach(() => {
  process.env.INFERNO_ENABLED = "on";
  redis.clear();
  db.rows = [mainRow(), infernoRow()];
  db.progress = null;
  forcedShare.value = null;
  tails.clear();
  fought.length = 0;
  at(NOW);
});

afterEach(() => {
  process.env.INFERNO_ENABLED = "off";
  setSystemTime();
});

/** A fight's outcome, for the landing's own tests. */
const outcome = (extra: Record<string, unknown> = {}) =>
  ({
    ticks: 800,
    health: {},
    damage: 0,
    firedTraps: [],
    destroyedIds: [],
    defenderLoss: { r1: 0, r2: 0, r3: 0, r4: 0 },
    bankLoss: { r1: 0, r2: 0, r3: 0, r4: 0 },
    harvesterLoss: {},
    healthShare: 1,
    bunkerGarrisons: {},
    defenderChampions: [],
    creepsFlung: 10,
    creepsKilled: 10,
    digest: "x",
    ...extra,
  }) as never;

describe("the plan: the surface's sizing with Moloch's monsters", () => {
  const plan = (extra: Partial<Parameters<typeof planInfernoRaid>[0]> = {}) =>
    planInfernoRaid({ buildingdata: OPEN_INFERNO as never, infernoLevel: 20, seed: 7, ...extra })!;
  const room = (army: Readonly<Record<string, number>>) =>
    Object.entries(army).reduce((sum, [id, count]) => sum + count * monsterStat(id, "cStorage", 1), 0);

  test("each surface kind has an Inferno counterpart, and the swap keeps the housing space", () => {
    for (const [from, to] of Object.entries(INFERNO_RAID_SWAP)) {
      expect(to).toMatch(/^IC[1-8]$/);
      const { army } = infernoArmy({ [from]: 100 }, {});
      expect(Object.keys(army)).toEqual([to]);
      const wanted = 100 * monsterStat(from, "cStorage", 1);
      expect(Math.abs(room(army) - wanted)).toBeLessThanOrEqual(monsterStat(to, "cStorage", 1) / 2);
    }
    // One small monster never vanishes; two kinds turned into one add up.
    expect(infernoArmy({ C1: 1 }, {}).army).toEqual({ IC1: 1 });
    expect(Object.keys(infernoArmy({ C2: 10, C6: 10 }, {}).army)).toEqual(["IC2"]);
  });

  test("the threat's row gives the sides, drops and Korath, as on the surface", () => {
    for (const threat of [0, 4, 9, 10, 20]) {
      const step = raidThreatStep(threat);
      const one = plan({ threat });
      expect(one.tribe).toBe(INFERNO_RAID_TRIBE);
      expect(one.inferno).toBe(true);
      expect(one.threat).toBe(threat);
      expect(one.sides).toHaveLength(step.sides);
      expect(one.champion?.l ?? 0).toBe(step.championLevel);
      if (one.champion) expect(one.champion.t).toBe(KORATH_TYPE);
      for (const id of Object.keys(one.army)) expect(id).toMatch(/^IC[1-8]$/);
    }
    expect(plan({ threat: 9 }).champion).toBeUndefined();
    expect(plan({ threat: 10 }).champion?.l).toBe(1);
  });

  test("bigger with the threat and the player's choice; no threat given is 0", () => {
    expect(room(plan({ threat: 20 }).army)).toBeGreaterThan(room(plan().army));
    expect(room(plan({ preference: 1 }).army)).toBeGreaterThanOrEqual(room(plan().army));
    expect(room(plan({ preference: -1 as never }).army)).toBeLessThanOrEqual(room(plan({ preference: 1 }).army));
    expect(plan()).toEqual(plan({ threat: 0 }));
  });

  test("the raiders carry no level of their own (they fight at the player's), and go home in the end", () => {
    const { events } = plan().log;
    expect(events.every((event) => event.level === undefined)).toBe(true);
    expect(events.some((event) => event.retreat)).toBe(true);
  });

  test("a yard with nothing standing has no raid", () => {
    expect(planInfernoRaid({ buildingdata: {} as never, infernoLevel: 10, seed: 1 })).toBeNull();
  });

  test("an old Inferno record never counts towards a threat to start at", () => {
    expect(THREAT_FREE_TRIBES.has(INFERNO_RAID_TRIBE)).toBe(true);
    const recent = [{ id: "r", tribe: INFERNO_RAID_TRIBE, at: NOW, health: 100, shiny: 10, defended: true }];
    expect(readSchedule({ v: 2, lastattack: NOW, recent } as never).threat).toBe(0);
  });
});

describe("the due rule (own clock, Inferno yard only)", () => {
  const facts = (extra: Partial<Parameters<typeof infernoRaidDueCheck>[0]> = {}) => ({
    save: { ...infernoRow() } as never,
    now: NOW,
    marks: { lastSeen: NOW, lastAction: NOW, challengePending: false } as never,
    screen: INFERNO,
    underAttack: false,
    raidOpen: false,
    ...extra,
  });

  test("due on the Inferno row's own schedule, whatever the main yard's", () => {
    expect(infernoRaidDueCheck(facts())).toBeNull();
  });

  test("never on any other row", () => {
    expect(infernoRaidDueCheck(facts({ save: mainRow({ aiattacks: DUE }) as never }))).toBe("notInfernoYard");
  });

  test("4 Inferno loads since the last raid, and its time come", () => {
    expect(infernoRaidDueCheck(facts({ save: infernoRow({ aiattacks: { ...DUE, sessionsSinceLastAttack: 3 } }) as never }))).toBe("sessions");
    expect(infernoRaidDueCheck(facts({ save: infernoRow({ aiattacks: { ...DUE, nextAttack: NOW + 5 } }) as never }))).toBe("notYet");
    expect(
      infernoRaidDueCheck(facts({ save: infernoRow({ aiattacks: { ...DUE, lastOpenedAt: NOW - 60 } }) as never }))
    ).toBe("tooSoon");
  });

  test("only while online and looking at the Inferno yard with the Planner closed", () => {
    expect(infernoRaidDueCheck(facts({ screen: YARD }))).toBe("screen");
    expect(infernoRaidDueCheck(facts({ screen: { where: "inferno", planner: true } }))).toBe("screen");
    expect(infernoRaidDueCheck(facts({ screen: null }))).toBe("screen");
    expect(infernoRaidDueCheck(facts({ marks: { lastSeen: null, lastAction: null, challengePending: false } as never }))).toBe("offline");
  });

  test("never with a raid of any kind open, under a player's attack, or with anything damaged", () => {
    expect(infernoRaidDueCheck(facts({ raidOpen: true }))).toBe("raidOpen");
    expect(infernoRaidDueCheck(facts({ underAttack: true }))).toBe("underAttack");
    const hurt = infernoRow({ buildinghealthdata: { "2": 1 } });
    expect(infernoRaidDueCheck(facts({ save: hurt as never }))).toBe("damaged");
  });

  test("an Inferno load counts a session on the Inferno row with the player's choice, and starts the clock", () => {
    const row = infernoRow({ aiattacks: {} });
    countInfernoRaidSession(row as never, 1, NOW);
    const schedule = readSchedule(row.aiattacks);
    expect(schedule.sessionsSinceLastAttack).toBe(1);
    expect(schedule.attackPreference).toBe(1);
    // Never raided: due a minute into the session, once the loads are in.
    expect(schedule.nextAttack).toBe(NOW + 60);
    // Not on the main row.
    const other = mainRow();
    countInfernoRaidSession(other as never, 1, NOW);
    expect(other.aiattacks).toEqual(MAIN_NOT_DUE);
  });

  test("the test hook is off on live", () => {
    expect(infernoRaidForceAllowed({ ENV: "prod" } as never)).toBe(false);
    expect(infernoRaidForceAllowed({ ENV: "prod", INFERNO_RAID_TEST: "1" } as never)).toBe(true);
    expect(infernoRaidForceAllowed({ ENV: "local" } as never)).toBe(true);
  });
});

describe("the landing (stakes as on the surface)", () => {
  const land = (extra: Record<string, unknown>, mainExtra: Row = {}, yardExtra: Row = {}) => {
    const m = mainRow(mainExtra);
    const y = infernoRow(yardExtra);
    const result = landInfernoRaid(
      m as never,
      y as never,
      { id: "r_x", tribe: INFERNO_RAID_TRIBE, startedAt: NOW, outcome: outcome(extra) },
      NOW
    );
    return { m, y, result };
  };

  test("10 Shiny at 90%+, to the main row; none below", () => {
    const good = land({ healthShare: 0.9 });
    expect(good.result.defended).toBe(true);
    expect(good.result.shiny).toBe(10);
    expect(good.m.credits).toBe(110);
    expect(good.y.credits).toBe(0);
    const poor = land({ healthShare: 0.899 });
    expect(poor.result.defended).toBe(false);
    expect(poor.result.shiny).toBe(0);
    expect(poor.m.credits).toBe(100);
  });

  test("Bone, Coal, Sulfur and Magma out of the unbanked harvesters and the purse, never more than held", () => {
    const { m, y, result } = land({
      harvesterLoss: { "2": 150, "3": 9_999, "1": 500 },
      bankLoss: { r1: 1_000, r2: 0, r3: 9_999_999, r4: 0 },
    });
    // Harvester 2 (Bone) gave 150 of 400, harvester 3 (Coal) all its 400; the Under Hall stores nothing.
    expect((y.buildingdata as Record<string, Row>)["2"]!.st).toBe(250);
    expect((y.buildingdata as Record<string, Row>)["3"]!.st).toBe(0);
    expect((y.buildingdata as Record<string, Row>)["1"]!.st).toBeUndefined();
    // The purse: 1,000 Bone, and all 5,000 Sulfur (it held no more); caps kept.
    expect(m.iresources).toEqual({ ...PURSE, r1: 4_000, r3: 0 });
    expect(result.stolen).toEqual({ r1: 1_150, r2: 400, r3: 5_000, r4: 0 });
    // The surface's own resources are never touched.
    expect(m.resources).toEqual(mainRow().resources);
    expect(result.inferno).toBe(true);
  });

  test("damaged buildings repair afterwards", () => {
    const { y, result } = land({ healthShare: 0.5, health: { "2": 10, "6": 0 } });
    expect([...result.damaged].sort()).toEqual([2, 6]);
    const buildings = y.buildingdata as Record<string, Row>;
    expect(buildings["2"]!.rE).toBe(1);
    expect(buildings["6"]!.rE).toBe(1);
    expect(buildings["3"]!.rE).toBeUndefined();
  });

  test("kept on the Inferno row's own schedule; its own threat moves one step, the main schedule untouched", () => {
    const { m, y, result } = land({ healthShare: 0.95 });
    const schedule = readSchedule(y.aiattacks);
    expect(schedule.lastattack).toBe(NOW);
    expect(schedule.nextAttack).toBe(NOW + RAID_PREFERENCES[0].waitSeconds);
    expect(schedule.sessionsSinceLastAttack).toBe(0);
    expect(schedule.recent[0]).toMatchObject({ id: "r_x", tribe: INFERNO_RAID_TRIBE, shiny: 10, defended: true });
    expect(result.threat).toBe(0);
    expect(result.nextThreat).toBe(1);
    expect(schedule.threat).toBe(1);
    expect(m.aiattacks).toEqual(MAIN_NOT_DUE);
    // Below 90%: one back, never under 0.
    const at = (threat: number) => land({ healthShare: 0.89 }, {}, { aiattacks: { ...DUE, threat } });
    expect(readSchedule(at(5).y.aiattacks).threat).toBe(4);
    expect(readSchedule(at(0).y.aiattacks).threat).toBe(0);
  });
});

describe("the Compound's monsters at the landing (patch 11.1)", () => {
  const land = (extra: Record<string, unknown>) => {
    const y = infernoRow({ buildingdata: structuredClone(WITH_COMPOUND), monsters: structuredClone(LIVE_HOUSING) });
    const result = landInfernoRaid(
      mainRow() as never,
      y as never,
      { id: "r_x", tribe: INFERNO_RAID_TRIBE, startedAt: NOW, outcome: outcome(extra) },
      NOW
    );
    return { monsters: y.monsters as Record<string, unknown>, result };
  };

  test("a standing Compound the fight returned no garrison for keeps all its monsters", () => {
    const { monsters, result } = land({ health: { "2": 10 }, bunkerGarrisons: {} });
    expect(monsters).toEqual(LIVE_HOUSING);
    expect(result.housedLost).toBe(0);
  });

  test("a fallen Compound loses them all", () => {
    const { monsters, result } = land({ health: { [String(COMPOUND_ID)]: 0 }, bunkerGarrisons: {} });
    expect(monsters).toEqual({ ...LIVE_HOUSING, housed: {} });
    expect(result.housedLost).toBe(60);
  });

  test("a garrison returned with fewer monsters keeps only the survivors", () => {
    const { monsters, result } = land({ bunkerGarrisons: { [COMPOUND_ID]: { IC2: 22 } } });
    expect(monsters).toEqual({ ...LIVE_HOUSING, housed: { IC2: 22 } });
    expect(result.housedLost).toBe(38);
  });
});

describe("an Inferno raid end to end", () => {
  /** Ping from the Inferno yard, "Engage now", start: the raid in its fight. */
  const toFight = async () => {
    await present(NOW);
    const warning = (await raidOnPing(em, user, INFERNO, NOW))!;
    await engageRaid(USER, warning.id, NOW);
    const start = await startRaid(em, user, warning.id, NOW);
    return { warning, start };
  };

  test("opens on the Inferno yard's ping: Moloch's army at the row's own threat, the clock on the Inferno row", async () => {
    await present(NOW);
    const view = (await raidOnPing(em, user, INFERNO, NOW))!;
    expect(view).toMatchObject({ phase: "warning", tribe: INFERNO_RAID_TRIBE, inferno: true, attackAt: NOW + WARNING_SECONDS });
    expect(view.threat).toBe(0);
    expect(Object.keys(view.monsters).every((id) => id.startsWith("IC"))).toBe(true);
    expect(readSchedule(inferno().aiattacks).lastOpenedAt).toBe(NOW);
    expect(readSchedule(main().aiattacks).lastOpenedAt).toBeUndefined();
  });

  test("off with the Inferno off", async () => {
    process.env.INFERNO_ENABLED = "off";
    await present(NOW);
    expect(await raidOnPing(em, user, INFERNO, NOW)).toBeUndefined();
  });

  test("an Inferno ping never opens a surface raid, nor a main yard ping an Inferno raid", async () => {
    // The surface due, the Inferno not.
    db.rows = [
      mainRow({ aiattacks: { ...DUE, threat: 5 }, points: "999999999", mapversion: 2 }),
      infernoRow({ aiattacks: { ...DUE, nextAttack: NOW + DAY } }),
    ];
    await present(NOW);
    expect(await raidOnPing(em, user, INFERNO, NOW)).toBeUndefined();
    expect(await readOpenRaid(USER)).toBeNull();
    // The Inferno due, the surface not.
    db.rows = [mainRow(), infernoRow()];
    await present(NOW, YARD);
    expect(await raidOnPing(em, user, YARD, NOW)).toBeUndefined();
    expect(await readOpenRaid(USER)).toBeNull();
  });

  test("never while a surface raid or Moloch's emergence raid is open, and no surface raid while it is", async () => {
    await present(NOW);
    const surface = { id: newRaidId(), phase: "warning" as const, tribe: "Kozu", plan: {}, seed: 1, attackAt: NOW + 300, warned: 0 as const };
    await openRaid(USER, surface, NOW);
    expect((await raidOnPing(em, user, INFERNO, NOW))?.id).toBe(surface.id);
    redis.clear();

    await present(NOW);
    const emergence = (await openEmergenceRaid(USER, { points: "0", basevalue: "0" }, 1, NOW))!;
    expect((await raidOnPing(em, user, INFERNO, NOW))?.id).toBe(emergence.id);
    redis.clear();

    // An Inferno raid open: the main yard's ping, with its own raid due, opens none.
    await present(NOW);
    const opened = (await raidOnPing(em, user, INFERNO, NOW))!;
    db.rows = [mainRow({ aiattacks: { ...DUE, threat: 5 }, points: "999999999" }), inferno()];
    await present(NOW, YARD);
    expect((await raidOnPing(em, user, YARD, NOW))?.id).toBe(opened.id);
    expect((await readOpenRaid(USER))?.tribe).toBe(INFERNO_RAID_TRIBE);
  });

  test("fought on the Inferno yard (its kind, its purse); the Inferno row is locked, not the main", async () => {
    const { start } = await toFight();
    expect(fought[0]?.kind).toBe("inferno");
    expect(start.fight.yard.resources).toEqual({ r1: 5_000, r2: 5_000, r3: 5_000, r4: 5_000 });
    expect(start.raid.inferno).toBe(true);
    expect(readSchedule(inferno().aiattacks).fight?.id).toBe(start.raid.id);
    expect(readSchedule(main().aiattacks).fight).toBeUndefined();
  });

  test("lands: Inferno resources taken, buildings repairing, recorded on the Inferno row, no threat change", async () => {
    const { start } = await toFight();
    const from = start.raid.finishFrom!;
    at(from);
    await present(from);
    const result = await finishRaid(em, user, start.raid.id, from);
    expect(result.inferno).toBe(true);
    expect(result.tribe).toBe(INFERNO_RAID_TRIBE);
    // The open yard falls: no Shiny, something taken, buildings damaged and repairing.
    expect(result.defended).toBe(false);
    expect(result.shiny).toBe(0);
    expect(Object.values(result.stolen).reduce((sum, n) => sum + n, 0)).toBeGreaterThan(0);
    expect(result.damaged.length).toBeGreaterThan(0);
    const buildings = inferno().buildingdata as Record<string, Row>;
    for (const id of result.damaged) expect(buildings[String(id)]!.rE).toBe(1);
    // What the purse lost is what the result says it lost, less the harvesters' part.
    const purse = main().iresources as Record<string, number>;
    for (const key of ["r1", "r2", "r3", "r4"] as const) expect(purse[key]).toBeLessThanOrEqual(PURSE[key]);
    // The surface's resources, Shiny and schedule (its threat) untouched.
    expect(main().resources).toEqual(mainRow().resources);
    expect(main().credits).toBe(100);
    expect(main().aiattacks).toEqual(MAIN_NOT_DUE);
    const schedule = readSchedule(inferno().aiattacks);
    expect(schedule.lastRaidId).toBe(start.raid.id);
    expect(schedule.fight).toBeUndefined();
    expect(schedule.recent[0]?.tribe).toBe(INFERNO_RAID_TRIBE);
    // A late finish answers the same.
    expect((await finishRaid(em, user, start.raid.id, from + 5)).id).toBe(start.raid.id);
  }, 60_000);

  test("quitting cancels it: nothing lands, the Inferno yard unlocked, the raid still due", async () => {
    const { start } = await toFight();
    const from = start.raid.finishFrom!;
    at(from);
    await redis.del(lastSeenKey(USER));
    expect((await refusal(finishRaid(em, user, start.raid.id, from))).reason).toBe("cancelled");
    // The purse as it was (its caps follow the yard's pods, `syncInfernoCap`).
    expect(main().iresources).toMatchObject({ r1: 5_000, r2: 5_000, r3: 5_000, r4: 5_000 });
    const stored = (inferno().buildingdata ?? {}) as Record<string, Row>;
    for (const [key, building] of Object.entries(OPEN_INFERNO)) {
      expect(stored[key]?.st).toBe((building as Row).st);
      expect(stored[key]?.rE).toBeUndefined();
    }
    const schedule = readSchedule(inferno().aiattacks);
    expect(schedule.lastCancelledId).toBe(start.raid.id);
    expect(schedule.fight).toBeUndefined();
    expect(schedule.lastattack).toBe(DUE.lastattack);
    expect(await readOpenRaid(USER)).toBeNull();
  }, 60_000);

  test("the Compound's housed monsters defend, as live keeps them (patch 11.1); the landing keeps what the fight left", async () => {
    db.rows = [mainRow(), infernoRow({ buildingdata: structuredClone(WITH_COMPOUND), monsters: structuredClone(LIVE_HOUSING) })];
    const { start } = await toFight();
    // The fight was given the Compound's 60 Zagnoids, and the client is served the same.
    expect(fought[0]?.bunkers).toEqual({ [COMPOUND_ID]: { IC2: 60 } });
    expect(start.fight.defence.bunkers).toEqual({ [COMPOUND_ID]: { IC2: 60 } });
    // The fight reports what the Compound holds afterwards.
    const after = fought[0]!.outcome!;
    expect(Object.keys(after.bunkerGarrisons)).toEqual([String(COMPOUND_ID)]);

    const from = start.raid.finishFrom!;
    at(from);
    await present(from);
    const result = await finishRaid(em, user, start.raid.id, from);
    const stood = Number(after.health[String(COMPOUND_ID)] ?? 1) > 0;
    const kept = stood ? (after.bunkerGarrisons[COMPOUND_ID]?.IC2 ?? 0) : 0;
    const monsters = inferno().monsters as Record<string, unknown>;
    // The rest of the housing record stays (the load's catch-up may have moved its clocks).
    expect(monsters).toMatchObject({ h: [], hid: [], hcc: [], housed: kept > 0 ? { IC2: kept } : {} });
    expect(result.housedLost).toBe(60 - kept);
  }, 60_000);

  test("the more / same / less choice retimes the Inferno clock too", async () => {
    db.rows = [mainRow(), infernoRow({ aiattacks: { ...DUE, nextAttack: NOW + DAY } })];
    await setRaidPreference(em, user, 1);
    const schedule = readSchedule(inferno().aiattacks);
    expect(schedule.attackPreference).toBe(1);
    expect(schedule.nextAttack).toBe(DUE.lastattack + RAID_PREFERENCES[1].waitSeconds);
  });

  test("the test hook makes the Inferno raid due now, on the Inferno row only", async () => {
    db.rows = [mainRow(), infernoRow({ aiattacks: { v: 2, lastattack: NOW - 60, sessionsSinceLastAttack: 0, attackPreference: 0, recent: [], lastOpenedAt: NOW - 60 } })];
    const forced = await forceInfernoRaid(em, USER, NOW);
    expect(forced?.nextAttack).toBe(NOW);
    expect(infernoRaidDueCheck({ save: inferno() as never, now: NOW, marks: { lastSeen: NOW, lastAction: NOW, challengePending: false } as never, screen: INFERNO, underAttack: false, raidOpen: false })).toBeNull();
    expect(main().aiattacks).toEqual(MAIN_NOT_DUE);
    db.rows = [mainRow({ baseid_inferno: 0 })];
    expect(await forceInfernoRaid(em, USER, NOW)).toBeNull();
  });

  test("the test hook may plan the next raid for another Inferno level and threat, locally only, once", async () => {
    const saved = process.env.ENV;
    process.env.ENV = "local";
    try {
      expect(await forceInfernoRaid(em, USER, NOW, 99, 14)).toMatchObject({ infernoLevel: 99, threat: 14 });
      await present(NOW);
      const view = (await raidOnPing(em, user, INFERNO, NOW))!;
      expect(view.champion?.t).toBe(KORATH_TYPE);
      expect(view.threat).toBe(14);
      expect(view.sides).toBe(raidThreatStep(14).sides);
      expect(await redis.get(`inferno-raid-level:${USER}`)).toBeNull();
    } finally {
      process.env.ENV = saved;
    }
  });
});

describe("The Cinder Pit raid (beta 12, pitRaid.ts)", () => {
  /** The open yard with its Under Hall at 3: the pit raid waits for it. */
  const HALL_3: Row = { ...structuredClone(OPEN_INFERNO), "1": { id: 1, t: 14, X: -100, Y: 0, l: 3 } };
  /** An Inferno schedule not due for days. */
  const NOT_DUE = { v: 2, lastattack: NOW - DAY, nextAttack: NOW + 3 * DAY, sessionsSinceLastAttack: 0, attackPreference: 0, recent: [] };
  const hall3 = (extra: Row = {}) => {
    db.rows = [mainRow(), infernoRow({ buildingdata: structuredClone(HALL_3), aiattacks: structuredClone(NOT_DUE), ...extra })];
  };
  const toFight = async () => {
    await present(NOW);
    const warning = (await raidOnPing(em, user, INFERNO, NOW))!;
    await engageRaid(USER, warning.id, NOW);
    const start = await startRaid(em, user, warning.id, NOW);
    const from = start.raid.finishFrom!;
    at(from);
    await present(from);
    return { warning, start, result: await finishRaid(em, user, start.raid.id, from), from };
  };

  test("comes at Under Hall 3 on the Inferno ping, whatever the clock, with its warning first", async () => {
    hall3();
    await present(NOW);
    const view = (await raidOnPing(em, user, INFERNO, NOW))!;
    expect(view).toMatchObject({ phase: "warning", tribe: INFERNO_RAID_TRIBE, inferno: true, pit: true, attackAt: NOW + WARNING_SECONDS });
    expect(view.monsters).toEqual(pitRaidArmy());
    // Opening it does not touch the raid clock.
    expect(readSchedule(inferno().aiattacks).lastOpenedAt).toBeUndefined();
  });

  test("not below Under Hall 3, nor once the pit is open: Moloch's other raids then", async () => {
    await present(NOW);
    expect((await raidOnPing(em, user, INFERNO, NOW))?.pit).toBeUndefined();
    redis.clear();
    hall3({ aiattacks: structuredClone(DUE) });
    db.progress = { userid: USER, pit_opened_at: new Date((NOW - DAY) * 1000) };
    await present(NOW);
    const view = (await raidOnPing(em, user, INFERNO, NOW))!;
    expect(view.pit).toBeUndefined();
    expect(view.inferno).toBe(true);
  });

  test("with INFERNO_NEXT off (beta 12 ships the pit hidden): no pit raid at Under Hall 3, Moloch's own raid comes", async () => {
    const before = process.env.INFERNO_NEXT;
    process.env.INFERNO_NEXT = "off";
    try {
      // Not due: nothing, where the pit raid would have come whatever the clock.
      hall3();
      await present(NOW);
      expect(await raidOnPing(em, user, INFERNO, NOW)).toBeUndefined();
      // Due: Moloch's Inferno raid, with the pit still sealed.
      redis.clear();
      hall3({ aiattacks: structuredClone(DUE) });
      await present(NOW);
      const view = (await raidOnPing(em, user, INFERNO, NOW))!;
      expect(view.pit).toBeUndefined();
      expect(view.inferno).toBe(true);
      expect(view.monsters).not.toEqual(pitRaidArmy());
      expect(db.progress?.pit_opened_at ?? null).toBeNull();
    } finally {
      process.env.INFERNO_NEXT = before;
    }
  });

  test("not on a damaged yard, nor off the Inferno yard or with the Planner open", async () => {
    hall3({ buildinghealthdata: { "2": 10 } });
    await present(NOW);
    expect(await raidOnPing(em, user, INFERNO, NOW)).toBeUndefined();
    hall3();
    await present(NOW, { where: "inferno", planner: true });
    expect(await raidOnPing(em, user, { where: "inferno", planner: true }, NOW)).toBeUndefined();
  });

  test("lost: nothing stolen, no Shiny, the clock untouched, the pit still sealed and the try counted", async () => {
    hall3();
    forcedShare.value = 0.5;
    const { start, result } = await toFight();
    expect(result).toMatchObject({ defended: false, shiny: 0, stolen: { r1: 0, r2: 0, r3: 0, r4: 0 }, inferno: true });
    expect(main().iresources).toMatchObject({ r1: PURSE.r1, r2: PURSE.r2, r3: PURSE.r3, r4: PURSE.r4 });
    expect(main().credits).toBe(100);
    const schedule = readSchedule(inferno().aiattacks);
    expect(schedule.lastattack).toBe(NOT_DUE.lastattack);
    expect(schedule.nextAttack).toBe(NOT_DUE.nextAttack);
    expect(schedule.lastRaidId).toBe(start.raid.id);
    expect(db.progress?.pit_opened_at ?? null).toBeNull();
    expect(db.progress?.pit_raid).toMatchObject({ tries: 1, best: 0.5 });
  }, 60_000);

  test("held with 90% standing: the pit opens", async () => {
    hall3();
    forcedShare.value = 0.93;
    const { result, from } = await toFight();
    expect(result.defended).toBe(true);
    expect(result.shiny).toBe(0);
    expect((db.progress?.pit_opened_at as Date).getTime()).toBe(from * 1000);
    expect(db.progress?.pit_raid).toMatchObject({ tries: 1, best: 0.93 });
    // And it never comes again.
    redis.clear();
    await present(from + 60);
    expect((await raidOnPing(em, user, INFERNO, from + 60))?.pit).toBeUndefined();
  }, 60_000);
});
