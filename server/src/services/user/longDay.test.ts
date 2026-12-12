import { beforeEach, describe, expect, mock, test } from "bun:test";

import { memoryRedis } from "../../testing/memoryRedis.js";

/**
 * The long-day check (owner, 12 Dec 2026, decision 5): a picture check after
 * 12 UTC hours with real play in a UTC day, then every 2 more hours of play;
 * counted from zero each UTC day; hours counted while the switch is off, no
 * check raised; at most one Redis read and write per player per new hour.
 */

const redis = memoryRedis();
const calls = { get: 0, setex: 0 };
const counted = {
  ...redis,
  get: async (key: string) => {
    calls.get++;
    return redis.get(key);
  },
  setex: async (key: string, ttl: number, value: string) => {
    calls.setex++;
    return redis.setex(key, ttl, value);
  },
};
mock.module("../../server.js", () => ({ postgres: {}, redis: counted }));

const { LONG_DAY_EVERY_HOURS, LONG_DAY_FIRST_HOURS, forgetMarkedHours, hoursIn, longDayDue, longDayKey, noteLongDay } =
  await import("./longDay.js");

const USER = 2503;
const DAY0 = Date.parse("2031-05-01T00:00:00Z");
const HOUR = 3_600_000;
/** Minute `m` of UTC hour `h` of day `d` (0 = DAY0). */
const at = (h: number, m = 5, d = 0) => DAY0 + d * 24 * HOUR + h * HOUR + m * 60_000;

beforeEach(() => {
  redis.clear();
  forgetMarkedHours();
  calls.get = 0;
  calls.setex = 0;
});

describe("the rule", () => {
  test("counts hours in a mask", () => {
    expect(hoursIn(0)).toBe(0);
    expect(hoursIn(0b1011)).toBe(3);
    expect(hoursIn((1 << 24) - 1)).toBe(24);
  });

  test("due at 12 hours, then at 14, 16, ...", () => {
    expect(LONG_DAY_FIRST_HOURS).toBe(12);
    expect(LONG_DAY_EVERY_HOURS).toBe(2);
    expect(longDayDue(11, 0)).toBe(false);
    expect(longDayDue(12, 0)).toBe(true);
    expect(longDayDue(13, 12)).toBe(false);
    expect(longDayDue(14, 12)).toBe(true);
    expect(longDayDue(15, 14)).toBe(false);
    expect(longDayDue(16, 14)).toBe(true);
  });
});

describe("noteLongDay", () => {
  test("raises a check at the 12th hour of play, then every 2 hours", async () => {
    const raisedAt: number[] = [];
    for (let h = 0; h < 24; h++) {
      const trigger = await noteLongDay(USER, at(h), true);
      if (trigger) {
        expect(trigger.rule).toBe("longday");
        raisedAt.push(h + 1);
      }
    }
    // Hours of play when each fired: 12, 14, 16, 18, 20, 22, 24.
    expect(raisedAt).toEqual([12, 14, 16, 18, 20, 22, 24]);
  });

  test("the words say how many hours and which day", async () => {
    let last = null;
    for (let h = 0; h < 12; h++) last = await noteLongDay(USER, at(h), true);
    expect(last?.detail).toBe("real actions in 12 hours of 2031-05-01 (UTC)");
    await noteLongDay(USER, at(12), true);
    const next = await noteLongDay(USER, at(13), true);
    expect(next?.detail).toBe("real actions in 14 hours of 2031-05-01 (UTC), 2 more since the last long-day check");
  });

  test("hours need not be in a row: gaps count as they are", async () => {
    const hours = [0, 2, 4, 6, 8, 9, 10, 12, 14, 16, 18];
    for (const h of hours) expect(await noteLongDay(USER, at(h), true)).toBeNull();
    expect((await noteLongDay(USER, at(20), true))?.rule).toBe("longday");
  });

  test("many actions in one hour count as one hour, and cost one read and write", async () => {
    for (let m = 0; m < 60; m++) await noteLongDay(USER, at(3, m), true);
    expect(calls.get).toBe(1);
    expect(calls.setex).toBe(1);
    const stored = JSON.parse((await redis.get(longDayKey(USER)))!);
    expect(stored).toEqual({ d: "2031-05-01", h: 1 << 3, a: 0 });
  });

  test("a new UTC day starts again from zero", async () => {
    for (let h = 0; h < 11; h++) await noteLongDay(USER, at(h), true);
    // Hour 12 of play would be the next; the day changes first.
    expect(await noteLongDay(USER, at(0, 5, 1), true)).toBeNull();
    const stored = JSON.parse((await redis.get(longDayKey(USER)))!);
    expect(stored).toEqual({ d: "2031-05-02", h: 1, a: 0 });
  });

  test("off: hours still count, no check; turned on mid-day, the next new hour raises one", async () => {
    for (let h = 0; h < 15; h++) expect(await noteLongDay(USER, at(h), false)).toBeNull();
    const trigger = await noteLongDay(USER, at(15), true);
    expect(trigger?.detail).toBe("real actions in 16 hours of 2031-05-01 (UTC)");
    expect(await noteLongDay(USER, at(16), true)).toBeNull();
    expect((await noteLongDay(USER, at(17), true))?.rule).toBe("longday");
  });

  test("an hour another server (or this one before a restart) marked is not counted twice", async () => {
    for (let h = 0; h < 11; h++) await noteLongDay(USER, at(h), true);
    forgetMarkedHours();
    expect(await noteLongDay(USER, at(10, 30), true)).toBeNull();
    expect((await noteLongDay(USER, at(11), true))?.rule).toBe("longday");
  });

  test("players are counted apart", async () => {
    for (let h = 0; h < 11; h++) await noteLongDay(USER, at(h), true);
    expect(await noteLongDay(USER + 1, at(11), true)).toBeNull();
    expect((await noteLongDay(USER, at(11), true))?.rule).toBe("longday");
  });
});
