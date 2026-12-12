import { describe, expect, test } from "bun:test";

import { readScheduleDoc, type ScheduleDoc, type Series } from "../services/events/eventSchedule/scheduleDoc.js";
import { buildGameSchedule } from "../services/events/eventSchedule/scheduleGame.js";
import { checkRules } from "../services/events/eventSchedule/scheduleRules.js";
import { ringOpensAt } from "../services/wasteland/wasteland.js";
import { chainGapSeconds } from "../services/raids/frostChain.js";
import {
  DEFAULT_DEV_RUN_LENGTH,
  DEV_RUN_DAYS,
  DEV_SERIES_PREFIX,
  MAX_DEV_RUN_HOURS,
  devRefusal,
  devRunSeconds,
  lengthWords,
  parseArgs,
  spanWords,
  withDevRun,
  withoutDevRuns,
} from "./frostmaw-dev.js";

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
    expect(parseArgs(["status"])).toEqual({ command: "status", length: DEFAULT_DEV_RUN_LENGTH });
    expect(() => parseArgs([])).toThrow("Usage");
    expect(() => parseArgs(["go"])).toThrow("Usage");
  });
});

describe("how long the run lasts (owner, 10 Dec 2026: fast steps and rings, 3 REAL days to test in)", () => {
  test("3 real days when no length is given", () => {
    expect(parseArgs(["start"])).toEqual({ command: "start", length: { realHours: 72 } });
    expect(parseArgs(["reset"]).length).toEqual(DEFAULT_DEV_RUN_LENGTH);
    expect(devRunSeconds(DEFAULT_DEV_RUN_LENGTH, 900)).toBe(3 * DAY);
    // The fast day does not change a real length.
    expect(devRunSeconds(DEFAULT_DEV_RUN_LENGTH, 60)).toBe(3 * DAY);
    expect(lengthWords(DEFAULT_DEV_RUN_LENGTH)).toBe("3 real days");
  });

  test("--hours and --real-days are real time, either side of the command", () => {
    expect(parseArgs(["start", "--hours", "5"]).length).toEqual({ realHours: 5 });
    expect(parseArgs(["--hours", "5", "reset"])).toEqual({ command: "reset", length: { realHours: 5 } });
    expect(parseArgs(["reset", "--real-days", "2"]).length).toEqual({ realHours: 48 });
    expect(devRunSeconds({ realHours: 5 }, 900)).toBe(5 * 3600);
    expect(lengthWords({ realHours: 5 })).toBe("5 real hours");
    expect(lengthWords({ realHours: 48 })).toBe("2 real days");
  });

  test("--days is still fast Frostmaw days", () => {
    expect(parseArgs(["reset", "--days", "7"])).toEqual({ command: "reset", length: { fastDays: 7 } });
    expect(devRunSeconds({ fastDays: 14 }, 900)).toBe(14 * 900);
    // The old cap of 60 is gone: 288 fast days are 3 real days on a 900 s day.
    expect(devRunSeconds(parseArgs(["start", "--days", "288"]).length, 900)).toBe(3 * DAY);
    expect(lengthWords({ fastDays: 14 })).toBe("14 fast days");
  });

  test("at most the event's usual 14 days of real time, whichever way it is asked", () => {
    expect(MAX_DEV_RUN_HOURS).toBe(14 * 24);
    expect(parseArgs(["start", "--hours", String(MAX_DEV_RUN_HOURS)]).length).toEqual({ realHours: 336 });
    expect(() => parseArgs(["start", "--hours", "337"])).toThrow("--hours is a whole number from 1 to 336");
    expect(() => parseArgs(["start", "--real-days", "15"])).toThrow("--real-days is a whole number from 1 to 14");
    expect(devRunSeconds({ fastDays: 1344 }, 900)).toBe(14 * DAY);
    expect(() => devRunSeconds({ fastDays: 1345 }, 900)).toThrow("at most 336 real hours (1344 fast days of 900 s)");
  });

  test("bad lengths are refused", () => {
    for (const bad of [["--days", "0"], ["--hours", "1.5"], ["--hours"], ["--real-days", "-1"], ["--hours", "x"]]) {
      expect(() => parseArgs(["start", ...bad])).toThrow("whole number");
    }
    expect(() => parseArgs(["start", "--hours", "5", "--days", "3"])).toThrow("only one of");
    expect(() => parseArgs(["start", "--weeks", "1"])).toThrow("Unknown option --weeks");
  });

  test("spans and times in words", () => {
    expect(spanWords(3 * DAY)).toBe("3 days");
    expect(spanWords(DAY + 3 * 3600 + 5 * 60)).toBe("1 day 3 h 5 min");
    expect(spanWords(45 * 60)).toBe("45 min");
    expect(spanWords(0)).toBe("0 min");
  });
});

