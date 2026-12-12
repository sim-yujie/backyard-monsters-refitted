import { describe, expect, it } from "vitest";

import { createBattle, type BattleOptions } from "./engine.js";
import {
  MAX_RUNE_LEVEL,
  runeAuraRadius,
  runedDamage,
  runeHealthPercent,
  runeLevelOf,
  runeSlowPercent,
} from "./stats.js";
import { buildEngineYard, type EngineYard } from "./yard.js";
import type { CombatBuildingDataMap, CombatTargetKind } from "./types.js";

/**
 * Brimstone runes (beta 12, owner 5 Dec 2026: "health-heavy like Fortify,
 * small slow"): on an Inferno yard `fort` is the rune, which divides every
 * blow by its extra health and slows attackers in its aura; anywhere else
 * `fort` is Fortify, exactly as before.
 */

const yardOf = (buildings: CombatBuildingDataMap, kind: CombatTargetKind = "inferno"): EngineYard =>
  buildEngineYard({
    buildingdata: buildings,
    buildinghealthdata: {},
    resources: { r1: 100000, r2: 0, r3: 0, r4: 0 },
    kind,
  });

/** A Resource Pod at the origin with rune `fort`, and nothing else. */
const pod = (fort = 0): CombatBuildingDataMap => ({
  "1": { id: 1, t: 6, l: 10, X: 0, Y: 0, ...(fort > 0 ? { fort } : {}) },
});

type Battle = ReturnType<typeof createBattle>;

const flingAt = (yard: EngineYard, x: number, y: number, monsters: Record<string, number>,
  extra: Partial<BattleOptions> = {}): Battle => {
  const battle = createBattle(yard, { seed: 3, ...extra });
  battle.apply({ kind: "fling", t: 0, x, y, r: 0, monsters });
  return battle;
};

/** The first blow the building takes: its health lost on the first tick it drops. */
const firstBlow = (fort: number): number => {
  const yard = yardOf(pod(fort));
  const battle = flingAt(yard, 300, 300, { IC1: 1 });
  const building = yard.buildings[0]!;
  const full = building.hp;
  for (let step = 0; step < 4000 && !battle.over(); step += 1) {
    battle.step();
    if (building.hp < full) return full - building.hp;
  }
  throw new Error("the building was never hit");
};

/** Where a Pod's aura is measured from: the middle of its 80 x 80 footprint. */
const POD_MIDDLE = 40;

/**
 * How far one walking attacker moves in one tick, `ticksIn` ticks after the
 * fling, while it is still walking.
 */
const stepLength = (yard: EngineYard, monsterId: string, x: number, y: number, ticksIn: number): number => {
  const battle = flingAt(yard, x, y, { [monsterId]: 1 });
  for (let step = 0; step < ticksIn; step += 1) battle.step();
  const before = battle.creeps().find((creep) => !creep.friendly)!;
  expect(before.state).toBe("walking");
  battle.step();
  const after = battle.creeps().find((creep) => creep.id === before.id)!;
  return Math.hypot(after.ix - before.ix, after.iy - before.iy);
};

/** The first tick an unslowed attacker is `within` units of the Pod's middle. */
const ticksToReach = (monsterId: string, x: number, y: number, within: number): number => {
  const battle = flingAt(yardOf(pod(0)), x, y, { [monsterId]: 1 });
  for (let step = 1; step < 4000; step += 1) {
    battle.step();
    const creep = battle.creeps().find((one) => !one.friendly)!;
    if (Math.hypot(creep.ix - POD_MIDDLE, creep.iy - POD_MIDDLE) <= within) return step;
  }
  throw new Error("it never got there");
};

describe("the rune ladder", () => {
  it("gives +25/50/75/100% health and a 4/6/8/10% slow over 80-110 units", () => {
    expect([0, 1, 2, 3, 4].map(runeHealthPercent)).toEqual([0, 25, 50, 75, 100]);
    expect([0, 1, 2, 3, 4].map(runeSlowPercent)).toEqual([0, 4, 6, 8, 10]);
    expect([0, 1, 2, 3, 4].map(runeAuraRadius)).toEqual([0, 80, 90, 100, 110]);
    expect(MAX_RUNE_LEVEL).toBe(4);
  });

  it("clamps anything out of range", () => {
    expect(runeLevelOf(9)).toBe(4);
    expect(runeLevelOf(-2)).toBe(0);
    expect(runeLevelOf(Number.NaN)).toBe(0);
    expect(runeLevelOf(2.7)).toBe(2);
  });

  it("divides a blow by the extra health", () => {
    expect(runedDamage(300, 0)).toBe(300);
    expect(runedDamage(300, 1)).toBe(240);
    expect(runedDamage(300, 2)).toBe(200);
    expect(runedDamage(300, 4)).toBe(150);
  });
});

