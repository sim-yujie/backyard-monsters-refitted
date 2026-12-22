import { describe, expect, test } from "bun:test";

import { COSTS, fortifyStepsOf, maxLevel } from "../../game-data/buildingCosts.js";
import { maxTrainingLevel } from "../../game-data/monsterCatalogue.js";
import {
  defenderForcesOf,
  dropObstaclesOf,
  flingClashes,
  flingCost,
  flingZoneSize,
  replayAttack,
  type FlingDrop,
} from "../../game-rules/combat/index.js";
import type { BuildingDataMap } from "../../types/BuildingData.js";
import { tribeLayoutFor, tribeLevels, TRIBE_IDS } from "../maproom/v2/tribeLayouts.js";
import { BUILDABLE_TYPES } from "../yard/build.js";
import { BUNKER_TYPE, bunkerCapacity, bunkerSpace, readBunker } from "../yard/bunker.js";
import { kitBuildings, starterKit } from "../yard/starterKit.js";
import { rectOf, sweepOverlaps, withinBounds } from "../yardplanner/layoutGeometry.js";
import {
  PRACTICE_EXPANSION,
  moveBuilding,
  practiceCamp,
  practiceDropPoints,
  practiceHome,
  practiceRival,
} from "./layout.js";
import { dominionRoster } from "./yard.js";

const assertLegal = (buildings: BuildingDataMap): void => {
  const rectangles = Object.values(buildings).map((building) => {
    expect(building).toMatchObject({ X: building.x, Y: building.y });
    expect(Number.isInteger(building.x / 5)).toBe(true);
    expect(Number.isInteger(building.y / 5)).toBe(true);
    return { key: building.id, rect: rectOf(building.t, building.x, building.y) };
  });
  expect(rectangles.every(({ rect }) => withinBounds(rect, PRACTICE_EXPANSION))).toBe(true);
  expect(sweepOverlaps(rectangles)).toBeNull();
};

describe("Dominion practice layouts", () => {
  test("the fully expanded home fits every legal type at its full building allowance", () => {
    const buildings = practiceHome(0);
    assertLegal(buildings);
    const byType = Object.groupBy(Object.values(buildings), (building) => building.t);
    expect(Object.keys(byType).length).toBe(BUILDABLE_TYPES.size + 1);
    for (const t of [14, ...BUILDABLE_TYPES]) {
      const quantity = COSTS[t]!.quantity;
      const entries = byType[t]!;
      expect(entries).toHaveLength(quantity[Math.min(10, quantity.length - 1)]!);
      for (const building of entries) {
        expect(building.l).toBe(maxLevel(t));
        expect(building.fort ?? 0).toBe(fortifyStepsOf(t, "main").length);
        expect(building.cB).toBeUndefined();
      }
    }
    expect(byType[BUNKER_TYPE]?.every((building) => Object.keys(readBunker(building)).length === 0)).toBe(true);
  });

  test("the seed varies the layout and all rival bunkers carry legal garrisons", () => {
    const rival = practiceRival(21);
    assertLegal(rival);
    expect(practiceRival(21)).toEqual(rival);
    expect(practiceHome(21)).not.toEqual(practiceHome(0));
    for (const building of Object.values(rival).filter(({ t }) => t === BUNKER_TYPE)) {
      const contents = readBunker(building);
      const levels = Object.fromEntries(Object.keys(contents).map((id) => [id, maxTrainingLevel(id)]));
      expect(bunkerSpace(contents, levels)).toBeGreaterThan(0);
      expect(bunkerSpace(contents, levels)).toBeLessThanOrEqual(bunkerCapacity(building.l!));
    }
  });

  test("wild camps keep each native layout, including Kozu walls and Abunakki garrisons", () => {
    expect(practiceCamp(0, 25)).toEqual(practiceCamp(1, 25));
    for (const [index, tribe] of TRIBE_IDS.entries()) {
      for (const level of tribeLevels(tribe)) {
        const { save } = tribeLayoutFor(tribe, level);
        const originals = Object.entries(save.buildingdata!);
        const camp = practiceCamp(index + 1, level);
        expect(Object.keys(camp)).toHaveLength(originals.length);
        for (const [key, building] of originals) {
          expect(camp[key]).toEqual({ ...building, x: Number(building.X), y: Number(building.Y) });
        }
      }
    }
  });

  test("a changed bunker garrison cannot change another camp or the native layout", () => {
    const camp = practiceCamp(3, 35);
    const bunker = Object.values(camp).find(({ t, m }) => t === BUNKER_TYPE && m)!;
    const contents = bunker.m as Record<string, number>;
    const [monster] = Object.keys(contents);
    const previous = contents[monster];
    contents[monster] = 0;
    const other = practiceCamp(3, 35)[String(bunker.id)]!;
    expect((other.m as Record<string, number>)[monster]).toBe(previous);
  });

  test("moves a building without changing the starting layout, garrison or upgrade", () => {
    const buildings = practiceRival(0);
    const bunker = Object.values(buildings).find(({ t }) => t === BUNKER_TYPE)!;
    const [x, y] = [-885, -705];
    const moved = moveBuilding(buildings, bunker.id, x, y);
    expect(moved[String(bunker.id)]).toEqual({ ...bunker, X: x, Y: y, x, y });
    expect(buildings[String(bunker.id)]).toBe(bunker);
    expect([bunker.x, bunker.y]).not.toEqual([x, y]);
    assertLegal(moved);
  });

  test("rejects overlaps, off-grid coordinates and out-of-bounds origins for each kind", () => {
    const { buildingdata } = kitBuildings(starterKit(1)!, "shiny", {});
    const core = Object.values(buildingdata).find(({ t }) => t === 112)!;
    const occupied = Object.values(buildingdata).find(({ t }) => t === 21)!;
    expect(() => moveBuilding(buildingdata, core.id, Number(occupied.X), Number(occupied.Y), "outpost")).toThrow("already built");
    expect(() => moveBuilding(buildingdata, core.id, 700, 460, "outpost")).toThrow("outside your yard");
    expect(moveBuilding(buildingdata, core.id, 700, 460)[String(core.id)]).toMatchObject({ X: 700, Y: 460 });
    expect(() => moveBuilding(buildingdata, core.id, 890, 710)).toThrow("outside your yard");
    expect(() => moveBuilding(buildingdata, core.id, 1, 5)).toThrow("five-unit yard grid");
    expect(() => moveBuilding(buildingdata, -1, 0, 0)).toThrow("not in your yard");
  });

  test("the starter camp falls to an affordable army sent from a suggested legal drop", () => {
    const buildingdata = practiceCamp(0, 25);
    const roster = dominionRoster(1, 1_902_000_000);
    const forces = defenderForcesOf({ buildingdata, academy: roster.academy, champion: [] });
    const levels = { C11: maxTrainingLevel("C11") };
    const monsters = { C11: 14 };
    const drops = practiceDropPoints(buildingdata, { monsters }, levels, undefined, "wild");
    expect(drops).toHaveLength(4);
    const events: FlingDrop[] = drops.map(({ x, y }) => ({
      kind: "fling",
      t: 0,
      x,
      y,
      r: flingZoneSize({ monsters }, levels) / 2,
      monsters,
    }));
    expect(flingClashes(events, dropObstaclesOf(buildingdata, null, [], "wild"), levels)).toEqual([]);
    expect(flingCost({ monsters }, levels)).toBeLessThanOrEqual(2250);
    expect(replayAttack({
      buildingdata,
      kind: "wild",
      levels,
      log: { v: 1, seed: 17, events: [events[0]!] },
      ...forces,
    }).damage).toBe(100);
  });
});
