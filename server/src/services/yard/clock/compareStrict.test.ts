import { describe, expect, test } from "bun:test";
import { COUNTDOWN, generate, moments, T0, type Rand, type Row } from "../../../testing/clockRows.js";
import { seeded } from "../../../testing/outpostIncome.js";
import type { BuildingData, BuildingHealthData } from "../../../types/BuildingData.js";
import { advanceBuildingTimers, finishEndedTimers } from "../../base/advanceBuildingTimers.js";
import { catchUpRepairs } from "../catchUpRepairs.js";
import { catchUpBuildings } from "../catchUpBuildings.js";
import { compareCatchUp, compareLanding, compareReader, compareWorker, roundTrip, type Verdict } from "./compare.js";
import { fullHealth } from "./health.js";
import { fromLegacy } from "./legacy.js";

/**
 * An exception of §8 excuses exactly what it predicts and nothing beside it:
 * on rows older than 30 days (D8), odd rows (D9) and repairs not seen (D2, D4)
 * another fault still comes out unexplained, and today's own answer never does.
 */

const DAY = 86_400;
const OLD = T0 + 40 * DAY;

const tower = (building: Partial<BuildingData>, health: BuildingHealthData = {}): Row => ({
  type: "outpost",
  savetime: T0,
  buildingdata: { "7": { id: 7, t: 20, x: 0, y: 0, l: 1, ...building } as BuildingData },
  buildinghealthdata: health,
});

const caughtUp = (row: Row, at: number) => {
  const after = { ...structuredClone(row), points: "0" };
  return { after, jobs: [...catchUpRepairs(after, T0, at), ...catchUpBuildings(after, T0, at)] };
};
const catchUp = (row: Row, at: number): Verdict => {
  const { after, jobs } = caughtUp(row, at);
  return compareCatchUp(row, after, jobs, at);
};
const fields = ({ unexplained }: Verdict): string[] => unexplained.map((one) => one.field).sort();

/** The level stored as text: today's code makes "11" of it, the clock 2. */
const textLevel = (more: Partial<BuildingData>): Partial<BuildingData> => ({ l: "1" as unknown as number, ...more });

describe("an unrelated fault is not put down to", () => {
  test("a row over 30 days old (D8)", () => {
    const row = tower(textLevel({ cU: 600 }));
    expect(fields(catchUp(row, OLD))).toEqual(["l"]);

    const finished = finishEndedTimers(row.buildingdata, {}, OLD - T0);
    expect(fields(compareReader(row, finished, OLD, { running: "asStored", missed: "D4" }))).toEqual(["l"]);

    const landed = { buildingdata: finished, buildinghealthdata: {} };
    expect(fields(compareLanding(row, landed, { start: OLD, over: OLD + 60, landedAt: OLD + 60 }))).toEqual(["l"]);

    // An event that is missing or of another second.
    const plain = tower({ cU: 600 });
    const { after } = caughtUp(plain, OLD);
    expect(fields(compareCatchUp(plain, after, [], OLD))).toEqual(["upgrade event"]);
  });

  test("an odd row (D9)", () => {
    const row = tower(textLevel({ cU: 600, cB: 600 }));
    expect(fields(catchUp(row, T0 + 900))).toContain("l");
    const two = tower({ cU: 600, cB: 600 });
    const { after } = caughtUp(two, T0 + 900);
    expect(fields(compareCatchUp(two, after, [], T0 + 900))).toEqual(["upgrade event"]);
  });

  test("a repair a reader misses (D2, D4)", () => {
    const row = tower({ cU: 600, cL: 600, hp: 10, rE: 1 }, { "7": 10 });
    const { cL: _length, ...lost } = row.buildingdata["7"]!;
    const at = T0 + 90_000;
    expect(fields(compareReader(row, { "7": lost as BuildingData }, at, { running: "movedOn", missed: "D4" }))).toEqual(["cL"]);
  });

  test("the battle (D1)", () => {
    const row = tower(textLevel({ cU: 1_000 }));
    const landedAt = T0 + 2_000;
    const landed = { buildingdata: advanceBuildingTimers(row.buildingdata, {}, landedAt - T0), buildinghealthdata: { "7": 5 } };
    expect(fields(compareLanding(row, landed, { start: T0, over: T0 + 100, landedAt }))).toEqual(["l"]);
  });

  test("a repair of another building, on the map", () => {
    const row = tower({ cU: 7_200 });
    row.buildingdata["8"] = { id: 8, t: 20, x: 0, y: 0, l: 1, cU: 600, hp: 10, rE: 1 } as BuildingData;
    row.buildinghealthdata["8"] = 10;
    const at = T0 + 600;
    expect(compareWorker(row, { busy: true, finishAt: null }, at)).toEqual({ causes: { D4: 1 }, unexplained: [] });
    expect(fields(compareWorker(row, { busy: false }, at))).toEqual(["worker"]);
    expect(fields(compareWorker(row, { busy: true, finishAt: T0 + 9_999 }, at))).toEqual(["worker"]);
  });

  test("an odd countdown, on the way to the clock and back", () => {
    expect(roundTrip(tower({ cU: -5 }), T0 + 10)).toEqual({ tidied: { oddRow: 1 }, unexplained: [] });
    expect(roundTrip(tower({ cU: 2.5 }), T0 + 10)).toEqual({ tidied: { oddRow: 1 }, unexplained: [] });
    expect(roundTrip(tower(textLevel({ cU: -5 })), T0 + 10).unexplained.map((one) => one.field)).toEqual(["l"]);
  });
});

