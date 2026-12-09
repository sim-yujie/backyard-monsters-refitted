import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { createBattle } from "./engine.js";
import { buildPathGrid, cellOf, footprintCellAxis, GRID_WIDTH } from "./grid.js";
import { buildEngineYard, type EngineBuilding } from "./yard.js";
import type { CombatBuildingDataMap } from "./types.js";

/**
 * Creeps keep out of walls on their way to buildings (owner, 9 Dec 2026,
 * `BattleOptions.footprintCells`).
 *
 * Found on yardtester's yard (6 Dec 2026), whose walls nearly all stand at an
 * X ending in 5, off the 10-unit lattice: Gorgo walked along wall lines and
 * stopped inside them to break the next wall. A creep stands on cell corners,
 * and such a wall held the cells from the one its anchor falls in, so the
 * corner past its far edge, half under the wall, counted as open ground. Now a
 * building holds the cells whose corner lies in its footprint, and a creep on
 * foot never cuts a standing wall's corner: no diagonal step through one, no
 * early turn at a waypoint through one, no straight walk through one when it
 * stands beside its target. What is left is the waypoint jiggle Flash has, a
 * fifth of a cell (2 units) either way.
 */

const YARD = JSON.parse(
  readFileSync(
    fileURLToPath(new URL("../../../../test/fixtures/yardtester-walls-yard.json", import.meta.url)),
    "utf8",
  ),
) as CombatBuildingDataMap;

/** How far a yard point lies inside a footprint: its distance to the nearest edge. */
const depthIn = (wall: EngineBuilding, x: number, y: number): number =>
  Math.min(x - wall.cx, wall.cx + wall.w - x, y - wall.cy, wall.cy + wall.h - y);

type Champion = { t: number; l: number; pl: number };

/**
 * Flings a champion at a point on a ring round the yard and returns the
 * deepest it stood inside a standing wall while on a building, not a defender.
 */
const deepestOnRoute = (champion: Champion, drop: readonly [number, number], footprintCells?: false) => {
  const yard = buildEngineYard({ buildingdata: structuredClone(YARD) });
  const walls = yard.buildings.filter((building) => building.kind === "wall");
  const battle = createBattle(yard, {
    seed: 7,
    playerLevel: 40,
    ...(footprintCells === false ? { footprintCells } : {}),
  });
  battle.apply({ kind: "fling", t: 0, x: drop[0], y: drop[1], r: 0, monsters: {}, champion });
  let deepest = 0;
  for (let tick = 0; tick < 6000 && !battle.over(); tick += 1) {
    battle.step();
    for (const creep of battle.creeps()) {
      if (creep.friendly || creep.flying || creep.hp <= 0 || creep.targetCreep >= 0) continue;
      for (const wall of walls) {
        if (wall.hp > 0) deepest = Math.max(deepest, depthIn(wall, creep.ix, creep.iy));
      }
    }
  }
  return deepest;
};

/** Every 15 degrees round the yard, 720 units out. */
const DROPS: readonly (readonly [number, number])[] = Array.from({ length: 24 }, (_, step) => {
  const angle = (step / 24) * Math.PI * 2;
  return [Math.round(Math.cos(angle) * 720), Math.round(Math.sin(angle) * 720)] as const;
});

const GORGO: Champion = { t: 1, l: 6, pl: 4 };
const DRULL: Champion = { t: 2, l: 6, pl: 4 };
const KORATH: Champion = { t: 4, l: 6, pl: 3 };

/** A battle or two takes a second alone, far more beside the whole suite. */
const BATTLES_TIMEOUT_MS = 120_000;

/** The waypoint jiggle (`JIGGLE_SPREAD`, 0.4 of a cell across), and a hair. */
const JIGGLE = 2.05;

describe("creeps keep out of walls on a building route (owner, 9 Dec 2026)", () => {
  it("used to walk Gorgo deep into yardtester's walls (the bug)", () => {
    const deepest = Math.max(...DROPS.map((drop) => deepestOnRoute(GORGO, drop, false)));
    expect(deepest).toBeGreaterThan(8);
  }, BATTLES_TIMEOUT_MS);

  it.each([
    ["Gorgo", GORGO],
    ["Drull", DRULL],
    ["Korath", KORATH],
  ])("keeps %s within the waypoint jiggle of every wall's edge", (_name, champion) => {
    for (const drop of DROPS) expect(deepestOnRoute(champion, drop)).toBeLessThanOrEqual(JIGGLE);
  }, BATTLES_TIMEOUT_MS);
});

describe("a building's grid cells (owner, 9 Dec 2026)", () => {
  const wallAt = (X: number, Y: number) =>
    buildEngineYard({ buildingdata: { "1": { id: 1, t: 17, l: 1, X, Y } } });

  it("are the cells whose corner lies in its footprint, the anchor's own on the lattice", () => {
    const half = GRID_WIDTH >> 1;
    expect(footprintCellAxis(20, GRID_WIDTH)).toBe(half + 2);
    expect(footprintCellAxis(15, GRID_WIDTH)).toBe(half + 2);
    expect(footprintCellAxis(-65, GRID_WIDTH)).toBe(half - 6);
    expect(footprintCellAxis(-70, GRID_WIDTH)).toBe(half - 7);
  });

  it("leave no open corner under a wall anchored on a 5 (X 315: 315..335)", () => {
    const yard = wallAt(315, 100);
    const grid = buildPathGrid(yard);
    expect(grid.wallAt(cellOf(320, 100))).toBe(1);
    expect(grid.wallAt(cellOf(330, 110))).toBe(1);
    // Corners 310 and 340 lie outside it.
    expect(grid.wallAt(cellOf(310, 100))).toBe(-1);
    expect(grid.wallAt(cellOf(340, 100))).toBe(-1);
    // Before, it held corners 310 and 320 and left 330, 5 units inside it.
    const before = buildPathGrid(yard, { footprintCells: false });
    expect(before.wallAt(cellOf(310, 100))).toBe(1);
    expect(before.wallAt(cellOf(330, 100))).toBe(-1);
  });

  it("tell a walk through a wall from one along its edge", () => {
    const grid = buildPathGrid(wallAt(15, 0));
    expect(grid.crossesWall(10, 10, 40, 10)).toBe(true);
    expect(grid.crossesWall(10, 0, 40, 0)).toBe(false);
    expect(grid.crossesWall(10, 20, 40, 20)).toBe(false);
    expect(grid.crossesWall(10, -5, 20, 5)).toBe(true);
    expect(grid.crossesWall(10, -5, 15, 0)).toBe(false);
  });
});
