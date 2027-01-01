import { afterEach, beforeEach, describe, expect, mock, setSystemTime, test } from "bun:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { LockMode, type EntityManager } from "@mikro-orm/core";
import { InfernoProgress } from "../../../database/models/infernoprogress.model.js";
import type { User } from "../../../database/models/user.model.js";
import { experiencePoints } from "../../../game-data/stats/experiencePoints.js";
import { memoryRedis } from "../../../testing/memoryRedis.js";

/**
 * A wave event's wave end to end on the server (beta 10, Wild Monster
 * Invasion): "Next wave" fights it in the real replay worker and opens it,
 * `/raid/finish` lands it through the raid's own settle (`raidFlow.ts`) with
 * the wave's branch (`waveLanding.ts`), and a surrender lands only the
 * damage up to its tick. The database and Redis stand-ins are
 * `raidFlow.test.ts`'s.
 */

const strings = new Map<string, string>();
const redis = memoryRedis(strings);

mock.module("../../../server.js", () => ({
  postgres: { em: {} },
  redis,
}));

// The real replay runner; a test may let time pass while the worker fights (B10-20).
const REAL_RUNNER = "../../base/combat/replayRunner.ts?real";
const runner = (await import(REAL_RUNNER)) as typeof import("../../base/combat/replayRunner.js");
let duringFight: (() => void) | null = null;
mock.module("../../base/combat/replayRunner.js", () => ({
  ...runner,
  fightRaidInWorker: async (...args: Parameters<typeof runner.fightRaidInWorker>) => {
    const outcome = await runner.fightRaidInWorker(...args);
    duringFight?.();
    return outcome;
  },
}));

const { finishRaid } = await import("../../raids/raidFlow.js");
const { readSchedule } = await import("../../raids/raidSchedule.js");
const { dropOpenRaid, openFightingRaid, openRaid, readOpenRaid, recordRaidScreen, FIGHT_GRACE_SECONDS } = await import("../../raids/raidStore.js");
const { INFERNO_RAID_TRIBE } = await import("../../raids/infernoRaid.js");
const { lastActionKey, lastSeenKey } = await import("../../user/online.js");
const { memoryCoinStore, useCoinStore } = await import("../eventCoins.js");
const { RULES_VERSION } = await import("../../defences/rulesVersion.js");
const { answerWaveTalk, startNextWave, surrenderWave, readWaveStatus } = await import("./waveFight.js");
const { memoryWaveProgressStore, useWaveProgressStore } = await import("./waveProgress.js");
const { setWaveRuns, runId } = await import("./waveRuns.js");
const { landWave } = await import("./waveLanding.js");
const { ensureYardCopy } = await import("../yards/yardEventGate.js");

type Row = Record<string, unknown>;

const db = {
  row: null as Row | null,
  /** The player's `inferno_progress` row, or none. */
  inferno: null as Row | null,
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
  readFileSync(fileURLToPath(new URL("../../../../../web/test/fixtures/baseload-sandbox-yard.json", import.meta.url)), "utf8")
) as { buildingdata: Row; resources: Row };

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
  tutorialstage: 205,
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


const RUN = { event: "wmi1", startsAt: NOW - 60, endsAt: NOW + 7 * DAY };
const FIGHT_TIMEOUT_MS = 60_000;
let coins: ReturnType<typeof memoryCoinStore>;
let progress: ReturnType<typeof memoryWaveProgressStore>;
let undo: (() => void)[] = [];

beforeEach(async () => {
  strings.clear();
  db.row = rowOf();
  db.inferno = null;
  db.locks = 0;
  coins = memoryCoinStore();
  progress = memoryWaveProgressStore();
  const before = [useCoinStore(coins), useWaveProgressStore(progress)] as const;
  undo = [() => useCoinStore(before[0]), () => useWaveProgressStore(before[1])];
  setWaveRuns([RUN]);
  at(NOW);
  await present(NOW);
});

afterEach(() => {
  duringFight = null;
  undo.forEach((one) => one());
  setWaveRuns([]);
  setSystemTime();
});

