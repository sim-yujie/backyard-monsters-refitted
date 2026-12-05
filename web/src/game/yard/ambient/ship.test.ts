import { afterEach, describe, expect, it, vi } from "vitest";
import type * as Pixi from "pixi.js";

const assets = vi.hoisted(() => ({ load: vi.fn(() => Promise.resolve({})) }));
vi.mock("pixi.js", async (original) => {
  const pixi = await original<typeof Pixi>();
  return { ...pixi, Assets: { ...pixi.Assets, load: assets.load } };
});

import { yardBounds } from "../YardGrid";
import type { Yard } from "../yardModel";
import { pickTake } from "./activeTake";
import { devClock, devLookId, devWeather } from "./devOverrides";
import { LOOK_KEY, lookChoice, onLookChoice, resetYardChoicesForTests, setLookChoice } from "./yardChoice";
import { LIVING_YARD_SHIPPED, livingYardOn } from "./ship";
import { DEFAULT_TAKE_ID } from "./takes";
import { TAKE_A } from "./takes/a";
import { TAKE_B } from "./takes/b";
import { YardAmbient } from "./YardAmbient";
import { enterYardView, offerYardView, resetYardViewForTests, setYardViewDisconnect, yardViewAvailable } from "./yardView";

/**
 * The ship switch (owner, 5 Dec 2026): until the owner picks a look, a
 * production build shows players nothing of the living yard or Yard view
 * and fetches none of its art or sound; a development build has it all.
 */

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

const yard = (): Yard =>
  ({ bounds: yardBounds(5), expansionLevel: 5, foreign: false, kind: "main", buildings: [], mushrooms: [], savedAt: 1 }) as unknown as Yard;

const situation = {
  choice: () => "rain" as const,
  quality: () => "high" as const,
  reducedMotion: () => false,
  reduceEffects: () => false,
  groundIsSnow: () => false,
  groundIsGrassy: () => true,
};

afterEach(() => {
  vi.unstubAllEnvs();
  resetYardViewForTests();
  resetYardChoicesForTests();
  assets.load.mockClear();
});

describe("ship switch", () => {
  it("is off until the owner picks a look", () => {
    expect(LIVING_YARD_SHIPPED).toBe(false);
  });

  it("a development build always has the living yard; production only once shipped", () => {
    expect(livingYardOn(true, false)).toBe(true);
    expect(livingYardOn(false, false)).toBe(false);
    expect(livingYardOn(false, true)).toBe(true);
  });

  it("production: off, no Yard view, no dev picks, the default take", () => {
    vi.stubEnv("DEV", false);
    expect(livingYardOn()).toBe(false);
    offerYardView({ enter: () => {} });
    const disconnect = vi.fn();
    setYardViewDisconnect(disconnect);
    expect(yardViewAvailable()).toBe(false);
    expect(enterYardView()).toBe(false);
    expect(disconnect).not.toHaveBeenCalled();
    expect(devLookId("?yardlook=a")).toBeNull();
    expect(devLookId()).toBeNull();
    expect(devClock()).toBeNull();
    expect(devWeather()).toBeNull();
    expect(pickTake().id).toBe(DEFAULT_TAKE_ID);
  });

  it("development: Yard view offered on the yard", () => {
    expect(livingYardOn()).toBe(true);
    offerYardView({ enter: () => {} });
    setYardViewDisconnect(() => {});
    expect(yardViewAvailable()).toBe(true);
  });

  it("an inactive living yard fetches no art; it fetches only once switched on", () => {
    const ambient = new YardAmbient(TAKE_A, situation);
    ambient.setYard(yard());
    ambient.update({ x: 0, y: 0, width: 1280, height: 720 }, 1280, 720, 0.016);
    expect(assets.load).not.toHaveBeenCalled();
    ambient.setActive(true);
    expect(assets.load).toHaveBeenCalled();
    ambient.destroy();
  });
});

describe("Look pick", () => {
  it("is remembered in this browser, heard at once, and picks the take (production too, once shipped)", () => {
    const store = memoryStore();
    const heard = vi.fn();
    onLookChoice(heard);
    expect(setLookChoice("b", store)).toBe(true);
    expect(store.getItem(LOOK_KEY)).toBe("b");
    expect(lookChoice()).toBe("b");
    expect(pickTake().id).toBe("b");
    vi.stubEnv("DEV", false);
    expect(pickTake().id).toBe("b");
    expect(heard).toHaveBeenCalledWith("b");
    // C is gone: a kept "c" (or anything unknown) is the default take.
    expect(setLookChoice("c", store)).toBe(true);
    expect(store.getItem(LOOK_KEY)).toBeNull();
    expect(pickTake().id).toBe(DEFAULT_TAKE_ID);
  });

  it("swaps a living yard's take without a reload", () => {
    const ambient = new YardAmbient(TAKE_A, situation);
    ambient.setActive(true);
    expect(ambient.takeId).toBe("a");
    const before = assets.load.mock.calls.length;
    ambient.setTake(TAKE_B);
    expect(ambient.takeId).toBe("b");
    expect(assets.load.mock.calls.length).toBeGreaterThan(before);
    ambient.destroy();
  });
});
