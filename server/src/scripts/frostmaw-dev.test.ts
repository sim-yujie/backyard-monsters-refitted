import { describe, expect, test } from "bun:test";

import { readScheduleDoc, type ScheduleDoc, type Series } from "../services/events/eventSchedule/scheduleDoc.js";
import { buildGameSchedule } from "../services/events/eventSchedule/scheduleGame.js";
import { checkRules } from "../services/events/eventSchedule/scheduleRules.js";
import { DEV_RUN_DAYS, DEV_SERIES_PREFIX, devRefusal, parseArgs, withDevRun, withoutDevRuns } from "./frostmaw-dev.js";

/**
 * `bun run frostmaw:dev` (owner, 9 Dec 2026): a fast Frostmaw run from now on
 * the dev calendar, replayable; refused anywhere but a local server with the
 * fast clock on.
 */

const LOCAL = { ENV: "local", FROSTMAW_DEV_DAY_SECONDS: "900" };
const NOW = 1_797_700_000;
const DAY = 86_400;

const frostSeries = (id: string, startsAt: number, days: number, extra: Partial<Series> = {}): Series => ({
  id,
  event: "frostmaw",
  repeat: "once",
  startsAt,
  endsAt: startsAt + days * DAY,
  until: null,
  numbers: {},
  runs: {},
  ...extra,
});

const EMPTY: ScheduleDoc = { format: 1, series: [] };

describe("who may run it", () => {
  test("REFUSED on production, whatever else is set", () => {
    expect(devRefusal({ ...LOCAL, ENV: "production" })).toContain("never runs on production");
    expect(devRefusal({ ...LOCAL, NODE_ENV: "production" })).toContain("never runs on production");
  });

  test("refused without ENV=local, and without the fast clock", () => {
    expect(devRefusal({ FROSTMAW_DEV_DAY_SECONDS: "900" })).toContain("ENV=local");
    expect(devRefusal({ ENV: "local" })).toContain("FROSTMAW_DEV_DAY_SECONDS=900");
    expect(devRefusal({ ENV: "local", FROSTMAW_DEV_DAY_SECONDS: "5" })).toContain("IGNORED");
  });

  test("runs on a local server with the fast clock", () => {
    expect(devRefusal(LOCAL)).toBeNull();
  });

  test("its commands", () => {
    expect(parseArgs(["start"])).toEqual({ command: "start", days: DEV_RUN_DAYS });
    expect(parseArgs(["reset", "--days", "7"])).toEqual({ command: "reset", days: 7 });
    expect(() => parseArgs([])).toThrow("Usage");
    expect(() => parseArgs(["start", "--days", "0"])).toThrow("--days");
  });
});

describe("the fast run", () => {
  test("starts now and lasts 14 fast days; the game sees it with the fast day", () => {
    const made = withDevRun(EMPTY, NOW, 900);
    expect(DEV_RUN_DAYS).toBe(14);
    expect(made.series).toMatchObject({ event: "frostmaw", repeat: "once", startsAt: NOW, endsAt: NOW + 14 * 900 });
    expect(made.series.id.startsWith(DEV_SERIES_PREFIX)).toBe(true);
    // It survives the stored doc's checks, and the game reads it as on now.
    const stored = readScheduleDoc(JSON.parse(JSON.stringify(made.doc)));
    const [window] = buildGameSchedule(stored, NOW + 1, 900).frost;
    expect(window).toMatchObject({ startsAt: NOW, endsAt: NOW + 12_600, gapHours: 23, ringDays: [5, 6, 7, 8, 9], daySeconds: 900 });
  });

  test("reset takes the earlier fast run off and starts again from now", () => {
    const first = withDevRun(EMPTY, NOW, 900).doc;
    const again = withDevRun(first, NOW + 600, 900);
    const fast = again.doc.series.filter((one) => one.id.startsWith(DEV_SERIES_PREFIX));
    expect(fast).toHaveLength(1);
    expect(fast[0]!.startsAt).toBe(NOW + 600);
  });

  test("a Frostmaw run on at the same time is cancelled, even a running one; others are left alone", () => {
    const doc: ScheduleDoc = {
      format: 1,
      series: [frostSeries("frostmaw-running", NOW - DAY, 14), frostSeries("frostmaw-later", NOW + 30 * DAY, 14)],
    };
    const made = withDevRun(doc, NOW, 900);
    expect(made.cancelled).toEqual(["frostmaw-running.0"]);
    expect(made.doc.series.find((one) => one.id === "frostmaw-running")!.runs["0"]).toEqual({ cancelled: true });
    expect(made.doc.series.find((one) => one.id === "frostmaw-later")!.runs).toEqual({});
    expect(buildGameSchedule(made.doc, NOW + 1, 900).frost.map((window) => window.startsAt)).toEqual([NOW, NOW + 30 * DAY]);
  });

  test("the dashboard's own lock is untouched: the same change through its rules is refused", () => {
    const doc: ScheduleDoc = { format: 1, series: [frostSeries("frostmaw-running", NOW - DAY, 14)] };
    expect(checkRules(doc, withDevRun(doc, NOW, 900).doc, NOW)?.reason).toBe("locked");
  });

  test("off takes only the fast runs away", () => {
    const doc: ScheduleDoc = { format: 1, series: [frostSeries("frostmaw-later", NOW + 30 * DAY, 14)] };
    const on = withDevRun(doc, NOW, 900).doc;
    expect(withoutDevRuns(on).series.map((one) => one.id)).toEqual(["frostmaw-later"]);
  });
});
