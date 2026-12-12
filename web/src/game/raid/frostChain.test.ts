import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  walkSpeedFor,
  trailCopies,
  trailStride,
  layTrail,
  krampusIn,
  krampusSpot,
  krampusPrintFiles,
  sceneOf,
  KRAMPUS_OUTSIDE,
  KRAMPUS_PRINT_LOOK,
  WATCHER_WALK_SPEED,
  PRINT_LOOK,
  WATCHER_LOOK,
  printFiles,
  watcherFiles,
  trailLayout,
  watcherAlpha,
  watcherFrame,
  watcherWalked,
  WATCHER_DELAY_SECONDS,
  WATCHER_FADE_IN_SECONDS,
  WATCHER_STAND_SECONDS,
  WATCHER_TURN_SECONDS,
  WATCHER_WALK_SECONDS,
  footprintsShown,
  playedKey,
  stormDue,
  watcherDelayMs,
  watcherDue,
  watcherComes,
  watcherKey,
  watcherSeen,
  markWatcherSeen,
  sceneSeenNow,
  seenToTell,
  forgetWatcherSeen,
  watcherSeenKey,
  watcherPhase,
  watcherSpot,
  frostWatchMargin,
  FROST_WATCH_MARGIN,
  WATCHER_OUTSIDE,
  type TrailArt,
  type TrailPrint,
} from "./frostChain";
import { weatherFor } from "@/game/yard/ambient/weather";

const state = (step: number, played: number | null, footprints = step === 2) => ({ step, played, footprints, nextAt: 1000 });

describe("what the load's frostchain draws", () => {
  it("a scene (storm and watchers) on the load that played step 1 or 2; Krampus in scene 2 only", () => {
    expect(stormDue(state(1, 1))).toBe(true);
    expect(stormDue(state(2, 2))).toBe(true);
    expect(stormDue(state(2, null))).toBe(false);
    expect(stormDue(null)).toBe(false);
    expect(watcherDue(state(1, 1))).toBe(true);
    expect(watcherDue(state(2, 2))).toBe(true);
    expect(watcherDue(state(2, null))).toBe(false);
    expect(sceneOf(state(1, null))).toBe(1);
    expect(sceneOf(state(2, 2))).toBe(2);
    expect(sceneOf(state(0, null))).toBeNull();
    expect(sceneOf(state(3, null))).toBeNull();
    expect(krampusIn(1)).toBe(false);
    expect(krampusIn(2)).toBe(true);
    expect(krampusIn(null)).toBe(false);
  });

  it("footprints on later visits after scene 1 and scene 2 until step 3; on the scene's own visit they come after it", () => {
    expect(footprintsShown(state(1, null))).toBe(true);
    expect(footprintsShown(state(2, null))).toBe(true);
    expect(footprintsShown(state(1, 1))).toBe(false);
    expect(footprintsShown(state(2, 2))).toBe(false);
    expect(footprintsShown(state(0, null))).toBe(false);
    expect(footprintsShown(state(3, null))).toBe(false);
  });

  it("a played step is keyed so the same answer plays it once", () => {
    expect(playedKey(state(1, 1))).toBe("1:1000");
    expect(playedKey(state(2, null))).toBeNull();
  });
});

