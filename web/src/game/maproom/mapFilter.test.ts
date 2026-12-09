import { describe, expect, it } from "vitest";
import { CellType, type MapCell, type PlayerCell, type WildMonsterCell } from "@/api/types";
import {
  CampState,
  cellMatchesFilter,
  countMatches,
  filterOn,
  IDLE_ONLY_KEY,
  KitFilter,
  NO_FILTER,
  openingFilter,
  readIdleOnly,
  sameFilter,
  writeIdleOnly,
  type MapFilter,
} from "./mapFilter";

const camp = (overrides: Partial<WildMonsterCell> = {}): WildMonsterCell => ({
  uid: 0,
  b: CellType.WILD_MONSTER,
  i: 130,
  bid: "00000000001002",
  n: "Kozu",
  l: 30,
  dm: 0,
  d: 0,
  ...overrides,
});

const outpost = (overrides: Partial<PlayerCell> = {}): PlayerCell =>
  ({
    uid: 7,
    b: CellType.OUTPOST,
    i: 130,
    bid: "1234",
    n: "me",
    l: 20,
    mine: 1,
    kit: 2,
    pi: 0,
    fr: 0,
    pic_square: null,
    ...overrides,
  }) as PlayerCell;

const water: MapCell = { i: 50 } as MapCell;

describe("mapFilter", () => {
  it("dims nothing with no filter", () => {
    expect(filterOn(NO_FILTER)).toBe(false);
    for (const cell of [camp(), outpost(), water]) expect(cellMatchesFilter(cell, NO_FILTER)).toBe(true);
  });

  it("keeps the kit filter's old meaning: only own outposts in that kit stay bright", () => {
    const mega: MapFilter = { ...NO_FILTER, kit: KitFilter.MEGA };
    expect(cellMatchesFilter(outpost({ kit: 2 }), mega)).toBe(true);
    expect(cellMatchesFilter(outpost({ kit: 3 }), mega)).toBe(false);
    expect(cellMatchesFilter(outpost({ kit: 2, mine: 0 }), mega)).toBe(false);
    expect(cellMatchesFilter(camp(), mega)).toBe(false);
    expect(cellMatchesFilter(water, mega)).toBe(false);
  });

  it("finds own outposts with an idle worker", () => {
    const idle: MapFilter = { ...NO_FILTER, idleOnly: true };
    expect(cellMatchesFilter(outpost({ wi: 1 }), idle)).toBe(true);
    expect(cellMatchesFilter(outpost({ wb: 1 }), idle)).toBe(false);
    expect(cellMatchesFilter(outpost({ wi: 1, b: CellType.HOME_CELL }), idle)).toBe(false);
  });

  it("splits camps into standing and destroyed, a regrown one counting as standing", () => {
    const destroyed: MapFilter = { ...NO_FILTER, camps: CampState.DESTROYED };
    const standing: MapFilter = { ...NO_FILTER, camps: CampState.STANDING };
    expect(cellMatchesFilter(camp({ d: 1, dm: 95 }), destroyed, 100)).toBe(true);
    expect(cellMatchesFilter(camp({ d: 0, dm: 40 }), destroyed, 100)).toBe(false);
    expect(cellMatchesFilter(camp({ d: 0, dm: 40 }), standing, 100)).toBe(true);
    expect(cellMatchesFilter(camp({ d: 1, rg: 50 }), standing, 100)).toBe(true);
    expect(cellMatchesFilter(outpost(), destroyed, 100)).toBe(false);
  });

  it("filters camps by one or more tribes, at any level", () => {
    const filter: MapFilter = { ...NO_FILTER, tribes: ["Kozu", "Abunakki"] };
    expect(cellMatchesFilter(camp({ n: "Kozu", l: 30 }), filter)).toBe(true);
    expect(cellMatchesFilter(camp({ n: "Abunakki", l: 44 }), filter)).toBe(true);
    expect(cellMatchesFilter(camp({ n: "Dreadnaut", l: 30 }), filter)).toBe(false);
    expect(sameFilter(filter, { ...NO_FILTER, tribes: ["Abunakki", "Kozu"] })).toBe(true);
  });

  it("keeps either group's matches bright when both are narrowed", () => {
    const both: MapFilter = { ...NO_FILTER, kit: KitFilter.MEGA, tribes: ["Kozu"] };
    expect(cellMatchesFilter(outpost({ kit: 2 }), both)).toBe(true);
    expect(cellMatchesFilter(camp({ n: "Kozu" }), both)).toBe(true);
    expect(cellMatchesFilter(camp({ n: "Legionnaire" }), both)).toBe(false);
  });

  it("counts each loaded cell once, from the zone that owns it", () => {
    const zone = {
      originX: 0,
      originY: 0,
      data: {
        "1": { "1": camp({ d: 1 }), "2": camp(), "10": camp({ d: 1 }) },
        "3": { "3": outpost({ wi: 1 }) },
        "10": { "1": camp({ d: 1 }) },
      },
    };
    expect(countMatches([zone], { ...NO_FILTER, camps: CampState.DESTROYED })).toEqual({ outposts: 0, camps: 1 });
    expect(countMatches([zone], { ...NO_FILTER, idleOnly: true })).toEqual({ outposts: 1, camps: 0 });
    expect(countMatches([zone], NO_FILTER)).toEqual({ outposts: 0, camps: 0 });
  });
});

describe("the opening filter (owner, 9 Dec, Review Desk)", () => {
  const memoryStore = () => {
    const items = new Map<string, string>();
    return { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => void items.set(key, value) };
  };

  it("keeps Only idle workers until it is turned off, and nothing else", () => {
    const store = memoryStore();
    expect(openingFilter(store)).toEqual(NO_FILTER);
    writeIdleOnly(true, store);
    expect(store.getItem(IDLE_ONLY_KEY)).toBe("1");
    expect(openingFilter(store)).toEqual({ ...NO_FILTER, idleOnly: true });
    writeIdleOnly(false, store);
    expect(openingFilter(store)).toEqual(NO_FILTER);
  });

  it("starts off when the browser's storage cannot be read", () => {
    const broken = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("full");
      },
    };
    expect(() => writeIdleOnly(true, broken)).not.toThrow();
    expect(readIdleOnly(broken)).toBe(false);
  });
});
