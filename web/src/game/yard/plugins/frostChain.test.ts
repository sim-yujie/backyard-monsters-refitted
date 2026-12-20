// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FrostChainLoadState } from "@/api/types";
import {
  LOCK_SAFETY_MARGIN_SECONDS,
  SCENE_SECONDS,
  WATCHER_DELAY_SECONDS,
  WATCHER_FADE_IN_SECONDS,
  WATCHER_WAIT_MAX_SECONDS,
  sceneLocked,
  watcherSeenKey,
} from "@/game/raid/frostChain";
import type { YardMounts } from "../yardPlugins";

/** The word to the server that a scene was seen (patch 11.1). */
const api = vi.hoisted(() => ({ markFrostSceneSeen: vi.fn(), reported: vi.fn() }));
vi.mock("@/api/raid", () => ({ devFrostChain: vi.fn(), makeRaidDue: vi.fn(), markFrostSceneSeen: api.markFrostSceneSeen }));
vi.mock("@/game/classicLook", () => ({ classicLook: () => false }));
// A scene's safety end goes on the owner's dashboard (frozen scene, 20 Dec 2026).
vi.mock("@/game/bugReport/errorReporter", async (original) => ({
  ...(await original<Record<string, unknown>>()),
  reportCaughtErrorWithDetail: api.reported,
}));
vi.mock("@/game/raid/watcherGlide", () => ({
  GLIDE_OUT_SECONDS: 1,
  CameraGlide: class {
    listen(): void {}
    tick(): boolean {
      return false;
    }
    cancel(): void {}
  },
}));
/** What the scenes made: figures, and the prints laid (by whose art). */
const made = { watchers: 0, krampus: 0, prints: [] as string[], shown: [] as string[], poseFails: false };
const figure = () => ({
  view: { position: { x: 0, y: 0 }, getGlobalPosition: () => ({ x: 0, y: 0 }) },
  place(): void {},
  walkTo(): void {},
  pose(): void {
    if (made.poseFails) throw new Error("pose failed");
  },
  destroy(): void {},
});
vi.mock("@/game/raid/FrostWatcher", () => ({
  loadWatcherArt: () => Promise.resolve(null),
  loadPrintArt: (_classic: boolean, krampus = false) =>
    Promise.resolve({ whose: krampus ? "krampus" : "shaman", layout: { walk: { x: 0.9, y: -0.4 } } }),
  FrostFootprints: class {
    view = { onRender: null };
    length = 200;
    constructor(private readonly art: { whose: string }) {
      made.prints.push(art.whose);
    }
    place(): void {}
    show(_walked: number, done: boolean): void {
      if (done && !made.shown.includes(this.art.whose)) made.shown.push(this.art.whose);
    }
    destroy(): void {}
  },
  FrostWatcher: class {
    constructor() {
      made.watchers += 1;
      Object.assign(this, figure());
    }
  },
}));
vi.mock("@/game/raid/KrampusShade", () => ({
  KrampusShade: class {
    ready = true;
    constructor() {
      made.krampus += 1;
      Object.assign(this, figure());
    }
  },
}));

const { frostChainPlugin, resetFrostChainPlugin } = await import("./frostChain");
const { holdForBoard, resetStartupGate } = await import("@/game/noticeBoard/startupGate");
const { screenBusy, screenBusyExceptBoard } = await import("./announcements");
const { FROSTMAW_LINES, HIDDEN_SPEAKER } = await import("@/game/raid/frostmawLines");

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
  // The game's root (#game-root), with the overlay in it, as App builds them.
  const gameRoot = document.body.appendChild(document.createElement("div"));
  const root = gameRoot.appendChild(document.createElement("div"));
  const modal = document.body.appendChild(document.createElement("div"));
  // The screen's content layer: the dock's Map, the top bar, and the zoom rail.
  const content = root.appendChild(document.createElement("div"));
  const dock = content.appendChild(document.createElement("nav"));
  const map = dock.appendChild(document.createElement("button"));
  map.textContent = "Map";
  const hud = content.appendChild(document.createElement("header"));
  const zoom = content.appendChild(document.createElement("div"));
  zoom.className = "yard-viewtools";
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
    overlay: { root, modal, content },
  } as unknown as YardMounts;
  return { mounts, renderer, modal, content, gameRoot, dock, hud, zoom, map };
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
  made.krampus = 0;
  made.prints = [];
  made.shown = [];
  made.poseFails = false;
  resetStartupGate();
  api.reported.mockReset();
  window.localStorage.clear();
  api.markFrostSceneSeen.mockReset();
  api.markFrostSceneSeen.mockResolvedValue({ error: 0, seen: true });
});

afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

/** From the watchers' first frame to their last, ms, and the delay before them. */
const DELAY = WATCHER_DELAY_SECONDS * 1000;
const SCENE = SCENE_SECONDS * 1000;

describe("Frostmaw's scenes (owner, 10 Dec 2026: scene 1 the shaman, scene 2 the shaman and Krampus)", () => {
  it("scene 1: the storm, the shaman alone 5 s in, its prints as it walks off", async () => {
    const { mounts, renderer } = yard(chain(1, 1));
    const stop = open(mounts);
    expect(renderer.setFrostStorm).toHaveBeenCalledWith(true, "sweep");
    await advance(DELAY - 100);
    expect(made.watchers).toBe(0);
    await advance(200);
    expect(made.watchers).toBe(1);
    expect(made.krampus).toBe(0);
    expect(made.prints).toEqual(["shaman"]);
    await advance(SCENE + 200);
    expect(made.shown).toEqual(["shaman"]);
    stop();
  });

  it("scene 2: the shaman and Krampus together, and both their prints", async () => {
    const { mounts } = yard(chain(2, 2));
    const stop = open(mounts);
    // Krampus's sheet is asked for as the yard opens, so he is in when he comes.
    expect(made.krampus).toBe(1);
    await advance(DELAY + 100);
    expect(made.watchers).toBe(1);
    expect(made.prints.sort()).toEqual(["krampus", "shaman"]);
    await advance(SCENE + 200);
    expect(made.shown.sort()).toEqual(["krampus", "shaman"]);
    stop();
  });

  it("the prints lie as the yard opens after a scene: the shaman's after scene 1, both after scene 2; none from step 3", async () => {
    for (const [step, whose] of [
      [1, ["shaman"]],
      [2, ["krampus", "shaman"]],
      [3, []],
    ] as const) {
      made.shown = [];
      window.localStorage.setItem(watcherSeenKey(BASE), String(NEXT));
      const { mounts } = yard(chain(step, null));
      const stop = open(mounts);
      await advance(500);
      expect(made.shown.sort()).toEqual(whose);
      expect(sceneLocked()).toBe(false);
      stop();
    }
    expect(made.watchers).toBe(0);
  });
});