describe("a wave through the raid machinery", () => {
  test(
    "Next wave fights wave 1 and opens it; the finish lands it with no theft, counts it and pays its Glimmers and totem once",
    async () => {
      const resources = structuredClone(db.row!.resources);
      const start = await startNextWave(em, user, NOW);
      expect(start.raid).toMatchObject({ phase: "fighting", tribe: "wave", monsters: { C2: 5 } });
      expect(start.wave).toMatchObject({ next: 1, beaten: 0 });
      const finishFrom = start.raid.finishFrom!;
      at(finishFrom);
      await present(finishFrom);
      const result = await finishRaid(em, user, start.raid.id, finishFrom);
      expect(result.stolen).toEqual({ r1: 0, r2: 0, r3: 0, r4: 0 });
      expect(result.shiny).toBe(0);
      expect(db.row!.resources).toEqual(resources);
      expect(result.wave).toMatchObject({ event: "wmi1", run: runId(RUN), wave: 1, beaten: true, next: 2, glimmers: 20, totem: { type: 121, level: 1 } });
      expect(coins.balances.get(USER)).toBe(20);
      expect((db.row!.researchdata as Record<string, unknown>)["bl121"]).toBe(1);
      expect(readSchedule(db.row!.aiattacks).fight).toBeUndefined();
      expect(await readOpenRaid(USER)).toBeNull();
      expect((await readWaveStatus(em, USER, finishFrom))?.next).toBe(2);
    },
    FIGHT_TIMEOUT_MS
  );

  test(
    "starts when the fight comes back, as a raid's start does (B10-20)",
    async () => {
      duringFight = () => at(NOW + 15);
      const start = await startNextWave(em, user, NOW);
      expect(start.raid.startedAt).toBe(NOW + 15);
      expect((await readOpenRaid(USER))?.startedAt).toBe(NOW + 15);
      expect(readSchedule(db.row!.aiattacks).fight?.until).toBe(NOW + 15 + Math.ceil(start.fight.seconds) + FIGHT_GRACE_SECONDS);
    },
    FIGHT_TIMEOUT_MS
  );

  test("refused with no wave event on, or with a raid already open", async () => {
    setWaveRuns([]);
    await expect(startNextWave(em, user, NOW)).rejects.toMatchObject({ data: { reason: "noEvent" } });
    setWaveRuns([RUN]);
    await startNextWave(em, user, NOW);
    await expect(startNextWave(em, user, NOW)).rejects.toMatchObject({ data: { reason: "raidOpen" } });
  }, FIGHT_TIMEOUT_MS);

  const moloch = { id: "r_pit", phase: "warning", tribe: INFERNO_RAID_TRIBE, plan: {}, seed: 1, attackAt: NOW + 300, warned: 0 } as const;

  test("Moloch's raid only waiting on the Inferno yard steps aside for a wave", async () => {
    setWaveRuns([RUN]);
    await openRaid(USER, moloch, NOW);
    const start = await startNextWave(em, user, NOW);
    expect((await readOpenRaid(USER))?.id).toBe(start.raid.id);
  }, FIGHT_TIMEOUT_MS);

  test("a raid being fought on the Inferno yard is named, and a raid waiting on the main yard still holds the wave", async () => {
    setWaveRuns([RUN]);
    await openFightingRaid(USER, { ...moloch, phase: "fighting", startedAt: NOW, fightSeconds: 60 }, NOW);
    await expect(startNextWave(em, user, NOW)).rejects.toMatchObject({ data: { reason: "raidOpenInferno" } });
    await dropOpenRaid(USER, moloch.id);
    await openRaid(USER, { ...moloch, tribe: "Kozu" }, NOW);
    await expect(startNextWave(em, user, NOW)).rejects.toMatchObject({ data: { reason: "raidOpen" } });
  });

  test("Brukkarg War's next wave is refused to a page that does not know his catapult, and nothing is used up", async () => {
    setWaveRuns([{ ...RUN, event: "brukwar" }]);
    const run = runId({ ...RUN, event: "brukwar" });
    progress.rows.set(`${USER}:${run}`, { beaten: 10, lost: 0 });
    const row = structuredClone(db.row);
    for (const stamp of [undefined, "360e219400be7aa3", 7]) {
      await expect(startNextWave(em, user, NOW, stamp)).rejects.toMatchObject({ data: { reason: "newVersion" } });
    }
    expect(db.row).toEqual(row);
    expect(db.locks).toBe(0);
    expect(await readOpenRaid(USER)).toBeNull();
    expect(await progress.read(em, USER, run)).toMatchObject({ beaten: 10, lost: 0 });
    // This page's own rules start wave 11, with its shot.
    const start = await startNextWave(em, user, NOW, RULES_VERSION);
    expect(start.wave.next).toBe(11);
    expect(start.fight.events.some((event) => "shot" in event)).toBe(true);
  }, FIGHT_TIMEOUT_MS);

  test(
    "a surrender lands the wave lost, with only the damage done up to its tick",
    async () => {
      progress.rows.set(`${USER}:${runId(RUN)}`, { beaten: 17, lost: 0 });
      const start = await startNextWave(em, user, NOW);
      const later = NOW + 4;
      at(later);
      await present(later);
      const result = await surrenderWave(em, user, start.raid.id, 4 * 80, later);
      expect(result.wave).toMatchObject({ wave: 18, beaten: false, surrendered: true, next: 18, glimmers: 0 });
      expect((await progress.read(em, USER, runId(RUN))).lost).toBe(1);
      expect(await readOpenRaid(USER)).toBeNull();
    },
    FIGHT_TIMEOUT_MS
  );

  test(
    "surrenders sent together take one replay worker: the rest are refused busy, and the wave is lost once (B10-03)",
    async () => {
      progress.rows.set(`${USER}:${runId(RUN)}`, { beaten: 17, lost: 0 });
      const start = await startNextWave(em, user, NOW);
      const later = NOW + 40;
      at(later);
      await present(later);
      const answers = await Promise.allSettled(
        [0, 1, 2, 3].map(() => surrenderWave(em, user, start.raid.id, 30 * 80, later))
      );
      const landed = answers.filter((answer) => answer.status === "fulfilled");
      const refused = answers.filter((answer) => answer.status === "rejected");
      expect(landed).toHaveLength(1);
      expect(refused).toHaveLength(3);
      for (const answer of refused) expect((answer as PromiseRejectedResult).reason).toMatchObject({ data: { reason: "busy" } });
      expect((await progress.read(em, USER, runId(RUN))).lost).toBe(1);
      // The lock is lifted once the surrender is done: a late retry hears what landed.
      expect(strings.has("wave-surrender:" + USER)).toBe(false);
      const again = await surrenderWave(em, user, start.raid.id, 30 * 80, later);
      expect(again.wave).toMatchObject({ surrendered: true });
    },
    FIGHT_TIMEOUT_MS
  );
});