describe("the watcher comes back until it has been seen (owner, 10 Dec 2026)", () => {
  const NOW = 500;
  const memory = (): Storage => {
    const kept = new Map<string, string>();
    return {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => void kept.set(key, value),
      removeItem: (key: string) => void kept.delete(key),
      clear: () => kept.clear(),
      key: () => null,
      get length() {
        return kept.size;
      },
    };
  };

  it("comes on the load that played step 2", () => {
    expect(watcherComes(state(2, 2), false, NOW)).toBe(true);
  });

  it("comes again on a later visit when it never appeared, until step 3 is due", () => {
    expect(watcherComes(state(2, null), false, NOW)).toBe(true);
    expect(watcherComes(state(2, null), false, 999)).toBe(true);
    // Step 3's time come (its raid warned or held back): the chain is never held for the watcher.
    expect(watcherComes(state(2, null), false, 1000)).toBe(false);
  });

  it("never once it has appeared", () => {
    expect(watcherComes(state(2, 2), true, NOW)).toBe(false);
    expect(watcherComes(state(2, null), true, NOW)).toBe(false);
  });

  it("scene 1 too: on its own load, and back until seen or step 2 is due", () => {
    expect(watcherComes(state(1, 1), false, NOW)).toBe(true);
    expect(watcherComes(state(1, null), false, NOW)).toBe(true);
    expect(watcherComes(state(1, null), false, 1000)).toBe(false);
    expect(watcherComes(state(1, null), true, NOW)).toBe(false);
    expect(watcherKey(state(1, 1))).toBe("1000");
  });

  it("never after step 3, before step 1, or outside the run", () => {
    expect(watcherComes(state(3, null), false, NOW)).toBe(false);
    expect(watcherComes(state(4, null), false, NOW)).toBe(false);
    expect(watcherComes(state(0, null), false, NOW)).toBe(false);
    expect(watcherComes(null, false, NOW)).toBe(false);
  });

  it("is seen per step-2 play and per yard, in this browser", () => {
    const store = memory();
    expect(watcherKey(state(2, 2))).toBe("1000");
    expect(watcherKey(state(3, null))).toBeNull();
    expect(watcherSeen(state(2, 2), "1001", store)).toBe(false);
    markWatcherSeen(state(2, 2), "1001", store);
    expect(store.getItem(watcherSeenKey("1001"))).toBe("1000");
    // The visit that played it and every later one in the same play.
    expect(watcherSeen(state(2, 2), "1001", store)).toBe(true);
    expect(watcherSeen(state(2, null), "1001", store)).toBe(true);
    // Another player's yard in the same browser, or step 2 played again (another nextAt): not seen.
    expect(watcherSeen(state(2, null), "2002", store)).toBe(false);
    expect(watcherSeen({ ...state(2, null), nextAt: 9000 }, "1001", store)).toBe(false);
    forgetWatcherSeen("1001", store);
    expect(watcherSeen(state(2, null), "1001", store)).toBe(false);
  });

  it("never marks outside step 2, and a storage that throws only means it may come once more", () => {
    const store = memory();
    markWatcherSeen(state(3, null), "1001", store);
    expect(store.length).toBe(0);
    const broken = { ...memory(), getItem: () => { throw new Error("denied"); }, setItem: () => { throw new Error("full"); } } as Storage;
    expect(() => markWatcherSeen(state(2, 2), "1001", broken)).not.toThrow();
    expect(watcherSeen(state(2, 2), "1001", broken)).toBe(false);
    expect(watcherSeen(state(2, 2), "1001", null)).toBe(false);
  });

  it("seen for the account by the server (patch 11.1), or in this browser; told to the server only when the server does not know", () => {
    const store = memory();
    const server = (seen: boolean | undefined, step = 1) => ({ ...state(step, null), ...(seen === undefined ? {} : { seen }) });
    // The server says seen: seen here too, though this browser never saw it; nothing to tell.
    expect(sceneSeenNow(server(true), "1001", store)).toBe(true);
    expect(seenToTell(server(true), "1001", store)).toBe(false);
    expect(watcherComes(server(true), sceneSeenNow(server(true), "1001", store), NOW)).toBe(false);
    // Not seen anywhere: it comes.
    expect(sceneSeenNow(server(false), "1001", store)).toBe(false);
    expect(seenToTell(server(false), "1001", store)).toBe(false);
    expect(watcherComes(server(false), sceneSeenNow(server(false), "1001", store), NOW)).toBe(true);
    // Seen in this browser before the server kept it: seen, and the server is told.
    markWatcherSeen(server(false), "1001", store);
    expect(sceneSeenNow(server(false), "1001", store)).toBe(true);
    expect(seenToTell(server(false), "1001", store)).toBe(true);
    expect(watcherComes(server(false), sceneSeenNow(server(false), "1001", store), NOW)).toBe(false);
    // An older server that sends no seen: this browser's mark alone, and nothing told.
    expect(sceneSeenNow(server(undefined), "1001", store)).toBe(true);
    expect(seenToTell(server(undefined), "1001", store)).toBe(false);
  });
});