describe("the scene's lock (owner, 10 Dec 2026: Weather anomaly detected. Stay indoors!)", () => {
  it("locks from the storm until the watchers have gone: a banner, the buttons inert, the zoom rail kept", async () => {
    const { mounts, content, gameRoot, dock, hud, zoom } = yard(chain(2, 2));
    const stop = open(mounts);
    expect(sceneLocked()).toBe(true);
    // The banner on the game's root, where the maintenance banner stands, not among the greyed doors
    // (the owner's iPhone drew no banner there, 10 Dec 2026).
    expect(gameRoot.querySelector(":scope > .weather-lock")?.textContent).toContain("Stay indoors!");
    expect(content.querySelector(".weather-lock")).toBeNull();
    expect(content.classList.contains("weather-locked")).toBe(true);
    expect(dock.hasAttribute("inert")).toBe(true);
    expect(hud.hasAttribute("inert")).toBe(true);
    expect(zoom.hasAttribute("inert")).toBe(false);
    // A door added while it plays is locked too.
    const late = content.appendChild(document.createElement("button"));
    await advance(100);
    expect(late.hasAttribute("inert")).toBe(true);
    // Still locked a moment before they have walked off.
    await advance(DELAY + SCENE - 500);
    expect(sceneLocked()).toBe(true);
    await advance(800);
    expect(sceneLocked()).toBe(false);
    expect(document.querySelector(".weather-lock")).toBeNull();
    expect(content.classList.contains("weather-locked")).toBe(false);
    for (const element of [dock, hud, late]) expect(element.hasAttribute("inert")).toBe(false);
    stop();
  });

  it("the banner's X takes it away for the scene; the yard stays locked until the watchers have gone", async () => {
    const { mounts, gameRoot, dock } = yard(chain(1, 1));
    const stop = open(mounts);
    gameRoot.querySelector<HTMLButtonElement>(".weather-lock__close")!.click();
    expect(gameRoot.querySelector(".weather-lock")).toBeNull();
    expect(sceneLocked()).toBe(true);
    expect(dock.hasAttribute("inert")).toBe(true);
    // Through the watchers' coming and standing: the banner does not come back.
    await advance(DELAY + SCENE - 500);
    expect(document.querySelector(".weather-lock")).toBeNull();
    expect(sceneLocked()).toBe(true);
    await advance(800);
    expect(sceneLocked()).toBe(false);
    expect(dock.hasAttribute("inert")).toBe(false);
    stop();
  });

  it("the whole lock lasts about 25-28 s (owner)", () => {
    expect(WATCHER_DELAY_SECONDS + SCENE_SECONDS).toBeGreaterThanOrEqual(25);
    expect(WATCHER_DELAY_SECONDS + SCENE_SECONDS).toBeLessThanOrEqual(28);
  });

  it("the yard's own pop-ups wait from the storm until the watchers have gone and the shaman has had his word (screenBusy)", async () => {
    const { mounts } = yard(chain(1, 1));
    const stop = open(mounts);
    expect(screenBusy(mounts)).toBe(true);
    await advance(DELAY + SCENE + 300);
    // As they walk off, the shaman's line for step 1, unnamed (owner, 12 Dec 2026, `frostmawLines.ts`).
    const says = document.querySelector<HTMLElement>(".frostmaw-says");
    expect(says?.hidden).toBe(false);
    expect(says?.querySelector(".frostmaw-says__name")?.textContent).toBe(HIDDEN_SPEAKER);
    expect(says?.textContent).toContain(FROSTMAW_LINES.step1[0]);
    expect(screenBusy(mounts)).toBe(true);
    says?.querySelector<HTMLButtonElement>(".frostmaw-says__close")?.click();
    expect(screenBusy(mounts)).toBe(false);
    stop();
    expect(document.querySelector(".frostmaw-says")).toBeNull();
  });

  it("left mid-scene: the lock goes with the yard", async () => {
    const { mounts, dock } = yard(chain(2, 2));
    const stop = open(mounts);
    await advance(DELAY + 2000);
    stop();
    expect(sceneLocked()).toBe(false);
    expect(dock.hasAttribute("inert")).toBe(false);
  });

  it("no scene, no lock: seen, or outside the run", async () => {
    window.localStorage.setItem(watcherSeenKey(BASE), String(NEXT));
    for (const state of [chain(2, null), chain(1, null), null]) {
      const { mounts, dock } = yard(state);
      const stop = open(mounts);
      expect(sceneLocked()).toBe(false);
      expect(dock.hasAttribute("inert")).toBe(false);
      stop();
    }
  });
});

