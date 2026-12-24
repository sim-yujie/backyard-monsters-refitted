import { describe, expect, it } from "vitest";

import { digestOf } from "./digest.js";
import { createBattle } from "./engine.js";
import { TICKS_PER_SECOND, monsterStat } from "./stats.js";
import { buildEngineYard } from "./yard.js";
import type { CombatBuildingDataMap, RaidEvent, RaidGiant } from "./types.js";

/**
 * A raid's giant (`RaidEvent.giant`, Beta 13's Christmas present): one huge
 * monster with its own health and damage that bursts into ordinary ones where
 * it falls. A wave without one must fight exactly as it always did.
 */

const TOWERS: CombatBuildingDataMap = {
  "1": { id: 1, t: 14, l: 5, X: 0, Y: 0 },
  "2": { id: 2, t: 20, l: 5, X: 150, Y: 0 },
  "3": { id: 3, t: 21, l: 5, X: 150, Y: 100 },
  "4": { id: 4, t: 170, X: 700, Y: -70 },
};
const NO_RESOURCES = { r1: 0, r2: 0, r3: 0, r4: 0 };
const yard = (buildingdata: CombatBuildingDataMap = TOWERS) =>
  buildEngineYard({ buildingdata, buildinghealthdata: {}, resources: NO_RESOURCES });

const GIANT: RaidGiant = { size: 8, health: 20, damage: 3, burst: 12 };
const wave = (extra: Partial<RaidEvent> = {}): RaidEvent => ({
  kind: "raid",
  t: 0,
  x: 400,
  y: 0,
  r: 0,
  monsters: { C1: 1 },
  level: 6,
  ...extra,
});

/** Steps until `done`, at most `seconds`; the ticks it took. */
const stepUntil = (battle: ReturnType<typeof createBattle>, done: () => boolean, seconds: number): number => {
  for (let step = 0; step < seconds * TICKS_PER_SECOND; step += 1) {
    if (done()) return step;
    battle.step();
  }
  throw new Error("never happened");
};

describe("a raid's giant", () => {
  it("lands with its own health and says how big it is drawn", () => {
    const battle = createBattle(yard(), { seed: 1, raid: true });
    battle.apply(wave({ giant: GIANT }));
    const [giant, ...rest] = battle.creeps();
    expect(rest).toEqual([]);
    expect(giant).toMatchObject({
      monsterId: "C1",
      level: 6,
      giantSize: 8,
      maxHp: monsterStat("C1", "health", 6) * 20,
    });
    expect(giant!.hp).toBe(giant!.maxHp);
  });

  it("bursts into ordinary monsters of its kind and level that attack, near where it fell, and they into nothing", () => {
    const battle = createBattle(yard(), { seed: 1, raid: true });
    battle.apply(wave({ giant: GIANT }));
    let last = battle.creeps()[0]!;
    stepUntil(
      battle,
      () => {
        const giant = battle.creeps().find((creep) => creep.giantSize !== undefined);
        if (giant && giant.hp > 0) last = giant;
        return battle.creeps().some((creep) => creep.giantSize === undefined);
      },
      300,
    );
    const small = battle.creeps().filter((creep) => creep.giantSize === undefined);
    expect(small).toHaveLength(12);
    for (const one of small) {
      expect(one).toMatchObject({ monsterId: "C1", level: 6, friendly: false, maxHp: monsterStat("C1", "health", 6) });
      expect(Math.hypot(one.ix - last.ix, one.iy - last.iy)).toBeLessThan(8 * 14 * 1.6);
    }
    // The fight is not over while they live, and ends when they are gone.
    expect(battle.over()).toBe(false);
    stepUntil(battle, () => battle.over(), 300);
    expect(battle.creeps().filter((creep) => creep.hp > 0)).toEqual([]);
  });

  it("gives the crowd its own strength", () => {
    const battle = createBattle(yard(), { seed: 1, raid: true });
    battle.apply(wave({ giant: { ...GIANT, burst: 3, burstStrength: 0.5 } }));
    stepUntil(battle, () => battle.creeps().some((creep) => creep.giantSize === undefined), 300);
    for (const one of battle.creeps().filter((creep) => creep.giantSize === undefined)) {
      expect(one.maxHp).toBe(monsterStat("C1", "health", 6) / 2);
    }
  });

  it("bursts by itself where it stands once its fuse runs out, for a yard that cannot reach it", () => {
    const battle = createBattle(yard({ "1": { id: 1, t: 14, l: 5, X: 0, Y: 0 } }), { seed: 1, raid: true });
    battle.apply(wave({ giant: { ...GIANT, damage: 0, fuse: 30 } }));
    battle.runTo(29 * TICKS_PER_SECOND);
    expect(battle.creeps().map((creep) => creep.giantSize)).toEqual([8]);
    battle.runTo(31 * TICKS_PER_SECOND);
    expect(battle.creeps().map((creep) => creep.giantSize)).toEqual(Array.from({ length: 12 }, () => undefined));
    expect(battle.state().creepsKilled).toBe(1);
  });

  it("never touches the present it came out of, whose type is no target", () => {
    const only = createBattle(yard({ "4": { id: 4, t: 170, X: 380, Y: -70 } }), { seed: 1, raid: true });
    only.apply(wave({ giant: GIANT }));
    for (let step = 0; step < 20 * TICKS_PER_SECOND && !only.over(); step += 1) only.step();
    expect(only.creeps().every((creep) => creep.targetBuilding === -1)).toBe(true);
  });

  it("leaves a wave without one as it was, draw for draw", () => {
    const play = (event: RaidEvent) => {
      const battle = createBattle(yard(), { seed: 7, raid: true });
      battle.apply(event);
      for (let step = 0; step < 40 * TICKS_PER_SECOND && !battle.over(); step += 1) battle.step();
      return digestOf(battle.checkpoint());
    };
    // A giant of plain size, health and damage that leaves nothing is an ordinary monster.
    expect(play(wave({ r: 60, monsters: { C1: 9 }, giant: { size: 1, health: 1, damage: 1, burst: 0 } }))).toBe(
      play(wave({ r: 60, monsters: { C1: 9 } })),
    );
  });
});
