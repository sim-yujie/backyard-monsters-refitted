// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AFTER_STEP_MS, FRAME_MAX_MS, FrameWatch, JUDGE_MS, RESUME_MS, SETTLE_MS } from "./frameWatch";
import { nextSmoothStep, SMOOTH_NOTE, SmoothGuard, smoothReportWords, windowCoverWatch, type SmoothGuardOptions } from "./smoothGuard";
import {
  clearSmoothMarks,
  playerPickedSmoothSetting,
  readSmoothMarks,
  resetSmoothCapAtLoad,
  SMOOTH_KEY,
  SMOOTH_MS,
  smoothKept,
  smoothMapLow,
  smoothQualityCapAtLoad,
  smoothQualityLowered,
  smoothStepOn,
  smoothWeatherClear,
  takeSmoothStep,
  type SmoothStep,
} from "./smoothMarks";
import { notePrepareStalled, lowMapHere, PREPARE_RESCUE_KEY } from "@/game/maproom/prepareRescue";
import { mapLowReason } from "@/game/maproom/mapLevel";

/**
 * Patch 11.6, the smoothness guard (owner's fix A, desk card lag1): a screen that stays under
 * ~20 fps for 10 s while it is used steps down one level, says so once, and the step is kept for a
 * week on this device, new betas or not, until the player picks that setting themselves.
 */

const memoryStore = (entries: Record<string, string> = {}): Storage => {
  const kept = new Map(Object.entries(entries));
  return {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
    removeItem: (key: string) => void kept.delete(key),
  } as Storage;
};

/** Feeds `ms` of frames at `fps`, from `from`; returns the clock after, and every verdict. */
const run = (watch: FrameWatch, from: number, ms: number, fps: number, active = true) => {
  const step = 1000 / fps;
  const verdicts = [];
  let now = from;
  for (; now < from + ms; now += step) {
    const verdict = watch.frame(now, active);
    if (verdict) verdicts.push({ at: now, ...verdict });
  }
  return { now, verdicts };
};

