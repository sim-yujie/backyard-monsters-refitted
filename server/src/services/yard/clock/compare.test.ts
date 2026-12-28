import { describe, expect, test } from "bun:test";
import { generate, moments, T0, type Rand, type Row } from "../../../testing/clockRows.js";
import { seeded } from "../../../testing/outpostIncome.js";
import type { BuildingData, BuildingHealthData } from "../../../types/BuildingData.js";
import { advanceBuildingTimers, finishEndedTimers } from "../../base/advanceBuildingTimers.js";
import { replayedWorkerAt } from "../../maproom/v2/idleWorkers.js";
import { catchUpOutpostBuildings } from "../catchUp.js";
import {
  compareCatchUp,
  compareLanding,
  compareReader,
  compareWorker,
  oddRow,
  roundTrip,
  type Cause,
  type Verdict,
} from "./compare.js";
import { fullHealth } from "./health.js";
import { fromLegacy } from "./legacy.js";
import type { LegacyYard } from "./types.js";

/**
 * The silent comparison (step 2): on generated rows it explains every
 * difference from today's code by its cause, and a today's answer that is
 * wrong in any other way comes out unexplained.
 */

const ROWS = 1_200;

const total = () => {
  const causes: Partial<Record<Cause, number>> = {};
  return {
    causes,
    add: ({ causes: more, unexplained }: Verdict, where: string) => {
      expect(unexplained, where).toEqual([]);
      for (const [cause, count] of Object.entries(more) as [Cause, number][]) causes[cause] = (causes[cause] ?? 0) + count;
    },
  };
};

const readAt = (rand: Rand, row: Row): number => moments(rand, fromLegacy(row, T0), T0, 1)[0]!;

const caughtUp = (row: Row, at: number) => {
  const after = structuredClone(row);
  return { after, jobs: catchUpOutpostBuildings(after, T0, at) };
};

/** One tower, last written at T0. */
const tower = (building: Partial<BuildingData>, health: BuildingHealthData = {}): Row => ({
  type: "outpost",
  savetime: T0,
  buildingdata: { "7": { id: 7, t: 20, x: 0, y: 0, l: 1, ...building } as BuildingData },
  buildinghealthdata: health,
});

describe("today's code on generated rows", () => {
  test("a catch-up is always equal, and a row comes back from the clock as it was", () => {
    for (let seed = 1; seed <= ROWS; seed++) {
      const rand = seeded(50_000 + seed);
      const row = generate(rand);
      const at = readAt(rand, row);
      const { after, jobs } = caughtUp(row, at);
      expect(compareCatchUp(row, after, jobs, at), `seed ${seed}`).toEqual({ causes: {}, unexplained: [] });
      expect(roundTrip(row, at).unexplained, `seed ${seed}`).toEqual([]);
      // What today's code writes comes back unchanged to the last field.
      expect(roundTrip({ ...after, savetime: at }, at), `seed ${seed} rewritten`).toMatchObject({ unexplained: [] });
    }
  });

  test("the readers differ only by the repairs they miss (D2, D4) and the points they do not pay (D5)", () => {
    const visit = total();
    const attack = total();
    const army = total();
    const map = total();
    for (let seed = 1; seed <= ROWS; seed++) {
      const rand = seeded(60_000 + seed);
      const row = generate(rand);
      const at = readAt(rand, row);
      const { buildingdata, buildinghealthdata } = row;
      const finished = finishEndedTimers(buildingdata, buildinghealthdata, at - T0);
      const movedOn = advanceBuildingTimers(buildingdata, buildinghealthdata, at - T0);
      visit.add(compareReader(row, finished, at, { running: "asStored", missed: "D4" }), `visit ${seed}`);
      attack.add(compareReader(row, finished, at, { running: "asStored", missed: "D2", writes: true }), `attack ${seed}`);
      army.add(compareReader(row, movedOn, at, { running: "movedOn", missed: "D4" }), `army ${seed}`);
      map.add(compareWorker(row, replayedWorkerAt(row, at), at), `map ${seed}`);
    }
    expect(Object.keys(visit.causes)).toEqual(["D4"]);
    expect(Object.keys(army.causes)).toEqual(["D4"]);
    expect(Object.keys(map.causes)).toEqual(["D4"]);
    expect(Object.keys(attack.causes).sort()).toEqual(["D2", "D5"]);
  });

  test("a landing differs only as D1, D2, D3 and D5 say", () => {
    const seen = total();
    for (let seed = 1; seed <= ROWS; seed++) {
      const rand = seeded(70_000 + seed);
      const stored = generate(rand);
      const main = stored.type !== "outpost";
      const start = readAt(rand, stored);
      // Entry: a home yard is caught up, an outpost only has its ended jobs finished.
      const fought: Row = main
        ? { ...caughtUp(stored, start).after, savetime: start }
        : { ...stored, buildingdata: finishEndedTimers(stored.buildingdata, stored.buildinghealthdata, start - T0) };
      const health: BuildingHealthData = {};
      for (const [id, building] of Object.entries(fought.buildingdata)) {
        const full = fullHealth(fought.type, building);
        const before = Number(fought.buildinghealthdata[id] ?? building.hp ?? full);
        const after = rand.chance(0.4) && before > 0 ? rand.int(0, before - 1) : before;
        if (after < full) health[id] = after;
      }
      const over = start + rand.int(1, 300);
      const landedAt = over + rand.pick([0, 2, rand.int(0, 90_000)]);
      const landed = {
        buildingdata: advanceBuildingTimers(fought.buildingdata, fought.buildinghealthdata, landedAt - fought.savetime),
        buildinghealthdata: health,
      };
      seen.add(compareLanding(fought, landed, { start, over, landedAt }), `seed ${seed}`);
    }
    for (const cause of ["D1", "D2", "D3", "D5"] as const) expect(seen.causes[cause] ?? 0, cause).toBeGreaterThan(50);
    expect(Object.keys(seen.causes).sort()).toEqual(["D1", "D2", "D3", "D5"]);
  });
});

