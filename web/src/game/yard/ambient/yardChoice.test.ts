import { afterEach, describe, expect, it, vi } from "vitest";
import { coverAlpha, gradeColour, SNOW_COVER_SECONDS, stepSnowCover } from "./ambientRules";
import { daylightAt, localMinutes } from "./dayClock";
import { devClockMinutes } from "./devOverrides";
import { TAKE_A } from "./takes/a";
import { WEATHER_MIX } from "./weather";
import {
  FAST_LOOP_MINUTES,
  fastClockAt,
  fastLoopAt,
  fastMinutes,
  HELD_TIMES,
  LOOK_CHOICES,
  LOOK_KEY,
  lookChoice,
  onTimeChoice,
  parseTimePick,
  pickedMinutes,
  resetYardChoicesForTests,
  savedLookChoice,
  savedTimePick,
  setLookChoice,
  setTimeChoice,
  TIME_KEY,
  PLAY_MINUTES,
  TIME_CHOICES,
  timePick,
  yardMinutes,
} from "./yardChoice";
import { enterYardView, leaveYardView, offerYardView, resetYardViewForTests, setYardViewDisconnect } from "./yardView";

const memoryStore = (): Storage => {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => [...data.keys()][index] ?? null,
    removeItem: (key) => void data.delete(key),
    setItem: (key, value) => void data.set(key, value),
  };
};

const blocked = {
  getItem: () => {
    throw new Error("blocked");
  },
  setItem: () => {
    throw new Error("blocked");
  },
  removeItem: () => {
    throw new Error("blocked");
  },
} as unknown as Storage;

afterEach(() => resetYardChoicesForTests());

/** The grade the yard shows at `minutes`, in clear weather (take A). */
const gradeAt = (minutes: number): number => gradeColour(TAKE_A.grade, daylightAt(minutes), WEATHER_MIX.clear);