describe("the fast run", () => {
  test("starts now and lasts 3 real days by default; the game sees it with the fast day", () => {
    const made = withDevRun(EMPTY, NOW);
    expect(DEV_RUN_DAYS).toBe(14);
    expect(made.series).toMatchObject({ event: "frostmaw", repeat: "once", startsAt: NOW, endsAt: NOW + 3 * DAY });
    expect(made.series.id.startsWith(DEV_SERIES_PREFIX)).toBe(true);
    // It survives the stored doc's checks, and the game reads it as on now.
    const stored = readScheduleDoc(JSON.parse(JSON.stringify(made.doc)));
    const [window] = buildGameSchedule(stored, NOW + 1, 900).frost;
    expect(window).toMatchObject({ startsAt: NOW, endsAt: NOW + 3 * DAY, gapHours: 23, ringDays: [5, 6, 7, 8, 9], daySeconds: 900 });
  });

  test("a 3-real-day run keeps every timer on the fast clock: chain within the hour, rings at 60 to 120 min", () => {
    const stored = readScheduleDoc(JSON.parse(JSON.stringify(withDevRun(EMPTY, NOW, devRunSeconds(DEFAULT_DEV_RUN_LENGTH, 900)).doc)));
    const [window] = buildGameSchedule(stored, NOW + 1, 900).frost;
    // Five steps, four gaps of 23 fast hours (863 s): the chain is done 57.5 min in.
    expect(chainGapSeconds(window!)).toBe(863);
    expect(4 * chainGapSeconds(window!)).toBeLessThan(3600);
    expect([0, 1, 2, 3, 4].map((ring) => (ringOpensAt(window!, ring) - NOW) / 60)).toEqual([60, 75, 90, 105, 120]);
    // Still on at the end of day 3, over at its end.
    expect(buildGameSchedule(stored, NOW + 3 * DAY - 1, 900).frost[0]!.endsAt).toBe(NOW + 3 * DAY);
  });

  test("reset takes the earlier fast run off and starts again from now", () => {
    const first = withDevRun(EMPTY, NOW).doc;
    const again = withDevRun(first, NOW + 600);
    const fast = again.doc.series.filter((one) => one.id.startsWith(DEV_SERIES_PREFIX));
    expect(fast).toHaveLength(1);
    expect(fast[0]!.startsAt).toBe(NOW + 600);
  });

  test("a Frostmaw run on at the same time is cancelled, even a running one; others are left alone", () => {
    const doc: ScheduleDoc = {
      format: 1,
      series: [frostSeries("frostmaw-running", NOW - DAY, 14), frostSeries("frostmaw-later", NOW + 30 * DAY, 14)],
    };
    const made = withDevRun(doc, NOW);
    expect(made.cancelled).toEqual(["frostmaw-running.0"]);
    expect(made.doc.series.find((one) => one.id === "frostmaw-running")!.runs["0"]).toEqual({ cancelled: true });
    expect(made.doc.series.find((one) => one.id === "frostmaw-later")!.runs).toEqual({});
    expect(buildGameSchedule(made.doc, NOW + 1, 900).frost.map((window) => window.startsAt)).toEqual([NOW, NOW + 30 * DAY]);
  });

  test("the dashboard's own lock is untouched: the same change through its rules is refused", () => {
    const doc: ScheduleDoc = { format: 1, series: [frostSeries("frostmaw-running", NOW - DAY, 14)] };
    expect(checkRules(doc, withDevRun(doc, NOW).doc, NOW)?.reason).toBe("locked");
  });

  test("off takes only the fast runs away", () => {
    const doc: ScheduleDoc = { format: 1, series: [frostSeries("frostmaw-later", NOW + 30 * DAY, 14)] };
    const on = withDevRun(doc, NOW).doc;
    expect(withoutDevRuns(on).series.map((one) => one.id)).toEqual(["frostmaw-later"]);
  });
});
