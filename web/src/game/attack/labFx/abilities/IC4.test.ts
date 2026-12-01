import { describe, expect, it } from "vitest";
import { VALGOS_ID, VALGOS_WALL_RADIUS, valgosExtraWalls } from "@/game/combat/rules";
import { fakeCreep, fakeScreen } from "../burstTesting";
import type { LabFxBuilding } from "../kit";
import { VALGOS_B, crushedWalls, playValgos, yardDistanceSquared } from "./IC4";

const RANKS = [1, 2, 3] as const;
/** The battle screen's projection (`AttackBattleLayer.groundWorld`), origin 500, 300. */
const screenOf = (ix: number, iy: number) => ({ x: ix - iy + 500, y: (ix + iy) / 2 + 300 });
const wall = (id: number, ix: number, iy: number): LabFxBuilding & { standing: boolean } => ({ id, at: screenOf(ix, iy), wall: true, standing: true });

/** The engine's pick (`engine.ts` `crushWalls`), in yard units. */
const enginePick = (struck: { ix: number; iy: number }, walls: { id: number; ix: number; iy: number }[], rank: number): number[] =>
  walls
    .map((one) => ({ id: one.id, squared: Math.trunc((one.ix - struck.ix) ** 2 + (one.iy - struck.iy) ** 2) }))
    .filter((one) => one.squared < VALGOS_WALL_RADIUS * VALGOS_WALL_RADIUS)
    .sort((a, b) => a.squared - b.squared || a.id - b.id)
    .slice(0, valgosExtraWalls(rank))
    .map((one) => one.id);

describe("Valgos's crushed walls", () => {
  it("measures in yard units, not screen px", () => {
    expect(yardDistanceSquared(screenOf(0, 0), screenOf(30, 40))).toBeCloseTo(2500, 6);
    expect(yardDistanceSquared(screenOf(10, 10), screenOf(-20, 50))).toBeCloseTo(2500, 6);
  });

  it("picks the same walls the engine crushes, at every Lab level", () => {
    // A wall line, a second line across it and a few far ones; walls 10 yard units apart.
    const walls: { id: number; ix: number; iy: number }[] = [];
    let id = 1;
    for (let step = -6; step <= 6; step += 1) walls.push({ id: id++, ix: step * 10, iy: 0 });
    for (let step = -6; step <= 6; step += 1) if (step !== 0) walls.push({ id: id++, ix: 0, iy: step * 10 });
    walls.push({ id: id++, ix: 42, iy: 42 }, { id: id++, ix: -43, iy: 41 }, { id: id++, ix: 35, iy: -48 });
    const onScreen = walls.map((one) => wall(one.id, one.ix, one.iy));
    for (const struck of [walls[6]!, walls[2]!, walls[15]!, walls.at(-1)!]) {
      const others = walls.filter((one) => one.id !== struck.id);
      for (const rank of RANKS) {
        const near = onScreen.filter((one) => one.id !== struck.id);
        const picked = crushedWalls(wall(struck.id, struck.ix, struck.iy), near, rank).map((one) => one.id);
        expect(picked).toEqual(enginePick(struck, others, rank));
      }
    }
  });

  it("a wall 55 yard units off straight across the screen is crushed though 78 px away; one 62 units off is not", () => {
    const struck = wall(1, 0, 0);
    const across = wall(2, 38.9, -38.9);
    const beyond = wall(3, 0, 62);
    expect(Math.hypot(across.at.x - struck.at.x, across.at.y - struck.at.y)).toBeGreaterThan(VALGOS_WALL_RADIUS);
    expect(crushedWalls(struck, [across, beyond], 3).map((one) => one.id)).toEqual([2]);
  });
});

describe("Valgos in a fight", () => {
  const fight = (rank: number, options: { classic?: boolean; low?: boolean } = {}) => {
    const screen = fakeScreen(VALGOS_B.sheet, options);
    screen.creeps.set(1, fakeCreep(1, VALGOS_ID, rank, screenOf(-20, 5)));
    for (let step = -4; step <= 4; step += 1) screen.buildings.set(10 + step, wall(10 + step, step * 10, 0));
    screen.buildings.set(30, { id: 30, at: screenOf(0, 15), wall: false, standing: true });
    const player = playValgos(VALGOS_B, screen.context);
    player.event!({ kind: "hit", tick: 20, creepId: 1, buildingId: 10, creepTargetId: -1, ix: 0, iy: 0, targetIx: 0, targetIy: 0, ranged: false, flying: false, amount: 50 });
    return screen;
  };

  it("cracks toward each wall it crushes: 1, 2, 3 at Lab levels 1, 2, 3, never a building that is no wall", () => {
    for (const rank of RANKS) {
      const screen = fight(rank);
      expect(screen.drawn).toEqual([expect.objectContaining({ move: VALGOS_ID, rank, hits: rank })]);
      expect([...screen.flashes.buildings].sort((a, b) => a - b)).toEqual(rank === 1 ? [9] : rank === 2 ? [9, 11] : [8, 9, 11]);
      // A fissure to each crushed wall; grit on the first two (ten pieces at most).
      expect(screen.upright.filter(({ spec }) => spec.cell === "crack" && !spec.add && spec.colours === VALGOS_B.modern.core)).toHaveLength(rank);
      expect(screen.upright.filter(({ spec }) => spec.cell === "shatter")).toHaveLength(Math.min(rank, 2));
    }
  });

  it("at most ten pieces (four on low), more with each level", () => {
    for (const classic of [false, true]) {
      const counts = RANKS.map((rank) => fight(rank, { classic }).upright.length);
      expect(counts[0]).toBeLessThan(counts[1]!);
      for (const rank of RANKS) {
        expect(fight(rank, { classic }).upright.length).toBeLessThanOrEqual(10);
        expect(fight(rank, { classic, low: true }).upright.length).toBeLessThanOrEqual(4);
      }
      expect(fight(3, { classic }).upright.some(({ spec }) => classic && spec.add)).toBe(false);
    }
  });

  it("nothing for a blow on a building that is no wall, an unranked or defending Valgos", () => {
    const screen = fakeScreen(VALGOS_B.sheet);
    screen.creeps.set(1, fakeCreep(1, VALGOS_ID, 0, screenOf(0, 0)));
    screen.creeps.set(2, fakeCreep(2, VALGOS_ID, 3, screenOf(0, 0), { friendly: true }));
    screen.creeps.set(3, fakeCreep(3, VALGOS_ID, 3, screenOf(0, 0)));
    screen.buildings.set(10, wall(10, 0, 0));
    screen.buildings.set(11, wall(11, 10, 0));
    screen.buildings.set(30, { id: 30, at: screenOf(0, 15), wall: false, standing: true });
    const player = playValgos(VALGOS_B, screen.context);
    const hit = (creepId: number, buildingId: number) =>
      player.event!({ kind: "hit", tick: 20, creepId, buildingId, creepTargetId: -1, ix: 0, iy: 0, targetIx: 0, targetIy: 0, ranged: false, flying: false, amount: 50 });
    hit(1, 10);
    hit(2, 10);
    hit(3, 30);
    expect(screen.drawn).toEqual([]);
  });
});