describe("Fast clock: why the dev picker's old Fast looked dead (owner, 5 Dec 2026)", () => {
  it("the old Fast (12:00, 60 times as fast) left the yard exactly as it was for over five real minutes", () => {
    const start = Date.now();
    const old = { minutes: 12 * 60, speed: 60, from: start };
    const noon = gradeAt(devClockMinutes(old, start));
    let unchanged = 0;
    for (let second = 0; second < 15 * 60; second++) {
      if (gradeAt(devClockMinutes(old, start + second * 1000)) !== noon) break;
      unchanged = second;
    }
    // From 12:00 the plain day runs to 17:30 on the clock: 330 real seconds of nothing.
    expect(unchanged).toBeGreaterThan(300);
  });

  it("the new Fast loops a whole day in 24 minutes, 4 of dawn, 8 of day, 4 of dusk, 8 of night", () => {
    expect(FAST_LOOP_MINUTES).toBe(24);
    expect(fastClockAt(0)).toBeCloseTo(5 * 60 + 30); // dawn starts
    expect(fastClockAt(4)).toBeCloseTo(7 * 60); // day
    expect(fastClockAt(12)).toBeCloseTo(18 * 60); // dusk
    expect(fastClockAt(16)).toBeCloseTo(19 * 60 + 30); // night
    expect(fastClockAt(24)).toBeCloseTo(5 * 60 + 30);
    for (const minutes of [0, 300, 330, 400, 700, 1080, 1100, 1200, 1439]) {
      expect(fastClockAt(fastLoopAt(minutes))).toBeCloseTo(minutes, 6);
    }
  });

  it("starts from the device's clock at the moment it is picked, and runs on", () => {
    const since = new Date(2026, 11, 5, 18, 0).getTime();
    expect(fastMinutes(since, since)).toBeCloseTo(18 * 60);
    // Dusk (18:00-19:30) takes 4 real minutes: 2 minutes on it is 18:45.
    expect(fastMinutes(since, since + 2 * 60_000)).toBeCloseTo(18 * 60 + 45);
    expect(fastMinutes(since, since + 4 * 60_000)).toBeCloseTo(19 * 60 + 30);
    expect(fastMinutes(since, since + 24 * 60_000)).toBeCloseTo(18 * 60);
  });

  it("never holds the light still for much more than 8 real minutes, and moves it smoothly, frame to frame", () => {
    const since = new Date(2026, 11, 5, 12, 0).getTime();
    let still = 0;
    let longest = 0;
    let last = gradeAt(fastMinutes(since, since));
    for (let second = 1; second <= 24 * 60; second++) {
      const now = gradeAt(fastMinutes(since, since + second * 1000));
      still = now === last ? still + 1 : 0;
      longest = Math.max(longest, still);
      last = now;
    }
    expect(longest).toBeLessThanOrEqual(8.5 * 60);
    // From noon the dusk starts within 4 real minutes (the old Fast took 5.5).
    let firstChange = 0;
    const noon = gradeAt(fastMinutes(since, since));
    while (gradeAt(fastMinutes(since, since + firstChange * 1000)) === noon) firstChange++;
    expect(firstChange).toBeLessThan(4 * 60 + 30);
    // Dusk to night moves in many small steps at 60 frames a second.
    const dusk = new Date(2026, 11, 5, 18, 0).getTime();
    for (let frame = 0; frame < 4 * 60 * 60; frame++) {
      const a = daylightAt(fastMinutes(dusk, dusk + (frame * 1000) / 60)).night;
      const b = daylightAt(fastMinutes(dusk, dusk + ((frame + 1) * 1000) / 60)).night;
      expect(Math.abs(b - a)).toBeLessThan(0.002);
    }
  });

  it("inside Daydream the yard's clock follows the pick: real, held, or Fast", () => {
    const now = new Date(2026, 11, 5, 9, 15).getTime();
    expect(yardMinutes(now, null, { choice: "real" }, true)).toBeCloseTo(localMinutes(new Date(now)));
    expect(yardMinutes(now, null, { choice: "night" }, true)).toBe(HELD_TIMES.night);
    expect(yardMinutes(now, null, { choice: "dusk" }, true)).toBe(HELD_TIMES.dusk);
    expect(yardMinutes(now, null, { choice: "fast", since: now }, true)).toBe(pickedMinutes({ choice: "fast", since: now }, now));
    expect(pickedMinutes({ choice: "fast", since: now }, now + 60_000)).toBeGreaterThan(9 * 60 + 15);
    // A `?yardtime=` address wins in a development build.
    expect(yardMinutes(now, { minutes: 60, speed: 0 }, { choice: "night" }, true)).toBe(60);
  });

  it("normal play always shows the day, whatever the pick (owner, 6 Dec 2026)", () => {
    const night = new Date(2026, 11, 5, 23, 30).getTime();
    expect(PLAY_MINUTES).toBe(HELD_TIMES.day);
    for (const choice of TIME_CHOICES) {
      const pick = choice === "fast" ? { choice, since: night - 7 * 60_000 } : { choice };
      expect(yardMinutes(night, null, pick, false)).toBe(PLAY_MINUTES);
      expect(daylightAt(yardMinutes(night, null, pick, false))).toEqual({ night: 0, warmth: 0 });
    }
    // Daydream closed is the default: the module's own flag, false until Daydream opens.
    expect(yardMinutes(night, null, { choice: "night" })).toBe(PLAY_MINUTES);
    // The dev `?yardtime=` clock still wins, for filming either mode.
    expect(yardMinutes(night, { minutes: 22 * 60, speed: 0 }, { choice: "day" }, false)).toBe(22 * 60);
  });

  it("follows Daydream opening and closing", () => {
    const now = new Date(2026, 11, 5, 10, 30).getTime();
    const pick = { choice: "night" } as const;
    offerYardView({ enter: () => {} });
    setYardViewDisconnect(() => {});
    expect(yardMinutes(now, null, pick)).toBe(PLAY_MINUTES);
    expect(enterYardView()).toBe(true);
    expect(yardMinutes(now, null, pick)).toBe(HELD_TIMES.night);
    leaveYardView();
    expect(yardMinutes(now, null, pick)).toBe(PLAY_MINUTES);
    resetYardViewForTests();
  });
});

