import { describe, expect, test } from "bun:test";
import type { BuildingData, BuildingDataMap, BuildingHealthData } from "../../../types/BuildingData.js";
import { seeded } from "../../../testing/outpostIncome.js";
import { advanceBuildingTimers, finishEndedTimers } from "../../base/advanceBuildingTimers.js";
import { catchUpOutpostBuildings, catchUpYard, type CatchUpSave, type CompletedJob } from "../catchUp.js";
import { yardAsOf } from "./asOf.js";
import { afterAttack } from "./changes.js";
import { fullHealth, healthAt } from "./health.js";
import { fromLegacy, toLegacy } from "./legacy.js";
import { isRunning, type ClockEvent, type ClockYard } from "./types.js";

/**
 * The clock against today's catch-up on generated yards, seeds fixed: the
 * same answer wherever `docs/design/yard-clock.md` §8 names no difference,
 * and exactly the named difference where it does.
 */

const T0 = 1_800_000_000;
const DAY = 86_400;
const YARDS = 1_500;

type Rand = ReturnType<typeof seeded>;

/** Harvesters, towers, a wall, Housing, a Hatchery, the Control Centre, a Flinger. */
const TYPES = [1, 2, 3, 4, 5, 9, 13, 15, 16, 17, 20, 21, 22, 23, 25] as const;
const COUNTDOWN = ["cU", "cB", "cF"] as const;

interface Row {
  type: string;
  savetime: number;
  buildingdata: BuildingDataMap;
  buildinghealthdata: BuildingHealthData;
}

const generate = (rand: Rand): Row => {
  const type = rand.pick(["main", "outpost", "outpost", "inferno"]);
  const buildingdata: BuildingDataMap = {};
  const buildinghealthdata: BuildingHealthData = rand.chance(0.2) ? { "999": 0 } : {};
  const count = rand.int(3, 25);
  for (let id = 1; id <= count; id++) {
    const building: BuildingData = { id, t: rand.pick(TYPES), x: 0, y: 0, X: id * 100, Y: 0 };
    if (rand.chance(0.8)) building.l = rand.int(1, 4);
    if (rand.chance(0.15)) building.fort = rand.int(1, 2);
    if (rand.chance(0.6)) {
      const field = rand.pick(COUNTDOWN);
      building[field] = rand.pick([1, 60, rand.int(2, 4_000), rand.int(4_000, 14 * DAY)]);
      if (field !== "cF" || rand.chance(0.2)) building.cL = Number(building[field]) + rand.int(0, 500);
      if (field === "cB") {
        delete building.l;
        if (rand.chance(0.5)) building.prefab = rand.int(1, 5);
      } else if (rand.chance(0.2)) building.wd = 20;
      if (rand.chance(0.2)) building.hl = [rand.int(1, 99)];
    }
    if (rand.chance(0.4)) {
      const full = fullHealth(type, building);
      const health = rand.pick([0, rand.int(0, full), rand.int(0, full), full, full + 50]);
      const where = rand.int(0, 2);
      if (where !== 0) building.hp = health;
      if (where !== 1) buildinghealthdata[String(id)] = health;
    }
    if (rand.chance(0.25)) building.rE = 1;
    buildingdata[String(id)] = building;
  }
  return { type, savetime: T0, buildingdata, buildinghealthdata };
};

/** Read times after `from`: at random, and at, just before and just after the seconds things end. */
const moments = (rand: Rand, yard: ClockYard, from: number, count: number): number[] => {
  const ends = Object.values(yard.buildings).flatMap(({ job, repair }) => [
    ...(isRunning(job) ? [job.e] : []),
    ...(repair ? [repair.e, repair.e + (job && !isRunning(job) ? job.left : 0)] : []),
  ]);
  return Array.from({ length: count }, () =>
    ends.length > 0 && rand.chance(0.6)
      ? rand.pick(ends) + rand.int(-1, 1)
      : from + rand.pick([0, rand.int(0, 4_000), rand.int(0, 20 * DAY)])
  )
    .map((at) => Math.max(from, at))
    .sort((a, b) => a - b);
};

/** What the clock answers for in one building, in one form whichever side wrote it. */
const sliceOf = (building: BuildingData, key: string, health: BuildingHealthData) => ({
  l: building.l,
  fort: building.fort,
  cU: building.cU,
  cB: building.cB,
  cF: building.cF,
  cL: building.cL,
  hl: building.hl,
  wd: building.wd,
  prefab: building.prefab,
  health: health[key] ?? building.hp,
  repairing: Boolean(building.rE),
});

