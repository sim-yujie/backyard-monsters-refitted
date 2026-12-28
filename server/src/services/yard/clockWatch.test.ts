import { afterEach, describe, expect, test } from "bun:test";
import { generate, moments, T0, type Row } from "../../testing/clockRows.js";
import { seeded } from "../../testing/outpostIncome.js";
import type { BuildingData } from "../../types/BuildingData.js";
import { catchUpYard, type CatchUpSave } from "./catchUp.js";
import { catchUpArmyRow } from "./armies.js";
import { reportOf } from "./clockReport.js";
import {
  ATTACK_SHARE_MS,
  BUDGET_MS,
  DETAILS_AN_HOUR,
  startClockWatch,
  watchAttackStart,
  watchCatchUp,
  watchLanding,
  watchVisit,
  watchWorker,
  type WatchHour,
  type WatchOptions,
} from "./clockWatch.js";
import { fromLegacy } from "./clock/legacy.js";

/** The silent comparison's recorder: it changes nothing, cannot throw, keeps to its budget and logs ids only. */

let stop: (() => void) | undefined;
afterEach(() => {
  stop?.();
  stop = undefined;
});

type Line = Record<string, unknown>;

const start = (options: Partial<WatchOptions> = {}) => {
  const lines: Line[] = [];
  const log = {
    info: (_message: string, properties: Line) => void lines.push(properties),
    warn: (_message: string, properties: Line) => void lines.push(properties),
  };
  // A clock standing still: a slow machine cannot run into the budget.
  stop = startClockWatch({ log, random: () => 0, elapsed: () => 0, ...options });
  return {
    end: (): { hour: WatchHour; details: Line[] } => {
      stop?.();
      stop = undefined;
      return {
        hour: lines.find((line) => line.event === "yard-clock-compare") as unknown as WatchHour,
        details: lines.filter((line) => line.event === "yard-clock-unexplained"),
      };
    },
  };
};

const tower = (building: Partial<BuildingData> = {}): Row & { basesaveid: number } => ({
  basesaveid: 41,
  type: "outpost",
  savetime: T0,
  buildingdata: { "7": { id: 7, t: 20, x: 0, y: 0, l: 1, ...building } as BuildingData },
  buildinghealthdata: {},
});

/** A visit that saw the wrong level: one unexplained difference. */
const wrongVisit = () => watchVisit(tower(), tower({ l: 9 }).buildingdata, T0 + 10);

test("off, the hooks do nothing", () => {
  expect(watchCatchUp(tower(), T0, T0)).toBeUndefined();
  expect(watchLanding(tower(), T0, 1)).toBeUndefined();
  wrongVisit();
  expect(start().end().hour.points).toEqual({});
});

test("the catch-up answers and writes the same with it on", () => {
  const run = () =>
    Array.from({ length: 200 }, (_, seed) => {
      const rand = seeded(80_000 + seed);
      const row = generate(rand);
      const at = moments(rand, fromLegacy(row, T0), T0, 1)[0]!;
      const save = { ...row, storedata: {}, points: "0", resources: {} } as unknown as CatchUpSave;
      const jobs = catchUpYard(save, at);
      const { buildingdata, buildinghealthdata, points, savetime, monsters } = save;
      return { jobs, buildingdata, buildinghealthdata, points, savetime, monsters };
    });
  const off = run();
  const watching = start();
  expect(run()).toEqual(off);
  const { hour, details } = watching.end();
  expect(details).toEqual([]);
  expect(hour.points.catchUp).toMatchObject({ compared: 200, equal: 200, unexplained: 0, causes: {} });
  expect(hour.roundTrip).toMatchObject({ rows: 200, unexplained: 0 });
  expect(hour.odd.rows).toBe(200);
  expect(hour.failed).toBe(0);
});

test("the army's catch-up is compared where it runs", () => {
  const watching = start();
  const row = { ...tower({ cU: 60 }), monsters: null, resources: {}, points: "0" };
  catchUpArmyRow(row as never, null, T0 + 100);
  expect(watching.end().hour.points.army).toMatchObject({ compared: 1, equal: 1 });
});