describe("FrameWatch: when the frames are slow enough to act on", () => {
  it("says so after 10 s of slow panning, once the scene has settled", () => {
    const watch = new FrameWatch();
    watch.start(0);
    const { verdicts } = run(watch, 0, SETTLE_MS + JUDGE_MS + 2_000, 8);
    expect(verdicts.length).toBeGreaterThan(0);
    const first = verdicts[0]!;
    // Not before the settling time plus 10 s of counted frames.
    expect(first.at).toBeGreaterThanOrEqual(SETTLE_MS + JUDGE_MS - 200);
    expect(first.fps).toBeCloseTo(8, 0);
    expect(first.slowShare).toBe(1);
  });

  it("never judges in the first seconds of loading", () => {
    const watch = new FrameWatch();
    watch.start(0);
    expect(run(watch, 0, SETTLE_MS - 1, 2).verdicts).toEqual([]);
  });

  it("never lowers a smooth screen, nor one that is only slow while loading", () => {
    const watch = new FrameWatch();
    watch.start(0);
    expect(run(watch, 0, 60_000, 25).verdicts).toEqual([]);
    // A strong device with one long loading hitch (a 3 s frame) in the middle of a smooth pan.
    const hitch = new FrameWatch();
    hitch.start(0);
    let { now } = run(hitch, 0, SETTLE_MS + 4_000, 60);
    now += 30_000; // one 30 s freeze: counted as FRAME_MAX_MS at most
    expect(hitch.frame(now, true)).toBeNull();
    expect(run(hitch, now, 20_000, 60).verdicts).toEqual([]);
    expect(FRAME_MAX_MS).toBeLessThan(JUDGE_MS);
  });

  it("judges Map Room 2 by its drawn frames, between which it has many quick empty ones", () => {
    const watch = new FrameWatch();
    watch.start(0);
    // Each 600 ms drawn frame followed by ten 16 ms frames with nothing new: 1.5 fps of pictures.
    let now = 0;
    const verdicts = [];
    while (now < SETTLE_MS + 20_000) {
      for (const ms of [600, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16]) {
        now += ms;
        const verdict = watch.frame(now, true);
        if (verdict) verdicts.push(verdict);
      }
    }
    expect(verdicts.length).toBeGreaterThan(0);
    expect(verdicts[0]!.fps).toBeLessThan(20);
  });

  it("does not take a few hitches in a smooth pan for slowness", () => {
    const watch = new FrameWatch();
    watch.start(0);
    let now = SETTLE_MS;
    const verdicts = [];
    for (let second = 0; second < 30; second++) {
      // Four 1 s stalls in 30 s (a picture decoding), smooth 60 fps otherwise.
      const frames = second % 7 === 0 ? [1000] : Array.from({ length: 60 }, () => 1000 / 60);
      for (const ms of frames) {
        now += ms;
        const verdict = watch.frame(now, true);
        if (verdict) verdicts.push(verdict);
      }
    }
    expect(verdicts).toEqual([]);
  });

  it("counts only the frames the scene says are in use, and never across a gap", () => {
    const watch = new FrameWatch();
    watch.start(0);
    // The map standing still: its frames are cheap or skipped, not counted.
    expect(run(watch, 0, 60_000, 5, false).verdicts).toEqual([]);
    expect(watch.countedMs).toBe(0);
  });

  it("adds up short pans within the minute", () => {
    const watch = new FrameWatch();
    watch.start(0);
    let now = SETTLE_MS;
    const verdicts = [];
    // 2 s pans at 6 fps, with 3 s still between them.
    for (let pan = 0; pan < 8; pan++) {
      const panned = run(watch, now, 2_000, 6);
      verdicts.push(...panned.verdicts);
      now = run(watch, panned.now, 3_000, 30, false).now;
    }
    expect(verdicts.length).toBeGreaterThan(0);
  });

  it("waits again after a step, and after the tab comes back", () => {
    const watch = new FrameWatch();
    watch.start(0);
    const first = run(watch, 0, SETTLE_MS + JUDGE_MS + 500, 8);
    const at = first.verdicts[0]!.at;
    watch.stepped(at);
    // Nothing during the wait plus a fresh 10 s.
    expect(run(watch, at, AFTER_STEP_MS + JUDGE_MS - 500, 8).verdicts).toEqual([]);
    const back = new FrameWatch();
    back.start(0);
    run(back, 0, SETTLE_MS + 5_000, 8);
    back.resume(SETTLE_MS + 5_000);
    // The first frames after the tab returns do not count; the run before it still does.
    expect(run(back, SETTLE_MS + 5_000, RESUME_MS - 100, 1).verdicts).toEqual([]);
  });
});

/** A guard on a clock the test moves, over a memory store. */
const guardOn = (store: Storage, overrides: Partial<SmoothGuardOptions> = {}) => {
  let clock = 0;
  const applied: SmoothStep[] = [];
  const notes: string[] = [];
  const reports: string[] = [];
  const guard = new SmoothGuard({
    scene: "yard",
    changes: () => true,
    apply: (step) => void applied.push(step),
    notify: (text) => void notes.push(text),
    report: (step, verdict) => void reports.push(smoothReportWords("yard", step, verdict)),
    now: () => clock,
    store: () => store,
    hidden: () => false,
    enabled: () => true,
    ...overrides,
  });
  guard.start();
  const frames = (ms: number, fps: number, active = true) => {
    const end = clock + ms;
    for (; clock < end; clock += 1000 / fps) guard.frame(active);
  };
  return { guard, applied, notes, reports, frames };
};