const slicesOf = (buildingdata: BuildingDataMap, health: BuildingHealthData, ids: readonly string[]) =>
  Object.fromEntries(ids.map((id) => [id, sliceOf(buildingdata[id]!, id, health)]));

const todaysEvents = (jobs: readonly CompletedJob[]): ClockEvent[] =>
  jobs.flatMap((job): ClockEvent[] => {
    if (job.kind === "repair") return [{ kind: "repair", id: job.id, t: job.t, at: job.at, from: 0, level: 0 }];
    if (job.kind !== "build" && job.kind !== "upgrade" && job.kind !== "fortify") return [];
    const { from, level, fort } = job.detail;
    return [{ kind: job.kind, id: job.id, t: job.t, at: job.at, from, level, ...(fort !== undefined && { fort }) }];
  });

/** In one order, a repair's level (which today does not report) left out. */
const comparable = (events: readonly ClockEvent[]) =>
  events
    .map((event) => (event.kind === "repair" ? { ...event, from: 0, level: 0 } : event))
    .sort((a, b) => a.at - b.at || a.id - b.id || a.kind.localeCompare(b.kind));

describe("reading a yard", () => {
  test("equals today's repairs and buildings steps, read once or many times", () => {
    let ended = 0;
    for (let seed = 1; seed <= YARDS; seed++) {
      const rand = seeded(seed);
      const row = generate(rand);
      const ids = Object.keys(row.buildingdata);
      const today = structuredClone(row);
      const start = fromLegacy(row, T0);
      let settled = start;
      const mine: ClockEvent[] = [];

      for (const at of moments(rand, start, T0, 4)) {
        const jobs = todaysEvents(catchUpOutpostBuildings(today, today.savetime, at));
        today.savetime = at;
        const read = yardAsOf(settled, at);
        settled = read.yard;
        mine.push(...read.events);
        ended += jobs.length;

        const back = toLegacy(settled, at);
        const wanted = slicesOf(today.buildingdata, today.buildinghealthdata, ids);
        const where = `seed ${seed} at +${at - T0}`;
        expect(slicesOf(back.buildingdata, back.buildinghealthdata, ids), where).toEqual(wanted);
        expect(comparable(read.events), where).toEqual(comparable(jobs));

        // Reading straight from the stored row, however late, is the same yard and the same events.
        const once = yardAsOf(start, at);
        expect(once.yard, where).toEqual(settled);
        expect(comparable(once.events), where).toEqual(comparable(mine));
        // And so is reading the row today's code has just written.
        const rewritten = toLegacy(fromLegacy(today, at), at);
        expect(slicesOf(rewritten.buildingdata, rewritten.buildinghealthdata, ids), where).toEqual(wanted);
      }
    }
    expect(ended).toBeGreaterThan(YARDS);
  });

  test("equals the whole `catchUpYard` of every kind of yard", () => {
    for (let seed = 1; seed <= YARDS / 3; seed++) {
      const rand = seeded(10_000 + seed);
      const row = generate(rand);
      const ids = Object.keys(row.buildingdata);
      const start = fromLegacy(row, T0);
      const [at] = moments(rand, start, T0, 1) as [number];
      const save = { ...structuredClone(row), storedata: {}, points: "0", resources: {} } as unknown as CatchUpSave;
      const jobs = todaysEvents(catchUpYard(save, at));
      const read = yardAsOf(start, at);
      const back = toLegacy(read.yard, at);
      const where = `seed ${seed} ${row.type} at +${at - T0}`;
      expect(slicesOf(back.buildingdata, back.buildinghealthdata, ids), where).toEqual(
        slicesOf(save.buildingdata!, save.buildinghealthdata ?? {}, ids)
      );
      expect(comparable(read.events), where).toEqual(comparable(jobs));
    }
  });

  test("equals `advanceBuildingTimers` and `finishEndedTimers` while nothing repairs and no reading is stale", () => {
    for (let seed = 1; seed <= YARDS / 3; seed++) {
      const rand = seeded(20_000 + seed);
      const row = generate(rand);
      for (const [id, building] of Object.entries(row.buildingdata)) {
        delete building.rE;
        if ((row.buildinghealthdata[id] ?? building.hp ?? 0) < fullHealth(row.type, building)) continue;
        delete building.hp;
        delete row.buildinghealthdata[id];
      }
      const ids = Object.keys(row.buildingdata);
      const start = fromLegacy(row, T0);
      const [at] = moments(rand, start, T0, 1) as [number];
      const back = toLegacy(start, at);
      const health = row.buildinghealthdata;
      const advanced = advanceBuildingTimers(row.buildingdata, health, at - T0);
      expect(slicesOf(back.buildingdata, back.buildinghealthdata, ids), `seed ${seed}`).toEqual(slicesOf(advanced, health, ids));

      const finished = finishEndedTimers(row.buildingdata, health, at - T0);
      for (const id of ids) {
        const running = COUNTDOWN.some((field) => back.buildingdata[id]![field]);
        if (!running) expect(sliceOf(finished[id]!, id, health)).toEqual(sliceOf(back.buildingdata[id]!, id, back.buildinghealthdata));
      }
    }
  });
});

