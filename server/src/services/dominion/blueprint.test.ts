import { expect, test } from "bun:test";
import type { BuildingDataMap } from "../../types/BuildingData.js";
import { starterKit, kitBuildings } from "../yard/starterKit.js";
import { applyDominionBlueprint, type DominionPosition } from "./blueprint.js";
import { practiceHome } from "./layout.js";

const positionsOf = (buildings: BuildingDataMap): DominionPosition[] =>
  Object.values(buildings).map(({ id, X, Y }) => ({ id, x: Number(X), y: Number(Y) }));

test("the whole native event yard fits its planner, including each starter kit", () => {
  const home = practiceHome(0);
  expect(applyDominionBlueprint(home, positionsOf(home))).toEqual(home);

  for (const id of [1, 2, 3]) {
    const { buildingdata } = kitBuildings(starterKit(id)!, "shiny", {});
    const placed = applyDominionBlueprint(buildingdata, positionsOf(buildingdata), "outpost");
    expect(Object.keys(placed)).toEqual(Object.keys(buildingdata));
  }
});

test("a swap can finish in one action and preserves levels, repairs, and garrisons", () => {
  const first = { id: 1, t: 22, x: -200, y: 0, X: -200, Y: 0, l: 3, rE: 1, m: { C1: 10 } };
  const second = { id: 2, t: 22, x: 200, y: 0, X: 200, Y: 0, l: 5, fort: 2 };
  const buildings = { "1": first, "2": second };
  const swapped = applyDominionBlueprint(buildings, [{ id: 1, x: 200, y: 0 }, { id: 2, x: -200, y: 0 }]);
  expect(swapped["1"]).toEqual({ ...first, x: 200, X: 200 });
  expect(swapped["2"]).toEqual({ ...second, x: -200, X: -200 });
  expect(buildings["1"].X).toBe(-200);
});

test("incomplete, overlapping, duplicated or out-of-bounds plans refuse without placing anything", () => {
  const buildings: BuildingDataMap = {
    "1": { id: 1, t: 17, x: -100, y: 0, X: -100, Y: 0 },
    "2": { id: 2, t: 17, x: 100, y: 0, X: 100, Y: 0 },
  };
  const [first, second] = positionsOf(buildings);
  expect(() => applyDominionBlueprint(buildings, [first!])).toThrow("Place every building");
  expect(() => applyDominionBlueprint(buildings, [first!, first!])).toThrow("more than once");
  expect(() => applyDominionBlueprint(buildings, [first!, { ...second!, id: 99 }])).toThrow("no longer in your yard");
  expect(() => applyDominionBlueprint(buildings, [first!, { ...second!, x: -100 }])).toThrow("on top of each other");
  expect(() => applyDominionBlueprint(buildings, [first!, { ...second!, x: 1 }])).toThrow("five-unit");
  expect(() => applyDominionBlueprint(buildings, [first!, { ...second!, x: 700 }], "outpost")).toThrow("fit inside");
  expect(positionsOf(buildings)).toEqual([first, second]);
});
