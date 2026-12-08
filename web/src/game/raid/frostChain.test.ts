import { describe, expect, it } from "vitest";
import {
  walkSecondsFor,
  PRINT_LOOK,
  WATCHER_LOOK,
  printFiles,
  watcherFiles,
  trailLayout,
  watcherAlpha,
  watcherFrame,
  watcherWalked,
  WATCHER_DELAY_MAX_SECONDS,
  WATCHER_DELAY_MIN_SECONDS,
  WATCHER_FADE_IN_SECONDS,
  WATCHER_STAND_SECONDS,
  WATCHER_WALK_SECONDS,
  footprintsShown,
  playedKey,
  stormDue,
  watcherDelayMs,
  watcherDue,
  watcherPhase,
  watcherSpot,
  frostWatchMargin,
  FROST_WATCH_MARGIN,
  WATCHER_OUTSIDE,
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
  it("outside the plot's top corner (the north), off every buildable tile", () => {
    const spot = watcherSpot(2000, 2000);
    expect(spot.x).toBeLessThan(-1000);
    expect(spot.y).toBeLessThan(-1000);
    expect(spot.y).toBe(spot.x);
  });

  it("grows the main yard's margin to hold it and its prints, only while they show", () => {
    const base = { step: 1, played: null, footprints: false, nextAt: 1 };
    expect(frostWatchMargin(null)).toBe(0);
    expect(frostWatchMargin({ ...base, played: 1 })).toBe(0);
    expect(frostWatchMargin({ ...base, step: 2, played: 2 })).toBe(FROST_WATCH_MARGIN);
    expect(frostWatchMargin({ ...base, step: 2, footprints: true })).toBe(FROST_WATCH_MARGIN);
    expect(FROST_WATCH_MARGIN).toBeGreaterThan(WATCHER_OUTSIDE + 110);
  });

  it("idles, turns, walks the art's loop, fades in and out smoothly", () => {
    const idle = [1, 2, 3, 4];
    const walk = [5, 6, 7, 8];
    expect(watcherFrame(0, idle, walk)).toBe(1);
    const walkStart = WATCHER_FADE_IN_SECONDS + WATCHER_STAND_SECONDS;
    expect(watcherFrame(walkStart + 0.1, idle, walk)).toBe(5);
    expect([6, 7, 8]).toContain(watcherFrame(walkStart + 1, idle, walk));
    expect(watcherAlpha(0)).toBe(0);
    expect(watcherAlpha(WATCHER_FADE_IN_SECONDS + 1)).toBe(1);
    expect(watcherAlpha(walkStart + WATCHER_WALK_SECONDS - 0.01)).toBeLessThan(0.05);
    expect(watcherWalked(walkStart - 1)).toBe(0);
    // A short trail: the walk ends a stride past it.
    const seconds = walkSecondsFor(100);
    expect(watcherWalked(walkStart + 60, seconds)).toBeLessThanOrEqual(100 + 16 + 1);
    expect(watcherAlpha(walkStart + seconds - 0.01, seconds)).toBeLessThan(0.05);
    expect(watcherWalked(walkStart + 2)).toBeGreaterThan(50);
  });

  it("lays a trail with its first print under the feet, walking from the first print to the last", () => {
    const layout = trailLayout({
      trail: [225, 124],
      prints: [
        { file: "p1", at: [0, 85], size: [52, 39] },
        { file: "p2", at: [70, 70], size: [52, 40] },
        { file: "p4", at: [177, 0], size: [48, 37] },
      ],
    });
    expect(layout.origin).toEqual({ x: -13, y: -52.25 });
    expect(layout.walk.x).toBeGreaterThan(0);
    expect(layout.walk.y).toBeLessThan(0);
    expect(layout.prints[0]!.along).toBeCloseTo(0);
    expect(layout.prints[2]!.along).toBeGreaterThan(layout.prints[1]!.along);
    const none = trailLayout({ trail: [289, 158], prints: [] });
    expect(none.walk.x).toBeGreaterThan(0);
  });
});

describe("the dev picker and the storm's weather", () => {
  it("draws the owner's picks: watcher A, footprints B", () => {
    expect(WATCHER_LOOK).toBe("A");
    expect(PRINT_LOOK).toBe("B");
    expect(watcherFiles(true).strip).toBe("/assets/frostmaw/watcher/A/watcher-A.classic-strip@2x.png");
    expect(printFiles(false).trail).toBe("/assets/frostmaw/prints/modern/prints-B.modern-trail@2x.png");
  });

  it("Frostmaw's storm is a Snowstorm over any pick", () => {
    const now = new Date(2026, 6, 1);
    expect(weatherFor({ choice: "sunny", now, christmas: false, frost: true, storm: true })).toBe("snowstorm");
    expect(weatherFor({ choice: "sunny", now, christmas: false, frost: true })).toBe("snow");
  });
});