test("every other point counts under its own name", () => {
  const watching = start();
  watchAttackStart(tower({ cU: 60 }), tower({ l: 2 }).buildingdata, T0 + 100);
  watchWorker(tower({ cU: 600 }), { busy: true, finishAt: T0 + 600 }, T0 + 100);
  watchLanding(tower({ cU: 600 }), T0, 50)?.({ ...tower({ cU: 500 }), buildinghealthdata: { "7": 3 } }, T0 + 100);
  const { points } = watching.end().hour;
  expect(points.attackStart).toMatchObject({ compared: 1, equal: 0, unexplained: 0, causes: { D5: 1 } });
  expect(points.map).toMatchObject({ compared: 1, equal: 1 });
  expect(points.landing).toMatchObject({ compared: 1, unexplained: 0, causes: { D1: 1 } });
});

describe("the request it runs in", () => {
  test("never sees it fail", () => {
    const watching = start();
    const broken = {
      ...tower(),
      get buildinghealthdata(): never {
        throw new Error("broken row");
      },
    };
    expect(watchCatchUp(broken, T0, T0 + 1)).toBeUndefined();
    expect(watchLanding(broken, T0, 1)).toBeUndefined();
    watchVisit(broken, {}, T0 + 1);
    const { hour } = watching.end();
    expect(hour.failed).toBe(3);
    expect(hour.firstFailure).toBe("Error: broken row");
  });

  test("waits at most the budget in any one second", () => {
    let ms = 0;
    // Every look at the clock is 1 ms on, so each comparison seems to take 1 ms.
    const watching = start({ elapsed: () => ++ms });
    for (let i = 0; i < 100; i++) wrongVisit();
    // An attack still finds its own share free.
    for (let i = 0; i < 100; i++) watchAttackStart(tower(), tower().buildingdata, T0 + 10);
    const { hour } = watching.end();
    expect(hour.points.visit!.compared).toBe(BUDGET_MS - ATTACK_SHARE_MS);
    expect(hour.points.attackStart!.compared).toBe(ATTACK_SHARE_MS);
    expect(hour.skipped).toBe(200 - BUDGET_MS);
  });

  test("only a share of the busy readers is compared", () => {
    const watching = start({ random: () => 0.5 });
    wrongVisit();
    watchWorker(tower(), { busy: false }, T0);
    expect(watching.end().hour.points).toEqual({});
  });
});

test("an unexplained difference is logged by id alone, at most twenty an hour", () => {
  const watching = start();
  for (let i = 0; i < 30; i++) wrongVisit();
  const { hour, details } = watching.end();
  expect(hour.points.visit).toMatchObject({ compared: 30, equal: 0, unexplained: 30 });
  expect(details).toHaveLength(DETAILS_AN_HOUR);
  expect(details[0]).toEqual({
    event: "yard-clock-unexplained",
    point: "visit",
    basesaveid: 41,
    savetime: T0,
    at: T0 + 10,
    id: 7,
    t: 20,
    field: "l",
    clock: 1,
    today: 9,
  });
});

test("the report adds the hours up", () => {
  const lines: string[] = [];
  const log = {
    info: (message: string, properties: Line) => void lines.push(JSON.stringify({ level: "INFO", message, properties })),
    warn: (message: string, properties: Line) => void lines.push(JSON.stringify({ level: "WARN", message, properties })),
  };
  expect(reportOf(["", "not json yard-clock-"])).toStartWith("No comparison lines found");
  startClockWatch({ log, random: () => 0, elapsed: () => 0 })();
  expect(reportOf(lines)).toContain("NOTHING COMPARED yet.");
  const clean = startClockWatch({ log, random: () => 0, elapsed: () => 0 });
  watchVisit(tower(), tower().buildingdata, T0);
  clean();
  expect(reportOf(lines)).toContain("CLEAN: no unexplained difference in 1 comparisons.");
  const end = startClockWatch({ log, random: () => 0, elapsed: () => 0 });
  wrongVisit();
  watchVisit(tower(), tower().buildingdata, T0);
  end();
  const report = reportOf(lines);
  expect(report).toContain("NOT CLEAN: 1 yards with an unexplained difference");
  expect(report).toMatch(/visit\s+3\s+2\s+1/);
  expect(report).toContain('visit yard 41 building 7 (type 20) l: clock 1, today 9');
});
