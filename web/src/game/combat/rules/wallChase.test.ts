import { describe, expect, it } from "vitest";

import { createBattle, type CreepSnapshot } from "./engine.js";
import { buildPathGrid } from "./grid.js";
import { buildEngineYard, type EngineBuilding, type EngineYard } from "./yard.js";
import type { CombatBuildingDataMap } from "./types.js";

/**
 * An attacker on foot never steps into a standing wall to reach a defender
 * (patch 10.2, owner, desk gorgo-wall, 6 Dec 2026, fix B;
 * `BattleOptions.wallStopsChase`). Before, an attacker that turned on a
 * defender walked straight at it through any wall: Gorgo was seen crossing a
 * wall to a bunker's D.A.V.E.s on a player's yard. Now, with a wall on the
 * line and the foe out of reach, it keeps to its building route, and it
 * still strikes a foe within its reach across the wall.
 */

type Land = { monsters: Record<string, number>; champion?: { t: number; l: number; pl?: number } };

const yardOf = (buildings: Record<string, CombatBuildingDataMap[string]>): EngineYard =>
  buildEngineYard({
    buildingdata: buildings,
    buildinghealthdata: {},
    resources: { r1: 1_000_000, r2: 1_000_000, r3: 1_000_000, r4: 1_000_000 },
  });

const walls = (yard: EngineYard): EngineBuilding[] =>
  yard.buildings.filter((building) => building.kind === "wall");

/** The standing wall whose footprint holds this yard point, if any. */
const wallUnder = (yard: EngineYard, x: number, y: number): EngineBuilding | undefined =>
  walls(yard).find(
    (wall) => wall.hp > 0 && x >= wall.x && x < wall.x + wall.w && y >= wall.y && y < wall.y + wall.h,
  );

const attackers = (creeps: readonly CreepSnapshot[]) =>
  creeps.filter((creep) => !creep.friendly && !creep.flying && creep.hp > 0);

/** Whether a standing wall stands plainly (2 units in) on the straight line between two points. */
const wallOnLine = (yard: EngineYard, fromX: number, fromY: number, toX: number, toY: number) =>
  walls(yard).some((wall) => {
    if (wall.hp <= 0) return false;
    for (let step = 0; step <= 100; step += 1) {
      const x = fromX + ((toX - fromX) * step) / 100;
      const y = fromY + ((toY - fromY) * step) / 100;
      if (x > wall.x + 2 && x < wall.x + wall.w - 2 && y > wall.y + 2 && y < wall.y + wall.h - 2) return true;
    }
    return false;
  });

/**
 * A walled pocket: a ring of walls round X/Y -100..100 holding a Town Hall and
 * a level 3 Monster Bunker of three D.A.V.E.s, level 4 with their Lab rank
 * (their reach outranges Gorgo's), as on the player's yard, and a harvester
 * outside. Each wall's grid cells are its footprint (X/Y on 20s), so "inside
 * a wall" means the same to the test and to the grid.
 */
const pocket = (): Record<string, CombatBuildingDataMap[string]> => {
  const buildings: Record<string, CombatBuildingDataMap[string]> = {
    "1": { id: 1, t: 14, l: 6, X: 20, Y: -40 },
    "2": { id: 2, t: 22, l: 3, X: -80, Y: -40 },
    "3": { id: 3, t: 1, l: 1, X: -300, Y: 40, st: 100_000 },
  };
  let id = 100;
  for (let along = -100; along < 100; along += 20) {
    for (const [x, y] of [
      [along, -100],
      [along + 20, 100],
      [-100, along + 20],
      [100, along],
    ] as const) {
      buildings[String(id)] = { id, t: 17, l: 5, X: x, Y: y };
      id += 1;
    }
  }
  return buildings;
};

const DROPS: readonly (readonly [number, number])[] = [
  [180, 0],
  [0, -180],
  [-90, -156],
  [0, 260],
  [340, 0],
  [294, -170],
];

/**
 * Plays one drop and counts the ticks a ground attacker that is on a defender
 * stands inside a standing wall's footprint.
 */
