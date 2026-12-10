// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FrostChainLoadState } from "@/api/types";
import { WATCHER_FADE_IN_SECONDS, watcherOut, watcherSeenKey } from "@/game/raid/frostChain";
import type { YardMounts } from "../yardPlugins";

vi.mock("@/api/raid", () => ({ devFrostChain: vi.fn(), makeRaidDue: vi.fn() }));
vi.mock("@/game/classicLook", () => ({ classicLook: () => false }));
vi.mock("@/game/raid/watcherGlide", () => ({
  CameraGlide: class {
    listen(): void {}
    tick(): boolean {
      return false;
    }
    cancel(): void {}
  },
}));
const made = { watchers: 0 };
vi.mock("@/game/raid/FrostWatcher", () => ({
  loadWatcherArt: () => Promise.resolve(null),
  loadPrintArt: () => Promise.resolve(null),
  FrostFootprints: class {},
  FrostWatcher: class {
    view = { position: { x: 0, y: 0 }, getGlobalPosition: () => ({ x: 0, y: 0 }) };
    constructor() {
      made.watchers += 1;
    }
    place(): void {}
    walkTo(): void {}
    pose(): void {}
    destroy(): void {}
  },
}));

const { frostChainPlugin, resetFrostChainPlugin } = await import("./frostChain");
const { screenBusy } = await import("./announcements");

const BASE = "1001";
const NOW = 2_000_000_000;
const NEXT = NOW + 82_800;
const chain = (step: number, played: number | null): FrostChainLoadState => ({
  step,
  played,
  footprints: step === 2,
  nextAt: NEXT,
  rift: false,
});

/** A yard as the plugin sees it: a renderer whose storm is a flag, a modal layer, a scene. */
const yard = (state: FrostChainLoadState | null) => {
  const modal = document.body.appendChild(document.createElement("div"));
  const renderer = {
    frostStorm: false,
    setFrostStorm: vi.fn((on: boolean) => {
      renderer.frostStorm = on;
    }),
    shown: { bounds: { yardWidth: 400, yardHeight: 400 } },
    standAmongBuildings: vi.fn(),
    leaveBuildings: vi.fn(),
    frostGust: vi.fn(),
  };
  const mounts = {
    store: { kind: "main", save: { baseid: BASE, currenttime: NOW, frostchain: state ?? undefined } },
    renderer,
    scene: { plannerOpen: () => false, selectedBuilding: () => null, carrying: () => false, centreOn: vi.fn() },
    camera: {},
    overlay: { modal },
  } as unknown as YardMounts;
  return { mounts, renderer, modal };
};

/** Opens the yard; returns its teardown. */
const open = (mounts: YardMounts): (() => void) => {
  const stop = frostChainPlugin(mounts);
  return typeof stop === "function" ? stop : () => {};
};

/** Runs the clock `ms` on, letting the watcher's art promises settle as it goes. */
const advance = async (ms: number): Promise<void> => {
  for (let left = ms; left > 0; left -= 100) {
    await vi.advanceTimersByTimeAsync(Math.min(100, left));
  }
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame", "performance"] });
  resetFrostChainPlugin();
  made.watchers = 0;
  window.localStorage.clear();
});

afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

describe("Frostmaw's watcher (owner, 10 Dec 2026: 5 s in, back until seen)", () => {
  it("comes 5 s into the visit that played step 2, and counts as seen once faded in", async () => {
    const { mounts, renderer } = yard(chain(2, 2));
    const stop = open(mounts);
    expect(renderer.setFrostStorm).toHaveBeenCalledWith(true, "sweep");
    await advance(4900);
    expect(made.watchers).toBe(0);
    await advance(200);
    expect(made.watchers).toBe(1);
    expect(window.localStorage.getItem(watcherSeenKey(BASE))).toBeNull();
    await advance(WATCHER_FADE_IN_SECONDS * 1000 + 100);
    expect(window.localStorage.getItem(watcherSeenKey(BASE))).toBe(String(NEXT));
    stop();
  });

  it("left before it appeared: the next visit brings the storm and the watcher again", async () => {
    const first = yard(chain(2, 2));
    const stopFirst = open(first.mounts);
    await advance(2000);
    stopFirst();
    expect(made.watchers).toBe(0);

    // The next visit: a new screen (a new renderer), the server's answer no longer playing a step.
    const next = yard(chain(2, null));
    const stop = open(next.mounts);
    expect(next.renderer.setFrostStorm).toHaveBeenCalledWith(true, "sweep");
    await advance(5100);
    expect(made.watchers).toBe(1);
    stop();
  });

  it("once it appeared, a later visit has no storm and no watcher", async () => {
    window.localStorage.setItem(watcherSeenKey(BASE), String(NEXT));
    const { mounts, renderer } = yard(chain(2, null));
    const stop = open(mounts);
    await advance(10_000);
    expect(renderer.setFrostStorm).not.toHaveBeenCalled();
    expect(made.watchers).toBe(0);
    stop();
  });

  it("left during its fade-in, it comes again; left after, it does not", async () => {
    const first = yard(chain(2, 2));
    const stopFirst = open(first.mounts);
    await advance(5000 + 1000);
    expect(made.watchers).toBe(1);
    stopFirst();
    expect(window.localStorage.getItem(watcherSeenKey(BASE))).toBeNull();

    const second = yard(chain(2, null));
    const stopSecond = open(second.mounts);
    await advance(5100 + WATCHER_FADE_IN_SECONDS * 1000 + 100);
    expect(made.watchers).toBe(2);
    stopSecond();

    const third = yard(chain(2, null));
    const stopThird = open(third.mounts);
    await advance(10_000);
    expect(third.renderer.setFrostStorm).not.toHaveBeenCalled();
    expect(made.watchers).toBe(2);
    stopThird();
  });

  it("no return after step 3, before step 2, once step 3 is due, or outside the run", async () => {
    for (const state of [chain(3, null), chain(1, null), { ...chain(2, null), nextAt: NOW }, null]) {
      const { mounts, renderer } = yard(state);
      const stop = open(mounts);
      await advance(6000);
      expect(renderer.setFrostStorm).not.toHaveBeenCalled();
      stop();
    }
    expect(made.watchers).toBe(0);
  });

  it("waits while a window is over the yard, then comes", async () => {
    const { mounts, modal } = yard(chain(2, 2));
    const popup = modal.appendChild(document.createElement("div"));
    const stop = open(mounts);
    await advance(8000);
    expect(made.watchers).toBe(0);
    popup.remove();
    await advance(600);
    expect(made.watchers).toBe(1);
    stop();
  });

  it("while it is out the yard's own pop-ups wait (screenBusy); gone or left, they may come", async () => {
    const { mounts } = yard(chain(2, 2));
    const stop = open(mounts);
    expect(screenBusy(mounts)).toBe(false);
    await advance(5100);
    expect(watcherOut()).toBe(true);
    expect(screenBusy(mounts)).toBe(true);
    stop();
    expect(watcherOut()).toBe(false);
    expect(screenBusy(mounts)).toBe(false);
  });

  it("a store read afresh in the same visit keeps the storm, and the watcher still comes", async () => {
    const { mounts, renderer } = yard(chain(2, 2));
    const stopFirst = open(mounts);
    await advance(2000);
    stopFirst();
    const stop = open(mounts);
    expect(renderer.setFrostStorm).toHaveBeenCalledTimes(1);
    await advance(5100);
    expect(made.watchers).toBe(1);
    stop();
  });
});