describe("SmoothGuard: one step at a time, never while hidden or covered", () => {
  beforeEach(() => {
    clearSmoothMarks(memoryStore());
    resetSmoothCapAtLoad();
  });

  it("steps the yard down when it pans slowly: weather first, then Low, then stops", () => {
    const store = memoryStore();
    const { applied, notes, reports, frames } = guardOn(store);
    frames(SETTLE_MS + JUDGE_MS + 200, 8);
    expect(applied).toEqual(["weather"]);
    expect(notes).toEqual([SMOOTH_NOTE]);
    expect(reports[0]).toMatch(/^yard weather: 8\.0 fps, 100% in slow frames, over 10 s$/);
    expect(smoothWeatherClear(store)).toBe(true);
    // Still slow: the next step only after the wait and a fresh 10 s.
    frames(AFTER_STEP_MS + JUDGE_MS - 500, 8);
    expect(applied).toEqual(["weather"]);
    frames(1_000, 8);
    expect(applied).toEqual(["weather", "low"]);
    // At its lowest it stops, and says nothing more.
    frames(120_000, 8);
    expect(applied).toEqual(["weather", "low"]);
    expect(notes).toHaveLength(2);
  });

  it("never steps while the tab is hidden", () => {
    const store = memoryStore();
    const { applied, frames } = guardOn(store, { hidden: () => true });
    frames(120_000, 4);
    expect(applied).toEqual([]);
    expect(readSmoothMarks(store)).toEqual({});
  });

  it("sees a popup over the game, and looks again at most twice a second", () => {
    const root = document.createElement("div");
    document.body.append(root);
    let clock = 0;
    const covered = windowCoverWatch(() => root, () => clock);
    expect(covered()).toBe(false);
    const backdrop = document.createElement("div");
    backdrop.className = "popup-backdrop";
    document.body.append(backdrop);
    expect(covered()).toBe(false);
    clock = 600;
    expect(covered()).toBe(true);
    backdrop.remove();
    root.remove();
  });

  it("never steps while a window covers the game", () => {
    const { applied, frames } = guardOn(memoryStore(), { covered: () => true });
    frames(120_000, 4);
    expect(applied).toEqual([]);
  });

  it("never steps when the player is not using the screen", () => {
    const { applied, frames } = guardOn(memoryStore());
    frames(120_000, 4, false);
    expect(applied).toEqual([]);
  });

  it("does not step where it cannot remember the step (site data blocked)", () => {
    const blocked = {
      getItem: () => null,
      setItem: () => {
        throw new Error("blocked");
      },
      removeItem: () => undefined,
    } as unknown as Storage;
    const { applied, notes, frames } = guardOn(blocked);
    frames(SETTLE_MS + JUDGE_MS + 200, 4);
    expect(applied).toEqual([]);
    expect(notes).toEqual([]);
  });

  it("passes over a step that would change nothing (the weather is Clear already)", () => {
    const store = memoryStore();
    expect(nextSmoothStep("yard", (step) => step !== "weather", store)).toBe("low");
    expect(nextSmoothStep("map", (step) => step !== "mapLow", store)).toBeNull();
    expect(nextSmoothStep("map", () => false, store)).toBeNull();
  });
});

describe("Map Room 2: the guard stops at Low, never the plain tiles", () => {
  // A live player on Modern saw Map Room 2 in its plain tiles, which look like Classic's map, from
  // beta 11.6 on: a slow map was stepped to Low, then to the plain tiles, kept for a week.
  it("has no step after Low on the map", () => {
    const store = memoryStore();
    expect(nextSmoothStep("map", () => true, store)).toBe("mapLow");
    takeSmoothStep("mapLow", store);
    expect(nextSmoothStep("map", () => true, store)).toBeNull();
  });

  it("a slow map at Low stays painted: nothing is taken, no note", () => {
    const store = memoryStore();
    takeSmoothStep("mapLow", store);
    const applied: string[] = [];
    const guard = new SmoothGuard({ scene: "map", changes: () => true, apply: (step) => applied.push(step), notify: () => applied.push("note"), store: () => store });
    expect(guard.stepDown({ fps: 3, slowShare: 1, judgedMs: JUDGE_MS })).toBe(false);
    expect(applied).toEqual([]);
    expect(store.getItem(SMOOTH_KEY)).not.toContain("mapPlain");
  });
});