describe("back until seen (owner, 10 Dec 2026), both scenes", () => {
  for (const step of [1, 2]) {
    it(`scene ${step}: left before the watchers appeared, the next visit brings the storm, the lock and them again`, async () => {
      const first = yard(chain(step, step));
      const stopFirst = open(first.mounts);
      await advance(2000);
      stopFirst();
      expect(made.watchers).toBe(0);

      // The next visit: a new screen (a new renderer), the server's answer no longer playing a step.
      const next = yard(chain(step, null));
      const stop = open(next.mounts);
      expect(next.renderer.setFrostStorm).toHaveBeenCalledWith(true, "sweep");
      expect(sceneLocked()).toBe(true);
      await advance(DELAY + 100);
      expect(made.watchers).toBe(1);
      expect(made.krampus).toBe(step === 2 ? 2 : 0);
      stop();
    });

    it(`scene ${step}: left during the fade-in it comes again; left after, it does not`, async () => {
      const first = yard(chain(step, step));
      const stopFirst = open(first.mounts);
      await advance(DELAY + 1000);
      expect(made.watchers).toBe(1);
      stopFirst();
      expect(window.localStorage.getItem(watcherSeenKey(BASE))).toBeNull();

      const second = yard(chain(step, null));
      const stopSecond = open(second.mounts);
      await advance(DELAY + 100 + WATCHER_FADE_IN_SECONDS * 1000 + 100);
      expect(made.watchers).toBe(2);
      expect(window.localStorage.getItem(watcherSeenKey(BASE))).toBe(String(NEXT));
      stopSecond();

      const third = yard(chain(step, null));
      const stopThird = open(third.mounts);
      await advance(10_000);
      expect(third.renderer.setFrostStorm).not.toHaveBeenCalled();
      expect(made.watchers).toBe(2);
      stopThird();
    });
  }

  it("scene 1 seen, then step 2 played: scene 2 still comes (its own play)", async () => {
    window.localStorage.setItem(watcherSeenKey(BASE), String(NEXT - 900));
    const { mounts } = yard(chain(2, 2));
    const stop = open(mounts);
    await advance(DELAY + 100);
    expect(made.watchers).toBe(1);
    stop();
  });

  it("no return after step 3, before step 1, once the next step is due, or outside the run", async () => {
    for (const state of [chain(3, null), chain(0, null), { ...chain(2, null), nextAt: NOW }, { ...chain(1, null), nextAt: NOW }, null]) {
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

  it("a store read afresh in the same visit keeps the storm, and the watchers still come", async () => {
    const { mounts, renderer } = yard(chain(2, 2));
    const stopFirst = open(mounts);
    await advance(2000);
    stopFirst();
    const stop = open(mounts);
    expect(renderer.setFrostStorm).toHaveBeenCalledTimes(1);
    await advance(DELAY + 100);
    expect(made.watchers).toBe(1);
    stop();
  });
});

describe("seen per account, on any device (live patch 11.1)", () => {
  /** The server's answer: the step done, none played on this load, and whether it was seen on this account. */
  const told = (step: number, seen: boolean): FrostChainLoadState => ({ ...chain(step, null), seen });

  for (const step of [1, 2]) {
    it(`scene ${step}: seen on another device (the server says so): no storm, no lock, no watchers; only the prints`, async () => {
      const { mounts, renderer, dock } = yard(told(step, true));
      const stop = open(mounts);
      expect(renderer.setFrostStorm).not.toHaveBeenCalled();
      expect(sceneLocked()).toBe(false);
      expect(dock.hasAttribute("inert")).toBe(false);
      await advance(DELAY + SCENE + 500);
      expect(made.watchers).toBe(0);
      expect(made.krampus).toBe(0);
      expect(made.shown.sort()).toEqual(step === 2 ? ["krampus", "shaman"] : ["shaman"]);
      expect(api.markFrostSceneSeen).not.toHaveBeenCalled();
      stop();
    });
  }

  it("not seen anywhere: it plays, and once the watchers have faded in the server is told (and this browser keeps it too)", async () => {
    const { mounts, renderer } = yard(told(1, false));
    const stop = open(mounts);
    expect(renderer.setFrostStorm).toHaveBeenCalledWith(true, "sweep");
    expect(sceneLocked()).toBe(true);
    await advance(DELAY + 100);
    expect(made.watchers).toBe(1);
    expect(api.markFrostSceneSeen).not.toHaveBeenCalled();
    await advance(WATCHER_FADE_IN_SECONDS * 1000 + 200);
    expect(api.markFrostSceneSeen).toHaveBeenCalledTimes(1);
    expect(api.markFrostSceneSeen).toHaveBeenCalledWith(1);
    expect(window.localStorage.getItem(watcherSeenKey(BASE))).toBe(String(NEXT));
    stop();
  });

  it("the load that plays the step: the scene and the word, with step 2's number", async () => {
    const { mounts } = yard({ ...chain(2, 2), seen: false });
    const stop = open(mounts);
    await advance(DELAY + 100 + WATCHER_FADE_IN_SECONDS * 1000 + 200);
    expect(api.markFrostSceneSeen).toHaveBeenCalledWith(2);
    stop();
  });

  it("seen in this browser before the server kept it: the server is told as the yard opens, and it does not play again", async () => {
    window.localStorage.setItem(watcherSeenKey(BASE), String(NEXT));
    const { mounts, renderer } = yard(told(1, false));
    const stop = open(mounts);
    expect(api.markFrostSceneSeen).toHaveBeenCalledTimes(1);
    expect(api.markFrostSceneSeen).toHaveBeenCalledWith(1);
    expect(renderer.setFrostStorm).not.toHaveBeenCalled();
    expect(sceneLocked()).toBe(false);
    await advance(DELAY + SCENE + 500);
    expect(made.watchers).toBe(0);
    expect(made.shown).toEqual(["shaman"]);
    stop();
    // The yard opened again on the same answer in this page: not told twice.
    const again = yard(told(1, false));
    const stopAgain = open(again.mounts);
    await advance(500);
    expect(api.markFrostSceneSeen).toHaveBeenCalledTimes(1);
    stopAgain();
  });

  it("the word lost: this browser's mark keeps the scene from playing here, and the next visit tells the server again", async () => {
    api.markFrostSceneSeen.mockRejectedValue(new Error("offline"));
    const first = yard(told(1, false));
    const stopFirst = open(first.mounts);
    await advance(DELAY + 100 + WATCHER_FADE_IN_SECONDS * 1000 + 200);
    expect(api.markFrostSceneSeen).toHaveBeenCalledTimes(1);
    expect(window.localStorage.getItem(watcherSeenKey(BASE))).toBe(String(NEXT));
    stopFirst();

    api.markFrostSceneSeen.mockResolvedValue({ error: 0, seen: true });
    const next = yard(told(1, false));
    const stop = open(next.mounts);
    expect(api.markFrostSceneSeen).toHaveBeenCalledTimes(2);
    expect(next.renderer.setFrostStorm).not.toHaveBeenCalled();
    expect(sceneLocked()).toBe(false);
    await advance(DELAY + SCENE + 500);
    expect(made.watchers).toBe(1);
    stop();
  });
});

describe("a scene always ends and gives the yard back (frozen scene, 20 Dec 2026)", () => {
  /** The Notice Board as it waits to open by itself (`plugins/noticeBoard.ts` openWhenFree): holding the screen while anything else has it. */
  const boardWaiting = (mounts: YardMounts) => {
    const board = { opened: false };
    holdForBoard();
    const look = (): void => {
      if (screenBusyExceptBoard(mounts)) {
        holdForBoard();
        setTimeout(look, 500);
      } else board.opened = true;
    };
    setTimeout(look, 500);
    return board;
  };

  it("the Notice Board due to open by itself waits for the scene, and the scene does not wait for it (beta 12's deadlock)", async () => {
    for (const step of [1, 2]) {
      const { mounts, dock } = yard(chain(step, step));
      const stop = open(mounts);
      const board = boardWaiting(mounts);
      await advance(DELAY + 100);
      expect(made.watchers).toBe(1);
      expect(board.opened).toBe(false);
      await advance(SCENE + 300);
      expect(sceneLocked()).toBe(false);
      expect(dock.hasAttribute("inert")).toBe(false);
      // The shaman's word, then the board.
      document.querySelector<HTMLButtonElement>(".frostmaw-says__close")?.click();
      await advance(600);
      expect(board.opened).toBe(true);
      expect(api.reported).not.toHaveBeenCalled();
      stop();
      document.body.replaceChildren();
      resetStartupGate();
      resetFrostChainPlugin();
      made.watchers = 0;
      window.localStorage.clear();
    }
  });

  it("a window that never goes: the watchers come anyway once they have waited their longest, and the yard is let go", async () => {
    const { mounts, modal, dock } = yard(chain(1, 1));
    modal.appendChild(document.createElement("div"));
    const stop = open(mounts);
    await advance(DELAY + WATCHER_WAIT_MAX_SECONDS * 1000 - 600);
    expect(made.watchers).toBe(0);
    await advance(1200);
    expect(made.watchers).toBe(1);
    await advance(SCENE + 300);
    expect(sceneLocked()).toBe(false);
    expect(dock.hasAttribute("inert")).toBe(false);
    stop();
  });

  it("a hidden page: they wait for the player however long, and come once the page is shown", async () => {
    const { mounts } = yard(chain(1, 1));
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    const stop = open(mounts);
    await advance(DELAY + WATCHER_WAIT_MAX_SECONDS * 1000 + 5000);
    expect(made.watchers).toBe(0);
    expect(sceneLocked()).toBe(true);
    hidden.mockReturnValue(false);
    await advance(600);
    expect(made.watchers).toBe(1);
    hidden.mockRestore();
    stop();
  });

  it("the yard never drawn: the lock's safety gives the yard back, and says so on the dashboard", async () => {
    const { mounts, renderer, dock } = yard(chain(1, 1));
    (renderer as { shown: unknown }).shown = null;
    const stop = open(mounts);
    const longest = DELAY + (WATCHER_WAIT_MAX_SECONDS + 6 + SCENE_SECONDS + LOCK_SAFETY_MARGIN_SECONDS) * 1000;
    await advance(longest - 1000);
    expect(sceneLocked()).toBe(true);
    await advance(1500);
    expect(sceneLocked()).toBe(false);
    expect(dock.hasAttribute("inert")).toBe(false);
    expect(document.querySelector(".weather-lock")).toBeNull();
    expect(api.reported).toHaveBeenCalledWith(expect.stringContaining("safety end"), expect.any(String));
    stop();
  });

  it("an error while they play: the yard is given back at once, and the error reported", async () => {
    const { mounts, dock } = yard(chain(2, 2));
    const stop = open(mounts);
    made.poseFails = true;
    await advance(DELAY + 300);
    expect(sceneLocked()).toBe(false);
    expect(dock.hasAttribute("inert")).toBe(false);
    expect(api.reported).toHaveBeenCalledWith(expect.stringContaining("Frostmaw scene"), expect.stringContaining("pose failed"));
    stop();
  });
});
