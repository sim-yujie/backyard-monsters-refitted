import { describe, expect, test } from "bun:test";

import { PIT_FLOORS_OPEN } from "../../config/PitConfig.js";
import { footprintOf } from "../../game-data/buildingFootprints.js";
import { gauntletYards } from "../../game-data/tribes/inferno/gauntlet/index.js";
import { closeWallGaps } from "./wallGaps.js";

/**
 * Moloch's Pit floors 1-10 (Gauntlet yards 401-410), made from real player
 * Inferno yards (`scripts/importPitFloors.ts`, owner 13 Dec 2026).
 */

type Building = { X: number; Y: number; t: number; l?: number };

const TOWERS = [21, 129, 130, 132];

const buildingsOf = (n: number): Building[] =>
  Object.values((gauntletYards[n]!.yard as { buildingdata: Record<string, Building> }).buildingdata);

const towerLevels = (n: number): number =>
  buildingsOf(n)
    .filter((b) => TOWERS.includes(b.t))
    .reduce((sum, b) => sum + (b.l ?? 1), 0);

describe("the pit's floors", () => {
  const floors = Array.from({ length: PIT_FLOORS_OPEN }, (_, i) => i + 1);

  test.each(floors)("floor %i has one Under Hall and no two buildings on the same ground", (n) => {
    const buildings = buildingsOf(n);
    expect(buildings.filter((b) => b.t === 14)).toHaveLength(1);
    const boxes = buildings.map((b) => ({ ...b, ...footprintOf(b.t, "inferno") }));
    let overlaps = 0;
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i]!;
        const b = boxes[j]!;
        if (a.X < b.X + b.w && b.X < a.X + a.w && a.Y < b.Y + b.h && b.Y < a.Y + a.h) overlaps++;
      }
    }
    expect(overlaps).toBe(0);
  });

  test("get tougher floor by floor, floor 10 the toughest", () => {
    const levels = floors.map(towerLevels);
    for (let i = 1; i < levels.length; i++) expect(levels[i]!).toBeGreaterThanOrEqual(levels[i - 1]!);
    expect(Math.max(...levels.slice(0, -1))).toBeLessThan(levels.at(-1)!);
  });

  test.each(floors)("floor %i has no wall gaps left (owner: close wall gaps)", (n) => {
    const buildings = buildingsOf(n).map((b) => [b.t, b.l ?? 1, b.X, b.Y] as const);
    expect(closeWallGaps(buildings)).toHaveLength(buildings.length);
  });

  test("closing gaps fills a hole in a wall line and a corner-only joint, and moves a trap out of the way", () => {
    const line = closeWallGaps([[17, 2, 0, 0], [17, 2, 40, 0], [24, 1, 20, 0], [17, 2, 100, 100], [17, 2, 120, 120]]);
    expect(line.filter((b) => b[0] === 17)).toHaveLength(6);
    expect(line).toContainEqual([17, 2, 20, 0]);
    const trap = line.find((b) => b[0] === 24)!;
    expect(trap.slice(2)).not.toEqual([20, 0]);
  });

  test("closing a gap takes a loose block from far off when the yard has one, so the block count stays", () => {
    const closed = closeWallGaps([[14, 3, 0, 100], [17, 2, 0, 0], [17, 2, 40, 0], [17, 2, 400, 300]]);
    expect(closed.filter((b) => b[0] === 17).map((b) => b.slice(2))).toEqual([[0, 0], [40, 0], [20, 0]]);
  });

  test("carry no player's name", () => {
    for (const n of floors) expect((gauntletYards[n]!.yard as { name?: string }).name ?? "").toBe("");
  });
});