describe("Brukkarg's talk between his waves (owner, 24 Dec 2026)", () => {
  const WAR = { ...RUN, event: "brukwar" };
  const run = runId(WAR);
  const key = `${USER}:${run}`;
  const answer = (wave: number, said: "trash" | "polite", now: number, id = run) => answerWaveTalk(em, user, { run: id, wave, answer: said }, now);
  /** The first group's level and rank of a started wave. */
  const strength = (start: Awaited<ReturnType<typeof startNextWave>>) => {
    const group = start.fight.events.find((event) => Object.keys(event.monsters).length > 0)!;
    return { level: group.level, rank: group.rank ?? 0 };
  };
  const giveUp = async (start: Awaited<ReturnType<typeof startNextWave>>, now: number) => {
    at(now);
    await present(now);
    return (await surrenderWave(em, user, start.raid.id, 80, now)).wave!;
  };

  beforeEach(() => setWaveRuns([WAR]));

  test("winning wave 25 copies the yard that held it, once; no other wave does, nor a lost 25th", async () => {
    const copies: string[] = [];
    const tx = {
      async execute(sql: string, params: unknown[]) {
        if (/INSERT INTO bym.event_yard_copy/.test(sql) && copies.length === 0) copies.push(params[2] as string);
        return /SELECT yard FROM bym.event_yard_copy/.test(sql) ? copies.map((yard) => ({ yard })) : [];
      },
    } as unknown as EntityManager;
    const yard = (sniper: number) => ({
      buildingdata: { 0: { t: 14, l: 6, X: -65, Y: -65, id: 0 }, 1: { t: 21, l: sniper, X: 200, Y: 0, id: 1 } },
    });
    const land = (wave: number, save: object, surrendered = false) =>
      landWave(tx, save as never, USER, { wave: { event: "brukwar", run, wave, surrendered } }, { ticks: 100, healthShare: 100, raidersLeft: 0 });
    progress.rows.set(key, { beaten: 23, lost: 0 });
    expect((await land(24, yard(3)))?.beaten).toBe(true);
    expect((await land(25, yard(3), true))?.beaten).toBe(false);
    expect(copies).toEqual([]);
    const save = yard(3);
    expect((await land(25, save))?.beaten).toBe(true);
    // The Sniper stands as a Cannon a level up; the save itself is only read.
    const copy = JSON.parse(copies[0]!) as { buildingdata: Record<string, { t: number; l: number }> };
    expect(copy.buildingdata["1"]).toMatchObject({ t: 20, l: 4 });
    expect(Object.values(copy.buildingdata).filter((one) => one.t === 170)).toHaveLength(4);
    expect(save).toEqual(yard(3));
    // Stripped afterwards: attacking yard 5 meets the copy already taken.
    const served = await ensureYardCopy(tx, USER, run, "brukwar", { buildingdata: {} });
    expect((served.buildingdata as unknown as Record<string, { t: number }>)["1"]!.t).toBe(20);
  });

  test("the trash talk makes wave 6 harder; nothing sent in the fight changes it; a loss asks again", async () => {
    progress.rows.set(key, { beaten: 5, lost: 0 });
    expect((await readWaveStatus(em, USER, NOW))?.harder).toBe(false);
    expect(await answer(5, "trash", NOW)).toMatchObject({ taken: true, wave: { next: 6, harder: true } });
    // A repeat, or a change of mind, is not taken.
    expect(await answer(5, "polite", NOW)).toMatchObject({ taken: false, wave: { harder: true } });
    const start = await startNextWave(em, user, NOW, RULES_VERSION);
    expect(start.wave).toMatchObject({ next: 6, harder: true });
    expect(strength(start)).toEqual({ level: 3, rank: 1 });
    expect(await answer(6, "polite", NOW + 1)).toMatchObject({ taken: false });
    // Lost while harder: his own talk, normal until answered.
    const lost = await giveUp(start, NOW + 4);
    expect(lost).toMatchObject({ beaten: false, talk: "lost", next: 6 });
    expect(lost.nextHarder).toBeUndefined();
    expect(await answer(6, "trash", NOW + 5)).toMatchObject({ taken: true, wave: { harder: true } });
    const again = await startNextWave(em, user, NOW + 5, RULES_VERSION);
    expect(strength(again)).toEqual({ level: 3, rank: 1 });
    expect(await giveUp(again, NOW + 9)).toMatchObject({ talk: "lost" });
    expect(await answer(6, "polite", NOW + 10)).toMatchObject({ taken: true, wave: { harder: false } });
    const easy = await startNextWave(em, user, NOW + 10, RULES_VERSION);
    expect(easy.wave.harder).toBe(false);
    expect(strength(easy)).toEqual({ level: 2, rank: 0 });
    // Lost on normal: he only gloats, no answer waits.
    expect((await giveUp(easy, NOW + 14)).talk).toBeUndefined();
    expect(await answer(6, "trash", NOW + 15)).toMatchObject({ taken: false });
  }, FIGHT_TIMEOUT_MS);

  test("never answered: the next wave is normal, and a late answer is not taken", async () => {
    progress.rows.set(key, { beaten: 10, lost: 0, talk: { at: 5, harder: true } });
    const start = await startNextWave(em, user, NOW, RULES_VERSION);
    expect(start.wave).toMatchObject({ next: 11, harder: false });
    expect(await answer(10, "trash", NOW + 1)).toMatchObject({ taken: false, wave: { harder: false } });
  }, FIGHT_TIMEOUT_MS);

  test("another run, another wave and another event's waves take no answer; a new run starts normal", async () => {
    progress.rows.set(key, { beaten: 5, lost: 0 });
    await expect(answer(5, "trash", NOW, "brukwar-1")).rejects.toMatchObject({ data: { reason: "noEvent" } });
    expect(await answer(10, "trash", NOW)).toMatchObject({ taken: false });
    await answer(5, "trash", NOW);
    setWaveRuns([{ ...WAR, startsAt: NOW - 30 }]);
    expect(await readWaveStatus(em, USER, NOW)).toMatchObject({ beaten: 0, harder: false });
    setWaveRuns([RUN]);
    progress.rows.set(`${USER}:${runId(RUN)}`, { beaten: 5, lost: 0, talk: { at: 5, harder: true } });
    await expect(answer(5, "trash", NOW, runId(RUN))).rejects.toMatchObject({ data: { reason: "noEvent" } });
    expect((await startNextWave(em, user, NOW)).wave.harder).toBe(false);
  }, FIGHT_TIMEOUT_MS);
});
