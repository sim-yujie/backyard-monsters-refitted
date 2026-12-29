import { describe, expect, test } from "bun:test";

import { PIT_FLOORS_OPEN } from "../../config/PitConfig.js";
import { footprintOf } from "../../game-data/buildingFootprints.js";
import { gauntletYards } from "../../game-data/tribes/inferno/gauntlet/index.js";
import { closeWallGaps } from "./wallGaps.js";

/**
 * Moloch's Pit floors (Gauntlet yards from 401), made by the yard maker
 * (`scripts/pit/maker`, owner 29 Dec 2026). All its rules, and the battles that
 * keep the floors in order, are tested there.
 */

type Building = { X: number; Y: number; t: number; l?: number };

const buildingsOf = (n: number): Building[] =>
  Object.values((gauntletYards[n]!.yard as { buildingdata: Record<string, Building> }).buildingdata);

describe("the pit's floors", () => {
  const floors = Object.keys(gauntletYards).map(Number);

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

  test("every open floor has its yard", () => {
    for (let n = 1; n <= PIT_FLOORS_OPEN; n++) expect(floors).toContain(n);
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
