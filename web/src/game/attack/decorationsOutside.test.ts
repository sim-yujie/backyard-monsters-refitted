import { describe, expect, it } from "vitest";
import { createBattle } from "@/game/combat/rules/engine";
import { dropObstaclesOf, overlappingBuildings } from "@/game/combat/rules/dropZone";
import { buildEngineYard } from "@/game/combat/rules/yard";
import type { CombatBuildingDataMap } from "@/game/combat/rules/types";

/**
 * Decorations may stand outside the plot again (owner, 31 Dec 2026), out to
 * x 1620, past the pathing grid's own edge at 1300. None is ever a target,
 * keeps a drop off or stops a monster. One a monster's way crosses costs it a
 * little, in as out of the plot: Flash's own price for walking over one
 * (`BDECORATION`'s `_gridCost`, 2 on the ground's 10), so it may step round it.
 */

const YARD: CombatBuildingDataMap = {
  "0": { id: 0, t: 14, l: 5, X: -65, Y: -65 },
  "1": { id: 1, t: 1, l: 5, X: 200, Y: 0, st: 1000 },
  "2": { id: 2, t: 20, l: 4, X: 120, Y: 100 },
  "3": { id: 3, t: 21, l: 4, X: -200, Y: 100 },
  ...Object.fromEntries(
    Array.from({ length: 12 }, (_, at) => [String(10 + at), { id: 10 + at, t: 17, l: 3, X: 320, Y: -120 + at * 20 }]),
  ),
};

/** Off the attack's way: at the ends of the area, over the pathing grid's edge and past it. */
const FAR: CombatBuildingDataMap = {
  "50": { id: 50, t: 28, X: 0, Y: 1000 },
  "51": { id: 51, t: 68, X: 1520, Y: 1200 },
  "52": { id: 52, t: 68, X: -1620, Y: -1300 },
  "53": { id: 53, t: 121, X: 1290, Y: -1000 },
};

/** A solid belt of the widest ones between the drop and the yard, the drop's own ground included. */
const BELT: CombatBuildingDataMap = Object.fromEntries(
  Array.from({ length: 60 }, (_, at) => {
    const id = 60 + at;
    return [String(id), { id, t: 68, X: 520 + (at % 3) * 100, Y: -1000 + Math.floor(at / 3) * 100 }];
  }),
);

const fight = (buildingdata: CombatBuildingDataMap) => {
  const yard = buildEngineYard({ buildingdata, buildinghealthdata: {}, resources: { r1: 0, r2: 0, r3: 0, r4: 0 } });
  const battle = createBattle(yard, { seed: 7 });
  battle.apply({ kind: "fling", t: 0, x: 720, y: 0, r: 100, monsters: { C1: 20, C2: 10 } } as never);
  const track: number[] = [];
  for (let step = 0; step < 4_000 && !battle.over(); step += 1) {
    battle.step();
    if (step % 20 === 0) for (const creep of battle.creeps()) track.push(creep.ix, creep.iy, creep.hp);
  }
  const left = (decoration: boolean): (readonly [number, boolean])[] =>
    yard.buildings.filter((one) => (one.kind === "decoration") === decoration).map((one) => [one.id, one.hp >= one.maxHp]);
  return { track, whole: left(false), decorations: left(true) };
};

describe("decorations outside the plot in a battle", () => {
  it("off the monsters' way change nothing: the same steps, the same end", () => {
    const without = fight(YARD);
    expect(without.track.length).toBeGreaterThan(100);
    const withThem = fight({ ...YARD, ...FAR });
    expect(withThem.track).toEqual(without.track);
    expect(withThem.whole).toEqual(without.whole);
  });

  it("right across their way stop none: the yard is still reached, and no decoration is touched", () => {
    const { whole, decorations } = fight({ ...YARD, ...BELT });
    expect(whole.some(([, untouched]) => !untouched)).toBe(true);
    expect(decorations).toHaveLength(60);
    expect(decorations.every(([, untouched]) => untouched)).toBe(true);
  });

  it("never keep a drop off the ground they stand on", () => {
    const obstacles = dropObstaclesOf({ ...YARD, ...BELT });
    expect(overlappingBuildings({ x: 700, y: 0 }, 200, obstacles)).toEqual([]);
  });
});
