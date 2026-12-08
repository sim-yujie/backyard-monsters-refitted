import { describe, expect, it } from "vitest";
import {
  FEET_APART,
  WATCHER_DELAY_MAX_SECONDS,
  WATCHER_DELAY_MIN_SECONDS,
  WATCHER_FADE_IN_SECONDS,
  WATCHER_STAND_SECONDS,
  WATCHER_WALK_SECONDS,
  footprintsOf,
  footprintsShown,
  playedKey,
  stormDue,
  watcherDelayMs,
  watcherDue,
  watcherLook,
  watcherPhase,
  watcherSpot,
  watcherWalkPoint,
} from "./frostChain";
import { weatherFor } from "@/game/yard/ambient/weather";

const state = (step: number, played: number | null, footprints = step === 2) => ({ step, played, footprints, nextAt: 1000 });

describe("what the load's frostchain draws", () => {
  it("storm on the load that played step 1 or 2, the watcher on step 2 only", () => {
    expect(stormDue(state(1, 1))).toBe(true);
    expect(stormDue(state(2, 2))).toBe(true);
    expect(stormDue(state(2, null))).toBe(false);
    expect(stormDue(null)).toBe(false);
    expect(watcherDue(state(1, 1))).toBe(false);
    expect(watcherDue(state(2, 2))).toBe(true);
  });

  it("footprints on later visits until step 3; on the watcher's own visit they come after it", () => {
    expect(footprintsShown(state(2, null))).toBe(true);
    expect(footprintsShown(state(2, 2))).toBe(false);
    expect(footprintsShown(state(3, null))).toBe(false);
  });

  it("a played step is keyed so the same answer plays it once", () => {
    expect(playedKey(state(1, 1))).toBe("1:1000");
    expect(playedKey(state(2, null))).toBeNull();
  });
});

describe("the watcher's timing", () => {
  it("comes 1 to 5 minutes into the visit", () => {
    expect(watcherDelayMs(() => 0)).toBe(WATCHER_DELAY_MIN_SECONDS * 1000);
    expect(watcherDelayMs(() => 0.999999)).toBeLessThanOrEqual(WATCHER_DELAY_MAX_SECONDS * 1000);
    expect(WATCHER_DELAY_MIN_SECONDS).toBe(60);
    expect(WATCHER_DELAY_MAX_SECONDS).toBe(300);
  });

  it("fades in, stands about 30 s, walks off, then is gone", () => {
    expect(watcherPhase(0).kind).toBe("fadeIn");
    expect(watcherPhase(WATCHER_FADE_IN_SECONDS + 1).kind).toBe("stand");
    expect(WATCHER_STAND_SECONDS).toBe(30);
    expect(watcherPhase(WATCHER_FADE_IN_SECONDS + WATCHER_STAND_SECONDS + 1).kind).toBe("walk");
    expect(watcherPhase(WATCHER_FADE_IN_SECONDS + WATCHER_STAND_SECONDS + WATCHER_WALK_SECONDS + 0.1).kind).toBe("gone");
  });
});

describe("where it stands and walks", () => {
  it("just inside the plot's top corner (the north), walking off up and to the left", () => {
    const spot = watcherSpot(2000, 2000);
    expect(spot.x).toBeGreaterThan(-1000);
    expect(spot.x).toBeLessThan(-700);
    expect(spot.y).toBe(spot.x);
    const away = watcherWalkPoint(spot, 1);
    // Up the screen (x + y smaller) and to its left (x - y smaller).
    expect(away.x + away.y).toBeLessThan(spot.x + spot.y);
    expect(away.x - away.y).toBeLessThan(spot.x - spot.y);
  });

  it("leaves two prints where it stood, then one a stride, feet in turn", () => {
    const prints = footprintsOf({ x: 0, y: 0 });
    expect(prints.length).toBeGreaterThan(4);
    expect(Math.hypot(prints[0]!.x - prints[1]!.x, prints[0]!.y - prints[1]!.y)).toBeCloseTo(FEET_APART);
    expect(prints.slice(2).map((print) => print.left)).toEqual(prints.slice(2).map((_, i) => i % 2 === 0));
    expect(footprintsOf({ x: 0, y: 0 })).toEqual(prints);
  });
});

describe("the dev picker and the storm's weather", () => {
  it("the look is the shipped one outside a development build", () => {
    expect(watcherLook(false)).toBe("A");
  });

  it("Frostmaw's storm is a Snowstorm over any pick", () => {
    const now = new Date(2026, 6, 1);
    expect(weatherFor({ choice: "sunny", now, christmas: false, frost: true, storm: true })).toBe("snowstorm");
    expect(weatherFor({ choice: "sunny", now, christmas: false, frost: true })).toBe("snow");
  });
});