const chaseIntoWalls = (
  land: Land,
  drop: readonly [number, number],
  wallStopsChase: boolean,
  ranked = true,
) => {
  const yard = yardOf(pocket());
  const battle = createBattle(yard, {
    seed: 5,
    playerLevel: 40,
    bunkers: { 2: { C12: 3 } },
    ...(ranked ? { defenderLevels: { C12: 4 }, defenderRanks: { C12: 1 } } : {}),
    wallStopsChase,
  });
  battle.apply({ kind: "fling", t: 0, x: drop[0], y: drop[1], r: 0, ...land });
  let inside = 0;
  let chased = 0;
  let across = 0;
  const health = new Map<number, number>();
  for (let tick = 0; tick < 6000 && !battle.over(); tick += 1) {
    battle.step();
    const creeps = battle.creeps();
    for (const creep of attackers(creeps)) {
      if (creep.targetCreep < 0) continue;
      chased += 1;
      if (wallUnder(yard, creep.ix, creep.iy)) inside += 1;
    }
    // A defender that lost health to the attacker on it, past a wall.
    for (const creep of creeps) {
      if (!creep.friendly) continue;
      const before = health.get(creep.id);
      health.set(creep.id, creep.hp);
      if (before === undefined || creep.hp >= before) continue;
      const striker = attackers(creeps).find((other) => other.targetCreep === creep.id);
      if (striker && wallOnLine(yard, striker.ix, striker.iy, creep.ix, creep.iy)) across += 1;
    }
  }
  return { inside, chased, across };
};

describe("an attacker on foot keeps out of walls on a chase (patch 10.2, fix B)", () => {
  const GORGO: Land = { monsters: {}, champion: { t: 1, l: 6, pl: 4 } };

  it("used to walk Gorgo into the pocket's walls after the D.A.V.E.s (the bug)", () => {
    const into = DROPS.map((drop) => chaseIntoWalls(GORGO, drop, false).inside);
    expect(into.some((ticks) => ticks > 0)).toBe(true);
  });

  it("never has Gorgo inside a standing wall while on a defender", () => {
    let chased = 0;
    for (const drop of DROPS) {
      const play = chaseIntoWalls(GORGO, drop, true);
      expect(play.inside).toBe(0);
      chased += play.chased;
    }
    // He still turns on the defenders he can reach.
    expect(chased).toBeGreaterThan(0);
  });

  it("keeps Pokeys and Banditos out of the walls on a chase too", () => {
    for (const drop of DROPS) {
      expect(chaseIntoWalls({ monsters: { C1: 10 } }, drop, true).inside).toBe(0);
      expect(chaseIntoWalls({ monsters: { C7: 6 } }, drop, true).inside).toBe(0);
    }
  });

  it("still strikes a defender across the wall when it is within his reach", () => {
    // Unranked D.A.V.E.s come up to the wall Gorgo is breaking and he hits
    // them over it, as before.
    let across = 0;
    for (const drop of DROPS) {
      const play = chaseIntoWalls(GORGO, drop, true, false);
      expect(play.inside).toBe(0);
      across += play.across;
    }
    expect(across).toBeGreaterThan(0);
  });
});

describe("PathGrid.walkClear", () => {
  // One wall at X/Y 0..20 (four grid cells) and a Stone Block-free yard.
  const yard = () => yardOf({ "1": { id: 1, t: 17, l: 1, X: 0, Y: 0 } });

  it("is blocked by a wall on the line and clear beside it", () => {
    const grid = buildPathGrid(yard());
    expect(grid.walkClear(-50, 10, 50, 10)).toBe(false);
    expect(grid.walkClear(10, -50, 10, 50)).toBe(false);
    expect(grid.walkClear(-50, 25, 50, 25)).toBe(true);
    expect(grid.walkClear(-50, -5, 50, -5)).toBe(true);
  });

  it("counts a line that only clips the wall's corner", () => {
    const grid = buildPathGrid(yard());
    // x + y = 36 runs through the cell at X/Y 10..20 only by its far corner.
    expect(grid.walkClear(-10, 46, 46, -10)).toBe(false);
    expect(grid.walkClear(-10, 52, 52, -10)).toBe(true);
  });

  it("lets a creep standing in a wall's cell walk out, and ends at the target's cell", () => {
    const grid = buildPathGrid(yard());
    expect(grid.walkClear(5, 5, 5, -50)).toBe(true);
    expect(grid.walkClear(5, -50, 5, 5)).toBe(false);
  });

  it("is clear once the wall has fallen", () => {
    const built = yard();
    const grid = buildPathGrid(built);
    const wall = built.buildings.find((building) => building.id === 1)!;
    wall.hp = 0;
    grid.removeBuilding(wall);
    expect(grid.walkClear(-50, 10, 50, 10)).toBe(true);
  });
});