describe("an attack", () => {
  /** What the battle leaves: every building below full, some of them hit. */
  const battle = (rand: Rand, yard: ClockYard, start: number) => {
    const health: BuildingHealthData = {};
    const hit = new Set<string>();
    for (const [id, building] of Object.entries(yard.buildings)) {
      const before = healthAt(yard.type, building, start) ?? fullHealth(yard.type, building);
      const after = rand.chance(0.5) && before > 0 ? rand.pick([0, rand.int(0, before - 1)]) : before;
      if (after < before) hit.add(id);
      if (after < fullHealth(yard.type, building)) health[id] = after;
    }
    return { health, hit };
  };

  /** Today's landing on a yard caught up at the start: timers over the battle, then its health, `savetime` moved. */
  const landToday = (row: Row, start: number, landedAt: number, health: BuildingHealthData): Row => ({
    type: row.type,
    buildingdata: advanceBuildingTimers(row.buildingdata, row.buildinghealthdata, landedAt - start),
    buildinghealthdata: { ...health },
    savetime: landedAt,
  });

  test("landed at its own start equals today's landing, then and at any later read", () => {
    for (let seed = 1; seed <= YARDS; seed++) {
      const rand = seeded(30_000 + seed);
      const row = generate(rand);
      const ids = Object.keys(row.buildingdata);
      const stored = fromLegacy(row, T0);
      const [start] = moments(rand, stored, T0, 1) as [number];
      const fought = yardAsOf(stored, start).yard;
      const { health } = battle(rand, fought, start);

      const served = { type: row.type, ...toLegacy(fought, start) };
      const today = landToday(served, start, start, health);
      const landed = afterAttack(stored, { start, over: start, health }).yard;
      for (const at of [start, ...moments(rand, landed, start, 2)]) {
        const replay = structuredClone(today);
        catchUpOutpostBuildings(replay, start, at);
        const back = toLegacy(landed, at);
        expect(slicesOf(back.buildingdata, back.buildinghealthdata, ids), `seed ${seed} at +${at - start}`).toEqual(
          slicesOf(replay.buildingdata, replay.buildinghealthdata, ids)
        );
      }
    }
  });

  test("settled later differs from today only as named: time left from the start (D1), an untouched repair runs on (D3)", () => {
    const seen = { finishedLate: 0, moreLeft: 0, repairRanOn: 0, same: 0 };
    for (let seed = 1; seed <= YARDS; seed++) {
      const rand = seeded(40_000 + seed);
      const row = generate(rand);
      const stored = fromLegacy(row, T0);
      const [start] = moments(rand, stored, T0, 1) as [number];
      const took = rand.pick([rand.int(1, 600), rand.int(600, 100_000)]);
      const fought = yardAsOf(stored, start).yard;
      const { health, hit } = battle(rand, fought, start);
      const today = landToday({ type: row.type, ...toLegacy(fought, start) }, start, start + took, health);
      // The battle's own length, however late it was settled.
      const landed = afterAttack(stored, { start, over: start + took, health }).yard;
      const back = toLegacy(landed, start + took);

      for (const [id, before] of Object.entries(fought.buildings)) {
        const mine = sliceOf(back.buildingdata[id]!, id, back.buildinghealthdata);
        const theirs = sliceOf(today.buildingdata[id]!, id, today.buildinghealthdata);
        const where = `seed ${seed} building ${id}`;
        if (hit.has(id) && isRunning(before.job)) {
          const left = before.job.e - start;
          expect(landed.buildings[id]!.job, where).toEqual({ k: before.job.k, left });
          if (left <= took) seen.finishedLate++;
          else {
            seen.moreLeft++;
            const field = COUNTDOWN.find((one) => mine[one] !== undefined)!;
            expect(mine[field]! - theirs[field]!, where).toBe(took);
          }
        } else if (before.repair && !hit.has(id)) {
          expect(landed.buildings[id], where).toEqual(before);
          seen.repairRanOn++;
        } else {
          expect(mine, where).toEqual(theirs);
          seen.same++;
        }
      }
    }
    for (const count of Object.values(seen)) expect(count).toBeGreaterThan(100);
  });
});