describe("reading `fort`", () => {
  it("is the rune on an Inferno yard, never Fortify", () => {
    const building = yardOf(pod(3)).buildings[0]!;
    expect(building.rune).toBe(3);
    expect(building.fortification).toBe(0);
  });

  it("is Fortify anywhere else, with no rune", () => {
    const tower: CombatBuildingDataMap = { "1": { id: 1, t: 20, l: 1, X: 0, Y: 0, fort: 2 } };
    for (const kind of ["main", "outpost", "wild", "tribe"] as const) {
      const building = yardOf(tower, kind).buildings[0]!;
      expect(building.fortification).toBe(2);
      expect(building.rune).toBe(0);
    }
  });
});

describe("rune health", () => {
  it("takes every blow divided by 1 + its extra health", () => {
    const plain = firstBlow(0);
    expect(plain).toBeGreaterThan(0);
    // Health stays whole (patch 8.7), so a blow can round up by under one.
    expect(Math.abs(firstBlow(1) - plain / 1.25)).toBeLessThan(1);
    expect(Math.abs(firstBlow(2) - plain / 1.5)).toBeLessThan(1);
    expect(Math.abs(firstBlow(4) - plain / 2)).toBeLessThan(1);
  });
});

describe("the slowing aura", () => {
  // A Pod at the origin; the attacker lands 200 units out on both axes and
  // walks in. Rune 4 reaches 110 units from the Pod's middle, rune 1 80.
  const FROM = 200;
  const walker = ticksToReach("IC1", FROM, FROM, 100);
  const flyer = ticksToReach("IC5", FROM, FROM, 100);

  it("slows an attacker on foot inside it by the rune's share", () => {
    const plain = stepLength(yardOf(pod(0)), "IC1", FROM, FROM, walker);
    const runed = stepLength(yardOf(pod(4)), "IC1", FROM, FROM, walker);
    expect(plain).toBeGreaterThan(0);
    expect(runed / plain).toBeCloseTo(0.9, 6);
  });

  it("leaves an attacker outside its radius alone", () => {
    // At 100 units the walker is inside rune 4's 110 but outside rune 1's 80.
    const plain = stepLength(yardOf(pod(0)), "IC1", FROM, FROM, walker);
    const runed = stepLength(yardOf(pod(1)), "IC1", FROM, FROM, walker);
    expect(runed).toBeCloseTo(plain, 9);
  });

  it("slows flyers too", () => {
    const plain = stepLength(yardOf(pod(0)), "IC5", FROM, FROM, flyer);
    const runed = stepLength(yardOf(pod(4)), "IC5", FROM, FROM, flyer);
    expect(plain).toBeGreaterThan(0);
    expect(runed / plain).toBeCloseTo(0.9, 6);
  });

  it("counts only the strongest aura where several overlap", () => {
    const two: CombatBuildingDataMap = {
      ...pod(4),
      "2": { id: 2, t: 6, l: 10, X: -100, Y: -100, fort: 4 },
      "3": { id: 3, t: 6, l: 10, X: 100, Y: -100, fort: 2 },
    };
    const plain = stepLength(yardOf(pod(0)), "IC1", FROM, FROM, walker);
    const runed = stepLength(yardOf(two), "IC1", FROM, FROM, walker);
    expect(runed / plain).toBeCloseTo(0.9, 6);
  });

  it("does nothing on a main yard, where `fort` is Fortify", () => {
    const silo: CombatBuildingDataMap = { "1": { id: 1, t: 6, l: 1, X: 0, Y: 0, fort: 4 } };
    const bare: CombatBuildingDataMap = { "1": { id: 1, t: 6, l: 1, X: 0, Y: 0 } };
    const plain = stepLength(yardOf(bare, "main"), "C1", FROM, FROM, 40);
    const fortified = stepLength(yardOf(silo, "main"), "C1", FROM, FROM, 40);
    expect(fortified).toBeCloseTo(plain, 9);
  });

  it("goes when the building falls", () => {
    // A second, unruned Pod far off keeps the battle going.
    const yard = yardOf({ ...pod(4), "2": { id: 2, t: 6, l: 10, X: -300, Y: -300 } });
    yard.buildings[0]!.hp = 0;
    const plain = stepLength(yardOf({ ...pod(0), "2": { id: 2, t: 6, l: 10, X: -300, Y: -300 } }),
      "IC1", FROM, FROM, walker);
    expect(stepLength(yard, "IC1", FROM, FROM, walker)).toBeCloseTo(plain, 9);
  });
});
