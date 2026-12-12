import { describe, expect, spyOn, test } from "bun:test";

import { DEV_FAST_REFRESH_MS, REFRESH_MS, scheduleRefreshMs } from "../services/events/eventSchedule/scheduleCache.js";
import { buildGameSchedule } from "../services/events/eventSchedule/scheduleGame.js";
import type { ScheduleDoc } from "../services/events/eventSchedule/scheduleDoc.js";
import { logger } from "../utils/logger.js";
import {
  REAL_DAY_SECONDS,
  announceFrostmawDevClock,
  dayOf,
  frostDaySeconds,
  frostDays,
  frostHours,
  readFrostmawDevClock,
} from "./FrostmawDevClock.js";

/**
 * Frostmaw's fast clock (owner, 9 Dec 2026: "1 event day = 15 minutes" on
 * the dev server only): read on a local server, REFUSED in production, and
 * nothing at all changes without it.
 */

const LOCAL = { ENV: "local", FROSTMAW_DEV_DAY_SECONDS: "900" };

describe("FROSTMAW_DEV_DAY_SECONDS", () => {
  test("absent: real days, nothing ignored", () => {
    expect(readFrostmawDevClock({ ENV: "local" })).toEqual({ daySeconds: REAL_DAY_SECONDS, fast: false, ignored: null });
    expect(readFrostmawDevClock({ ENV: "production" })).toEqual({ daySeconds: REAL_DAY_SECONDS, fast: false, ignored: null });
    expect(readFrostmawDevClock({ ENV: "local", FROSTMAW_DEV_DAY_SECONDS: " " }).fast).toBe(false);
  });

  test("on a local server: one Frostmaw day is that many seconds", () => {
    expect(readFrostmawDevClock(LOCAL)).toEqual({ daySeconds: 900, fast: true, ignored: null });
    expect(readFrostmawDevClock({ ...LOCAL, FROSTMAW_DEV_DAY_SECONDS: "'60'" }).daySeconds).toBe(60);
  });

  test("REFUSED in production (ENV or NODE_ENV): real days, and the reason for the log", () => {
    for (const env of [
      { ...LOCAL, ENV: "production" },
      { ...LOCAL, NODE_ENV: "production" },
      { ENV: "production", NODE_ENV: "production", FROSTMAW_DEV_DAY_SECONDS: "60" },
    ]) {
      const clock = readFrostmawDevClock(env);
      expect(clock.daySeconds).toBe(REAL_DAY_SECONDS);
      expect(clock.fast).toBe(false);
      expect(clock.ignored).toContain("PRODUCTION");
    }
  });

  test("refused without ENV=local, and for a bad number", () => {
    expect(readFrostmawDevClock({ FROSTMAW_DEV_DAY_SECONDS: "900" }).fast).toBe(false);
    for (const bad of ["abc", "59", "900.5", "-900", "86401"]) {
      const clock = readFrostmawDevClock({ ...LOCAL, FROSTMAW_DEV_DAY_SECONDS: bad });
      expect(clock).toMatchObject({ daySeconds: REAL_DAY_SECONDS, fast: false });
      expect(clock.ignored).toContain("IGNORED");
    }
  });

  test("a production server says so loudly in the log, and keeps real days", () => {
    const error = spyOn(logger, "error").mockImplementation((() => undefined) as never);
    const warn = spyOn(logger, "warn").mockImplementation((() => undefined) as never);
    error.mockClear();
    warn.mockClear();
    try {
      expect(announceFrostmawDevClock({ ...LOCAL, ENV: "production" }).daySeconds).toBe(REAL_DAY_SECONDS);
      expect(error).toHaveBeenCalledTimes(1);
      expect(String(error.mock.calls[0]?.[0])).toMatch(/FROSTMAW_DEV_DAY_SECONDS is set on a PRODUCTION server: IGNORED/);
      expect(warn).not.toHaveBeenCalled();
      announceFrostmawDevClock(LOCAL);
      expect(String(warn.mock.calls[0]?.[0])).toContain("FROSTMAW DEV CLOCK ON: 1 Frostmaw day = 900 s");
    } finally {
      error.mockRestore();
      warn.mockRestore();
    }
  });

  test("under bun test the process clock is always real, whatever server/.env says", () => {
    expect(frostDaySeconds()).toBe(REAL_DAY_SECONDS);
  });
});

describe("the scaling helpers", () => {
  test("real days: exactly the old seconds", () => {
    expect(frostHours(23, REAL_DAY_SECONDS)).toBe(23 * 3600);
    expect(frostHours(1, REAL_DAY_SECONDS)).toBe(3600);
    expect(frostDays(4, REAL_DAY_SECONDS)).toBe(4 * 86_400);
  });

  test("a 15-minute day: 23 hours are 23/24 of it, a day is 900 s", () => {
    expect(frostHours(23, 900)).toBe(863);
    expect(frostHours(24, 900)).toBe(900);
    expect(frostDays(4, 900)).toBe(3600);
  });

  test("a window's day: its own, else a real one", () => {
    expect(dayOf(null)).toBe(REAL_DAY_SECONDS);
    expect(dayOf({})).toBe(REAL_DAY_SECONDS);
    expect(dayOf({ daySeconds: 900 })).toBe(900);
  });
});

describe("the schedule's re-read", () => {
  test("every minute; every 5 s only on the fast clock; a minute under bun test", () => {
    expect(scheduleRefreshMs(false)).toBe(REFRESH_MS);
    expect(scheduleRefreshMs(true)).toBe(DEV_FAST_REFRESH_MS);
    expect(scheduleRefreshMs()).toBe(REFRESH_MS);
  });
});

describe("the game's Frostmaw windows", () => {
  const START = 1_797_609_600;
  const doc: ScheduleDoc = {
    format: 1,
    series: [{ id: "frostmaw-1", event: "frostmaw", repeat: "once", startsAt: START, endsAt: START + 14 * 86_400, until: null, numbers: {}, runs: {} }],
  };

  test("without the fast clock a window carries no day of its own (live unchanged)", () => {
    const [window] = buildGameSchedule(doc, START + 60, REAL_DAY_SECONDS).frost;
    expect(window).toBeDefined();
    expect("daySeconds" in window!).toBe(false);
    expect(buildGameSchedule(doc, START + 60).frost).toEqual(buildGameSchedule(doc, START + 60, REAL_DAY_SECONDS).frost);
  });

  test("with it, every window carries the fast day", () => {
    expect(buildGameSchedule(doc, START + 60, 900).frost[0]?.daySeconds).toBe(900);
  });
});