describe("a wrong answer is not explained away", () => {
  const AT = T0 + 3_600;
  const fields = ({ unexplained }: Verdict): string[] => unexplained.map((one) => one.field).sort();

  test("a level, a countdown, a health reading or an event that is off by one", () => {
    const row = tower({ cU: 600 });
    const right = caughtUp(row, AT);
    expect(compareCatchUp(row, right.after, right.jobs, AT)).toEqual({ causes: {}, unexplained: [] });

    const level = structuredClone(right.after);
    level.buildingdata["7"]!.l = 3;
    expect(fields(compareCatchUp(row, level, right.jobs, AT))).toEqual(["l"]);
    expect(fields(compareCatchUp(row, right.after, [], AT))).toEqual(["upgrade event"]);
    expect(fields(compareCatchUp(row, right.after, [{ ...right.jobs[0]!, at: T0 + 601 }], AT))).toEqual(["upgrade event", "upgrade event"]);

    const running = tower({ cU: 7_200 });
    const late = { ...running, buildingdata: { "7": { ...running.buildingdata["7"]!, cU: 3_601 } } };
    expect(compareCatchUp(running, late, [], AT).unexplained).toEqual([{ id: 7, t: 20, field: "cU", clock: 3_600, today: 3_601 }]);

    const mending = tower({ hp: 10, rE: 1 }, { "7": 10 });
    const at = T0 + 5;
    const healed = caughtUp(mending, at).after;
    healed.buildinghealthdata["7"]!++;
    expect(fields(compareCatchUp(mending, healed, [], at))).toEqual(["health"]);
  });

  test("a repair being missed excuses only a building that stood still", () => {
    const row = tower({ cU: 600, hp: 10, rE: 1 }, { "7": 10 });
    const options = { running: "asStored", missed: "D4" } as const;
    expect(compareReader(row, row.buildingdata, AT, options).causes).toEqual({ D4: 1 });
    const moved = { "7": { ...row.buildingdata["7"]!, cU: 500 } };
    expect(fields(compareReader(row, moved, AT, options))).toContain("cU");
  });

  test("a landing that froze another time than the start's", () => {
    const row = tower({ cU: 1_000 });
    const attack = { start: T0, over: T0 + 100, landedAt: T0 + 100 };
    const landed = (cU: number) => ({ buildingdata: tower({ cU }).buildingdata, buildinghealthdata: { "7": 5 } });
    expect(compareLanding(row, landed(900), attack)).toEqual({ causes: { D1: 1 }, unexplained: [] });
    expect(fields(compareLanding(row, landed(899), attack))).toEqual(["cU"]);
  });

  test("the map's worker", () => {
    const row = tower({ cU: 7_200 });
    expect(compareWorker(row, { busy: true, finishAt: T0 + 7_200 }, AT).unexplained).toEqual([]);
    expect(fields(compareWorker(row, { busy: true, finishAt: T0 + 7_201 }, AT))).toEqual(["worker"]);
    expect(fields(compareWorker(row, { busy: false }, AT))).toEqual(["worker"]);
  });
});

describe("odd rows", () => {
  test("are counted, and their differences are D9", () => {
    const row = tower({ cU: 600, cB: 600 });
    expect(oddRow(row)).toEqual({ twoCountdowns: 1 });
    const { after, jobs } = caughtUp(row, T0 + 900);
    expect(compareCatchUp(row, after, jobs, T0 + 900)).toEqual({ causes: { D9: 1 }, unexplained: [] });

    expect(oddRow(tower({ cU: -5 }))).toEqual({ badCountdown: 1 });
    expect(oddRow(tower({ cU: 2.5 }))).toEqual({ badCountdown: 1 });
    expect(oddRow(tower({}, { "7": "x" as unknown as number }))).toEqual({ badHealth: 1 });
    expect(oddRow(tower({}, { "7": 999_999 }))).toEqual({ staleHealth: 1 });
    expect(oddRow({ ...tower({}), savetime: 0 })).toEqual({ noSavetime: 1 });
    expect(oddRow(tower({ cU: 600 }))).toEqual({});
  });

  test("the way there and back says what it tidies", () => {
    const trip = (row: LegacyYard) => roundTrip(row, T0 + 10);
    expect(trip(tower({ cU: 600, cL: 900, hl: [4], fort: 2 }))).toEqual({ tidied: {}, unexplained: [] });
    expect(trip(tower({ cU: 600 }, { "7": 40, "99": 0 }))).toEqual({ tidied: { healthInBothPlaces: 1 }, unexplained: [] });
    expect(trip(tower({ rE: 1 }))).toEqual({ tidied: { repairFlag: 1 }, unexplained: [] });
    expect(trip(tower({ hp: 999_999 }, { "7": 999_999 }))).toEqual({ tidied: { staleHealth: 1 }, unexplained: [] });
  });
});