describe("What the guard keeps", () => {
  afterEach(() => resetSmoothCapAtLoad());

  it("stays stepped down after a new version or beta, unlike the map rescue's marks", () => {
    const store = memoryStore();
    const now = Date.UTC(2026, 11, 13);
    takeSmoothStep("mapLow", store, now);
    notePrepareStalled(store, false, now, "2.0.0-beta.11");
    notePrepareStalled(store, false, now, "2.0.0-beta.11");
    expect(lowMapHere(store, now, "2.0.0-beta.11")).toBe(true);
    // Beta 12 (or patch 11.7) ships: the rescue forgets, the guard does not.
    expect(lowMapHere(store, now + 1000, "2.0.0-beta.12")).toBe(false);
    expect(store.getItem(PREPARE_RESCUE_KEY)).toBeNull();
    expect(smoothMapLow(store, now + 1000)).toBe(true);
    expect(store.getItem(SMOOTH_KEY)).not.toMatch(/beta|ver/);
    expect(mapLowReason({ own: "medium", chosen: false, classic: false, memoryGb: 8, parallelCompile: true, heldLow: false, smoothLow: true })).toBe("smooth");
  });

  it("lasts a week", () => {
    const store = memoryStore();
    const now = Date.UTC(2026, 11, 13);
    takeSmoothStep("weather", store, now);
    expect(smoothStepOn("weather", store, now + SMOOTH_MS - 1)).toBe(true);
    expect(smoothStepOn("weather", store, now + SMOOTH_MS)).toBe(false);
  });

  it("holds the whole game's Quality at Low from the next page load", () => {
    const store = memoryStore();
    takeSmoothStep("low", store);
    resetSmoothCapAtLoad();
    expect(smoothQualityCapAtLoad(store)).toBe("low");
  });

  it("gives way to the player's own pick in Settings, and does not take that setting again this week", async () => {
    const store = memoryStore();
    const now = Date.UTC(2026, 11, 13);
    takeSmoothStep("weather", store, now);
    takeSmoothStep("mapLow", store, now);
    // Weather: Snowstorm picked again in Settings.
    playerPickedSmoothSetting("weather", store, now + 1000);
    expect(smoothWeatherClear(store, now + 1000)).toBe(false);
    expect(smoothKept("weather", store, now + 1000)).toBe(true);
    expect(nextSmoothStep("yard", () => true, store, now + 2000)).toBe("low");
    // Quality picked in Settings: the map's hold goes too, and the guard leaves the Quality alone.
    playerPickedSmoothSetting("quality", store, now + 3000);
    expect(smoothQualityLowered(store, now + 3000)).toBe(false);
    expect(nextSmoothStep("yard", () => true, store, now + 4000)).toBeNull();
    expect(nextSmoothStep("map", () => true, store, now + 4000)).toBeNull();
    // A week on, the guard may step again.
    expect(nextSmoothStep("map", () => true, store, now + 3000 + SMOOTH_MS)).toBe("mapLow");
  });

  it("is cleared by the real Settings calls (setWeatherChoice, setQuality)", async () => {
    vi.resetModules();
    const { setWeatherChoice } = await import("@/game/yard/ambient/weather");
    const { setQuality } = await import("@/game/quality");
    const marks = await import("./smoothMarks");
    const store = memoryStore();
    marks.takeSmoothStep("weather", store);
    marks.takeSmoothStep("low", store);
    marks.takeSmoothStep("mapPlain", store);
    setWeatherChoice("snowstorm", store);
    expect(marks.smoothWeatherClear(store)).toBe(false);
    expect(marks.smoothStepOn("low", store)).toBe(true);
    setQuality("medium", store);
    expect(marks.smoothQualityLowered(store)).toBe(false);
    expect(marks.smoothKept("quality", store)).toBe(true);
  });
});