describe("the watcher's timing", () => {
  it("comes 5 s into the visit (owner, 10 Dec 2026): after the storm's 2 s sweep, before a player wanders off", () => {
    expect(WATCHER_DELAY_SECONDS).toBe(5);
    expect(watcherDelayMs()).toBe(5000);
  });

  it("fades in over ~3 s, stands about 15 s (owner, 10 Dec 2026), walks off over ~5 s, then is gone", () => {
    expect(watcherPhase(0).kind).toBe("fadeIn");
    expect(WATCHER_FADE_IN_SECONDS).toBe(3);
    expect(watcherPhase(WATCHER_FADE_IN_SECONDS + 1).kind).toBe("stand");
    expect(WATCHER_STAND_SECONDS).toBe(15);
    expect(WATCHER_WALK_SECONDS).toBe(5);
    expect(watcherPhase(WATCHER_FADE_IN_SECONDS + WATCHER_STAND_SECONDS + 1).kind).toBe("walk");
    expect(watcherPhase(WATCHER_FADE_IN_SECONDS + WATCHER_STAND_SECONDS + WATCHER_WALK_SECONDS + 0.1).kind).toBe("gone");
  });
});

describe("where it stands and walks", () => {
  it("just outside the plot's north-east border, near the north, off every buildable tile", () => {
    const spot = watcherSpot(2000, 2000);
    // Past the border (y = -1000), along it from the top corner (x = -1000).
    expect(spot.y).toBe(-1000 - WATCHER_OUTSIDE);
    expect(spot.x).toBeGreaterThan(-1000);
    expect(spot.x).toBeLessThan(0);
    // ~45 world px square off the border line (its normal is (1, -2)/sqrt(5) on screen).
    const off = (WATCHER_OUTSIDE * 2) / Math.sqrt(5);
    expect(off).toBeGreaterThan(40);
    expect(off).toBeLessThan(50);
  });

  it("grows the main yard's margin to hold it and its prints, only while they show", () => {
    const base = { step: 1, played: null, footprints: false, nextAt: 1 };
    expect(frostWatchMargin(null)).toBe(0);
    expect(frostWatchMargin({ ...base, step: 0 })).toBe(0);
    expect(frostWatchMargin({ ...base, step: 3 })).toBe(0);
    expect(frostWatchMargin({ ...base, played: 1 })).toBe(FROST_WATCH_MARGIN);
    expect(frostWatchMargin(base)).toBe(FROST_WATCH_MARGIN);
    expect(frostWatchMargin({ ...base, step: 2, played: 2 })).toBe(FROST_WATCH_MARGIN);
    expect(frostWatchMargin({ ...base, step: 2, footprints: true })).toBe(FROST_WATCH_MARGIN);
    expect(FROST_WATCH_MARGIN).toBeGreaterThan(WATCHER_OUTSIDE + 110);
    expect(FROST_WATCH_MARGIN).toBeGreaterThan(KRAMPUS_OUTSIDE + 130);
  });

  it("Krampus stands beside the shaman, further along the border and outside it, never on the plot", () => {
    const shaman = watcherSpot(2000, 2000);
    const krampus = krampusSpot(2000, 2000);
    expect(krampus.x).toBeGreaterThan(shaman.x);
    expect(krampus.x).toBeLessThan(1000);
    expect(krampus.y).toBeLessThan(-1000);
    expect(krampus.y).toBeLessThanOrEqual(shaman.y);
  });

  it("idles, turns, walks the art's loop, fades in and out smoothly", () => {
    const idle = [1, 2, 3, 4];
    const walk = [5, 6, 7, 8];
    expect(watcherFrame(0, idle, walk)).toBe(1);
    const walkStart = WATCHER_FADE_IN_SECONDS + WATCHER_STAND_SECONDS;
    // Classic A: frame 5 is its turn, held, then left out of the loop.
    expect(watcherFrame(walkStart + 0.1, idle, walk, WATCHER_WALK_SECONDS, 5)).toBe(5);
    const seenClassic = new Set<number>();
    for (let s = WATCHER_TURN_SECONDS; s < 3; s += 0.02) seenClassic.add(watcherFrame(walkStart + s, idle, walk, WATCHER_WALK_SECONDS, 5));
    expect([...seenClassic].sort()).toEqual([6, 7, 8]);
    expect(watcherAlpha(0)).toBe(0);
    expect(watcherAlpha(WATCHER_FADE_IN_SECONDS + 1)).toBe(1);
    expect(watcherAlpha(walkStart + WATCHER_WALK_SECONDS - 0.01)).toBeLessThan(0.05);
    expect(watcherWalked(walkStart - 1)).toBe(0);
    // Every walker walks its trail and a stride past it in the walk's time, so they go together.
    for (const length of [100, 222, 300]) {
      const speed = walkSpeedFor(length);
      expect(watcherWalked(walkStart + 60, speed)).toBeCloseTo(length + 16);
    }
    expect(watcherWalked(walkStart + 2)).toBeGreaterThan(50);
  });

  it("never shows a frame the art's walk leaves out (Modern A: 6-8, its frame 5 faces the wrong way)", () => {
    const walkStart = WATCHER_FADE_IN_SECONDS + WATCHER_STAND_SECONDS;
    const seen = new Set<number>();
    for (let s = 0; s < WATCHER_WALK_SECONDS; s += 0.02) seen.add(watcherFrame(walkStart + s, [1, 2, 3, 4], [6, 7, 8]));
    expect([...seen].sort()).toEqual([6, 7, 8]);
    // Idle frames only from its idle list, whatever their numbers.
    const idle = new Set<number>();
    for (let s = 0; s < walkStart; s += 0.05) idle.add(watcherFrame(s, [2, 3], [6, 7, 8]));
    expect([...idle].sort()).toEqual([2, 3]);
  });

  it("lays a short trail twice, a stride on, so the walk keeps near the art's pace", () => {
    // Modern B: 101 px of 6 prints; Classic B: 147 px of 7.
    expect(trailCopies(101, 20)).toBe(2);
    expect(trailCopies(147, 24.5)).toBe(1);
    expect(trailCopies(300, 30)).toBe(1);
    const layoutPrints = [
      { file: "p1", at: [0, 60], size: [40, 40] },
      { file: "p2", at: [80, 30], size: [40, 40] },
      { file: "p3", at: [160, 0], size: [40, 40] },
    ] satisfies TrailPrint[];
    const layout = trailLayout({ trail: [200, 100], prints: layoutPrints });
    const one = (laid: typeof layout) => laid.prints[2]!.along;
    expect(trailStride(layout)).toBeCloseTo(one(layout) / 2);
    // The staff's small holes are prints too, but not steps.
    const hole: TrailPrint = { file: "hole", at: [100, 60], size: [10, 8] };
    const staff = trailLayout({ trail: [200, 100], prints: [layoutPrints[0]!, layoutPrints[1]!, hole, layoutPrints[2]!] });
    expect(trailStride(staff)).toBeCloseTo(trailStride(layout));
    const twice = layTrail(layout, 2);
    expect(twice.origins).toHaveLength(2);
    expect(twice.prints).toHaveLength(6);
    expect(twice.prints.map((print) => print.index)).toEqual([0, 1, 2, 0, 1, 2]);
    expect(twice.length).toBeCloseTo(one(layout) * 2 + one(layout) / 2);
    expect(twice.prints[3]!.along).toBeCloseTo(one(layout) + one(layout) / 2);
    // The second copy lies further along the walk, up and to the right: away from the yard.
    expect(twice.origins[1]!.x).toBeGreaterThan(twice.origins[0]!.x);
    expect(twice.origins[1]!.y).toBeLessThan(twice.origins[0]!.y);
    expect(walkSpeedFor(twice.length)).toBeGreaterThan(0);
    expect(Math.abs(walkSpeedFor(twice.length) - WATCHER_WALK_SPEED)).toBeLessThan(WATCHER_WALK_SPEED);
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
  it("lays Krampus's hooves left, right, left across the walk, on and on across the trail's copies (both looks)", () => {
    for (const skin of ["classic", "modern"]) {
      const file = new URL(`../../../../server/public/assets/frostmaw/prints/${skin}/prints-K.${skin}.json`, import.meta.url);
      const art = JSON.parse(readFileSync(file, "utf8")) as TrailArt;
      expect(art.walk).toBeDefined();
      expect(art.prints.length % 2).toBe(0);
      const layout = trailLayout(art);
      const stride = trailStride(layout);
      const laid = layTrail(layout, 3);
      // Each print's middle, across the walk from its centre line (the feet start on it): + one side, - the other.
      const across = laid.prints.map((print) => {
        const size = layout.prints[print.index]!.size;
        const x = print.x + size[0] / 4;
        const y = print.y + size[1] / 4;
        return x * layout.walk.y - y * layout.walk.x;
      });
      across.forEach((side, k) => {
        expect(Math.abs(side)).toBeGreaterThan(5);
        if (k > 0) expect(Math.sign(side)).toBe(-Math.sign(across[k - 1]!));
      });
      // An even step from each hoof to the next, over the copies' seams too.
      laid.prints.slice(1).forEach((print, k) => expect(Math.abs(print.along - laid.prints[k]!.along - stride)).toBeLessThan(2));
    }
  });

  it("walks a trail with a centre line along it, not from its first print to its last", () => {
    // Left, right, left, right: the first and last prints are either side of the line.
    const prints = [
      { file: "p1", at: [0, 0], size: [20, 20] },
      { file: "p2", at: [60, 40], size: [20, 20] },
      { file: "p3", at: [120, 0], size: [20, 20] },
      { file: "p4", at: [180, 40], size: [20, 20] },
    ] satisfies TrailPrint[];
    const leaning = trailLayout({ trail: [200, 60], prints });
    expect(leaning.walk.y).toBeGreaterThan(0.1);
    const layout = trailLayout({ trail: [200, 60], prints, walk: { from: [10, 30], to: [190, 30] } });
    expect(layout.walk).toEqual({ x: 1, y: 0 });
    expect(layout.origin).toEqual({ x: -5, y: -15 });
    expect(layout.prints.map((print) => print.along)).toEqual([0, 30, 60, 90]);
    expect(trailStride(layout)).toBeCloseTo(30);
    const twice = layTrail(layout, 2);
    expect(twice.prints[4]!.along).toBeCloseTo(120);
    expect(twice.prints[4]!.y).toBeCloseTo(twice.prints[0]!.y);
  });
});

describe("the dev picker and the storm's weather", () => {
  it("Krampus's hoof prints are their own files, in both looks", () => {
    expect(krampusPrintFiles(false).json).toContain(`prints/modern/prints-${KRAMPUS_PRINT_LOOK}.modern.json`);
    expect(krampusPrintFiles(true).trail).toContain(`prints/classic/prints-${KRAMPUS_PRINT_LOOK}.classic-trail@2x.png`);
  });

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