describe("Time pick", () => {
  it("is saved in this browser and read back; Fast keeps the moment it started", () => {
    const store = memoryStore();
    const heard = vi.fn();
    onTimeChoice(heard);
    expect(savedTimePick(store)).toEqual({ choice: "real" });
    expect(setTimeChoice("dusk", store)).toBe(true);
    expect(store.getItem(TIME_KEY)).toBe("dusk");
    expect(setTimeChoice("fast", store, 1_000_000)).toBe(true);
    expect(store.getItem(TIME_KEY)).toBe("fast@1000000");
    expect(savedTimePick(store)).toEqual({ choice: "fast", since: 1_000_000 });
    // Picking Fast again keeps the loop running rather than starting it over.
    setTimeChoice("fast", store, 5_000_000);
    expect(timePick()).toEqual({ choice: "fast", since: 1_000_000 });
    expect(setTimeChoice("real", store)).toBe(true);
    expect(store.getItem(TIME_KEY)).toBeNull();
    expect(heard).toHaveBeenCalledTimes(4);
  });

  it("reads anything unknown, or blocked site data, as Real", () => {
    expect(parseTimePick("noon")).toEqual({ choice: "real" });
    expect(parseTimePick("fast")).toEqual({ choice: "real" });
    expect(parseTimePick("night")).toEqual({ choice: "night" });
    expect(savedTimePick(blocked)).toEqual({ choice: "real" });
    expect(setTimeChoice("night", blocked)).toBe(false);
    expect(timePick()).toEqual({ choice: "night" });
  });
});

describe("Look pick", () => {
  it("offers Light, Buttercup, Bluebell and Russet, saved in this browser", () => {
    expect(LOOK_CHOICES.map((one) => one.id)).toEqual(["placeholder", "a", "b", "d"]);
    expect(LOOK_CHOICES.map((one) => one.label)).toEqual(["Light", "Buttercup", "Bluebell", "Russet"]);
    const store = memoryStore();
    expect(savedLookChoice(store)).toBeNull();
    expect(setLookChoice("a", store)).toBe(true);
    expect(store.getItem(LOOK_KEY)).toBe("a");
    expect(savedLookChoice(store)).toBe("a");
    expect(lookChoice()).toBe("a");
    setLookChoice(null, store);
    expect(store.getItem(LOOK_KEY)).toBeNull();
    store.setItem(LOOK_KEY, "c");
    expect(savedLookChoice(store)).toBeNull();
    expect(savedLookChoice(blocked)).toBeNull();
  });
});

describe("Snowstorm ground", () => {
  it("whitens over a minute, stays white, and melts over a minute", () => {
    expect(SNOW_COVER_SECONDS).toBe(60);
    let cover = 0;
    for (let t = 0; t < 30; t += 0.5) cover = stepSnowCover(cover, true, 0.5);
    expect(cover).toBeCloseTo(0.5);
    for (let t = 0; t < 30; t += 0.5) cover = stepSnowCover(cover, true, 0.5);
    expect(cover).toBeCloseTo(1);
    for (let t = 0; t < 300; t += 0.5) cover = stepSnowCover(cover, true, 0.5);
    expect(cover).toBe(1);
    for (let t = 0; t < 60; t += 0.5) cover = stepSnowCover(cover, false, 0.5);
    expect(cover).toBeCloseTo(0);
    expect(coverAlpha(0)).toBe(0);
    expect(coverAlpha(0.5)).toBeCloseTo(0.5);
    expect(coverAlpha(1)).toBe(1);
  });

  it("grades a Snowstorm darker and colder than Snow, and Sunny warmer than Clear", () => {
    const day = daylightAt(12 * 60);
    const channels = (colour: number) => [(colour >> 16) & 0xff, (colour >> 8) & 0xff, colour & 0xff] as const;
    const storm = channels(gradeColour(TAKE_A.grade, day, WEATHER_MIX.snowstorm));
    const snow = channels(gradeColour(TAKE_A.grade, day, WEATHER_MIX.snow));
    expect(storm[0] + storm[1] + storm[2]).toBeLessThan(snow[0] + snow[1] + snow[2] - 60);
    expect(storm[2]).toBeGreaterThan(storm[0]);
    const sunny = channels(gradeColour(TAKE_A.grade, day, WEATHER_MIX.sunny));
    expect(sunny[0]).toBeGreaterThan(sunny[2]);
    expect(gradeColour(TAKE_A.grade, day, WEATHER_MIX.clear)).toBe(0xffffff);
  });
});