/** Two countdowns, one that is part of a second, below zero or no number, a reading that is no number. */
const makeOdd = (rand: Rand, row: Row): Row => {
  for (const [id, building] of Object.entries(row.buildingdata)) {
    if (!rand.chance(0.5)) continue;
    const what = rand.int(0, 4);
    const field = COUNTDOWN.find((one) => building[one]) ?? rand.pick(COUNTDOWN);
    if (what === 0) for (const one of COUNTDOWN) building[one] ??= rand.int(1, 5_000);
    if (what === 1) building[field] = rand.int(1, 5_000) + 0.5;
    if (what === 2) building[field] = -rand.int(1, 500);
    if (what === 3) building[field] = "x" as unknown as number;
    if (what === 4) row.buildinghealthdata[id] = "x" as unknown as number;
  }
  return row;
};

test("today's own answer is always explained, on old rows and on odd ones", () => {
  const causes = new Set<string>();
  const clean = (verdict: Verdict, where: string): void => {
    expect(verdict.unexplained, where).toEqual([]);
    for (const cause of Object.keys(verdict.causes)) causes.add(cause);
  };
  for (let seed = 1; seed <= 2_500; seed++) {
    const rand = seeded(90_000 + seed);
    const plain = generate(rand);
    const row = seed % 2 ? makeOdd(rand, plain) : plain;
    const near = moments(rand, fromLegacy(row, T0), T0, 1)[0]!;
    const at = rand.chance(0.5) ? T0 + 30 * DAY + rand.int(-1, 40 * DAY) : near;
    // Longer jobs than 30 days, so the cap shows.
    if (rand.chance(0.5)) for (const one of Object.values(row.buildingdata)) if (Number(one.cU) > 4_000) one.cU = Number(one.cU) + 25 * DAY;

    clean(catchUp(row, at), `catch-up ${seed}`);
    const { buildingdata, buildinghealthdata } = row;
    const finished = finishEndedTimers(buildingdata, buildinghealthdata, at - T0);
    const movedOn = advanceBuildingTimers(buildingdata, buildinghealthdata, at - T0);
    clean(compareReader(row, finished, at, { running: "asStored", missed: "D4" }), `visit ${seed}`);
    clean(compareReader(row, movedOn, at, { running: "movedOn", missed: "D4" }), `army ${seed}`);

    const health: BuildingHealthData = {};
    for (const [id, building] of Object.entries(buildingdata)) {
      const full = fullHealth(row.type, building);
      const before = Number(buildinghealthdata[id] ?? building.hp ?? full);
      if (!Number.isFinite(before)) continue;
      const after = rand.chance(0.4) && before > 0 ? rand.int(0, before - 1) : before;
      if (after < full) health[id] = after;
    }
    clean(compareLanding(row, { buildingdata: movedOn, buildinghealthdata: health }, { start: at - 60, over: at - 10, landedAt: at }), `landing ${seed}`);
    expect(roundTrip(row, at).unexplained, `way back ${seed}`).toEqual([]);
  }
  for (const cause of ["D8", "D9", "D4"]) expect(causes.has(cause), cause).toBe(true);
});
