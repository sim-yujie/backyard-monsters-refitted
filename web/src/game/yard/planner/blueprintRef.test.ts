import { describe, expect, it } from "vitest";
import { yardSize } from "../YardGrid";
import {
  beyondPlotBands,
  clampFade,
  DEFAULT_PREFS,
  FADE_MAX,
  FADE_MIN,
  isTrapType,
  loadRefPrefs,
  madeForBiggerYard,
  refTiles,
  saveRefPrefs,
  shareNodes,
} from "./blueprintRef";
import { tileRect } from "./blueprint";

/** Shared blueprints (beta 12, owner 18 Dec 2026): what a share sends and what the layer draws. */

describe("shareNodes", () => {
  const plan = [
    { id: 1, t: 14, x: -60, y: -60, l: 9 },
    { id: 2, t: 24, x: 100, y: 100, l: 1 },
    { id: 3, t: 117, x: 140, y: 100 },
    { id: 4, t: 17, x: 0, y: 200, l: 4 },
  ];

  it("leaves the traps out unless ticked, and never sends ids or levels", () => {
    expect(shareNodes(plan, false)).toEqual([
      { t: 14, x: -60, y: -60 },
      { t: 17, x: 0, y: 200 },
    ]);
    const all = shareNodes(plan, true);
    expect(all.map((node) => node.t)).toEqual([14, 24, 117, 17]);
    expect(all.every((node) => Object.keys(node).join() === "t,x,y")).toBe(true);
  });

  it("knows the traps: Booby, Heavy and the Ice Spike", () => {
    expect([24, 117, 166].every(isTrapType)).toBe(true);
    expect([14, 17, 21].some(isTrapType)).toBe(false);
  });
});

describe("refTiles", () => {
  it("draws each building at its footprint, in its colour, named when wide enough", () => {
    const tiles = refTiles({ nodes: [{ t: 21, x: 200, y: 200 }, { t: 17, x: 0, y: 0 }] }, "main");
    expect(tiles[0]!.rect).toEqual(tileRect(21, 200, 200));
    expect(tiles[0]!.label).not.toBe("");
    expect(tiles[1]!.label).toBe("");
  });
});

describe("a blueprint for a bigger yard", () => {
  it("is told apart by its plot size", () => {
    expect(madeForBiggerYard({ expansion: 4 }, 2)).toBe(true);
    expect(madeForBiggerYard({ expansion: 2 }, 2)).toBe(false);
    expect(madeForBiggerYard({ expansion: 1 }, 2)).toBe(false);
  });

  it("shades a ring of four bands exactly between the two plots", () => {
    expect(beyondPlotBands(2, 2)).toEqual([]);
    expect(beyondPlotBands(1, 3)).toEqual([]);
    const bands = beyondPlotBands(4, 1);
    expect(bands).toHaveLength(4);
    const [outerW, outerH] = yardSize(4);
    const [innerW, innerH] = yardSize(1);
    const area = bands.reduce((sum, band) => sum + band.width * band.height, 0);
    expect(area).toBeCloseTo(outerW * outerH - innerW * innerH);
  });
});

describe("the layer's remembered controls", () => {
  const memory = () => {
    const store = new Map<string, string>();
    return { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => void store.set(key, value) };
  };

  it("keeps each yard kind's choice apart and holds the fade to 20-80%", () => {
    const storage = memory();
    expect(loadRefPrefs("main", storage)).toEqual(DEFAULT_PREFS);
    saveRefPrefs("main", { active: "BP-7KQ2X", visible: false, fade: 35 }, storage);
    expect(loadRefPrefs("main", storage)).toEqual({ active: "BP-7KQ2X", visible: false, fade: 35 });
    expect(loadRefPrefs("inferno", storage)).toEqual(DEFAULT_PREFS);
    expect(clampFade(5)).toBe(FADE_MIN);
    expect(clampFade(99)).toBe(FADE_MAX);
    expect(clampFade("x")).toBe(DEFAULT_PREFS.fade);
  });

  it("falls back to the defaults on a broken store", () => {
    expect(loadRefPrefs("main", { getItem: () => "{nope" })).toEqual(DEFAULT_PREFS);
    expect(loadRefPrefs("main", null)).toEqual(DEFAULT_PREFS);
  });
});
