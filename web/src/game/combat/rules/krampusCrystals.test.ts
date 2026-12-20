import { describe, expect, it } from "vitest";

import {
  hasFireball,
  hasFrostbite,
  hasQuake,
  krampusAbilities,
  KRAMPUS_ID,
  OWNED_KRAMPUS_ID,
} from "./champions.js";
import { powerForAbilities } from "./championAbilities.js";
import { createBattle, type BattleOptions } from "./engine.js";
import { buildEngineYard } from "./yard.js";
import type { CombatBuildingDataMap, Roster } from "./types.js";

/**
 * Krampus's crystals (owner, 20 Dec 2026, patch 12.4): a player's own Krampus
 * (G7) gets Frostbite (with its tower freeze), Ice Shards and Blizzard Stomp
 * one crystal at a time, his power level holding the count; the raid's
 * Krampus (G6) keeps them by his level. `BattleOptions.krampusCrystals`
 * false is the rule before, for an attack started under older rules.
 */

const yardOf = (buildings: CombatBuildingDataMap) =>
  buildEngineYard({
    buildingdata: buildings,
    buildinghealthdata: {},
    resources: { r1: 1_000_000, r2: 0, r3: 0, r4: 0 },
  });

type Battle = ReturnType<typeof createBattle>;
type Champion = { t: number; l: number; pl?: number };

const fling = (battle: Battle, at: number, monsters: Roster, champion: Champion) =>
  battle.apply({ kind: "fling", t: battle.tick, x: at, y: at, r: 100, monsters, champion });

/** A lone well-stocked harvester: what Krampus does to it in 20 s, his blows and its whole loss. */
const onHarvester = (champion: Champion, options: Partial<BattleOptions> = {}) => {
  const lone = () => yardOf({ "1": { id: 1, t: 1, l: 10, X: 0, Y: 0, st: 1_000_000 } });
  const battle = createBattle(lone(), { seed: 3, wildChampions: true, ...options });
  fling(battle, -60, {}, champion);
  let blows = 0;
  for (let step = 0; step < 20 * 80 && !battle.over(); step += 1) {
    const before = battle.tick;
    battle.step();
    for (const event of battle.recentEvents(before)) {
      if (event.kind === "hit" && event.buildingId === 1) blows += event.amount;
    }
  }
  const full = lone().buildings.find((building) => building.id === 1)?.hp ?? 0;
  return { blows, loss: full - (battle.state().health["1"] ?? 0) };
};

/** Whether his blow on a lone level 10 Cannon Tower ever froze it, over four seeds. */
const freezesTower = (champion: Champion, options: Partial<BattleOptions> = {}): boolean => {
  for (const seed of [1, 2, 3, 4]) {
    const battle = createBattle(
      yardOf({
        "1": { id: 1, t: 1, l: 1, X: -300, Y: -300, st: 1_000_000 },
        "2": { id: 2, t: 20, l: 10, X: 0, Y: 0 },
      }),
      { seed, wildChampions: true, ...options },
    );
    fling(battle, 60, {}, champion);
    for (let step = 0; step < 30 * 80 && !battle.over(); step += 1) {
      battle.step();
      if (battle.frozenTowers().includes(2)) return true;
    }
  }
  return false;
};

/** How many times he stomps in 40 s by a Cannon Tower and a bunker of Pokeys. */
const stomps = (champion: Champion, options: Partial<BattleOptions> = {}): number => {
  const battle = createBattle(
    yardOf({
      "1": { id: 1, t: 1, l: 1, X: 0, Y: 0, st: 1_000_000 },
      "2": { id: 2, t: 20, l: 1, X: 100, Y: 0 },
      "3": { id: 3, t: 22, l: 1, X: 0, Y: 120 },
    }),
    { seed: 3, wildChampions: true, ...options },
  );
  fling(battle, -60, {}, champion);
  let quakes = 0;
  for (let step = 0; step < 40 * 80 && !battle.over(); step += 1) {
    const before = battle.tick;
    battle.step();
    for (const event of battle.recentEvents(before)) if (event.kind === "quake") quakes += 1;
  }
  return quakes;
};

/** Whether a caged level 1 Krampus left frostbite on any attacking monster (sturdy ones, who outlive a blow) in 10 s. */
const frostbitesAttackers = (pl: number, options: Partial<BattleOptions> = {}): boolean => {
  const battle = createBattle(
    yardOf({
      "1": { id: 1, t: 14, l: 6, X: 0, Y: 0 },
      "2": { id: 2, t: 114, l: 1, X: 160, Y: 160 },
      "3": { id: 3, t: 1, l: 1, X: 200, Y: 200, st: 1_000_000 },
    }),
    { seed: 5, defenderChampions: [{ t: 7, l: 1, hp: 30_000, pl, fb: 0 }], ...options },
  );
  battle.apply({ kind: "fling", t: battle.tick, x: 180, y: 180, r: 60, monsters: { C6: 6 } });
  for (let step = 0; step < 80 * 10 && !battle.over(); step += 1) {
    battle.step();
    if (battle.creeps().some((creep) => !creep.friendly && creep.frostbitten)) return true;
  }
  return false;
};

describe("Krampus's abilities by count (krampusAbilities)", () => {
  it("counts a player's own Krampus's crystals, his power level, whatever his level", () => {
    expect([0, 1, 2, 3, 4].map((pl) => krampusAbilities(OWNED_KRAMPUS_ID, 6, pl))).toEqual([0, 1, 2, 3, 3]);
    expect([1, 3, 6].map((level) => krampusAbilities(OWNED_KRAMPUS_ID, level, 0))).toEqual([0, 0, 0]);
    expect(powerForAbilities(OWNED_KRAMPUS_ID, 2)).toBe(2);
  });

  it("keeps the raid Krampus (G6) by his level, whatever his power", () => {
    expect([1, 3, 4, 5, 6].map((level) => krampusAbilities(KRAMPUS_ID, level, 0))).toEqual([1, 1, 2, 3, 3]);
    expect(krampusAbilities(KRAMPUS_ID, 1, 3)).toBe(1);
    expect(krampusAbilities("G4", 6, 3)).toBe(0);
  });

  it("gates G7's Frostbite, Ice Shards and Blizzard Stomp by count: 0 none, 1 Frostbite, 2 + Ice Shards, 3 + Blizzard Stomp", () => {
    const gates = (pl: number) => [
      hasFrostbite(OWNED_KRAMPUS_ID, 6, pl),
      hasFireball(OWNED_KRAMPUS_ID, 6, pl),
      hasQuake(OWNED_KRAMPUS_ID, 6, pl),
    ];
    expect(gates(0)).toEqual([false, false, false]);
    expect(gates(1)).toEqual([true, false, false]);
    expect(gates(2)).toEqual([true, true, false]);
    expect(gates(3)).toEqual([true, true, true]);
  });

  it("leaves G6's gates as they were: Frostbite always, shards from 4, the stomp from 5", () => {
    expect([1, 6].map((level) => hasFrostbite(KRAMPUS_ID, level, 0))).toEqual([true, true]);
    expect([3, 4].map((level) => hasFireball(KRAMPUS_ID, level, 0))).toEqual([false, true]);
    expect([4, 5].map((level) => hasQuake(KRAMPUS_ID, level, 0))).toEqual([false, true]);
  });
});

describe("a player's own Krampus in a fight, by his crystals", () => {
  it("leaves no frostbite with no crystal: a building loses only his blows", () => {
    const { blows, loss } = onHarvester({ t: 7, l: 6, pl: 0 });
    expect(blows).toBeGreaterThan(0);
    expect(loss).toBe(blows);
  });

  it("frostbites what he hits with one crystal: a building loses more than his blows", () => {
    const { blows, loss } = onHarvester({ t: 7, l: 3, pl: 1 });
    expect(blows).toBeGreaterThan(0);
    expect(loss).toBeGreaterThan(blows);
  });

  it("freezes towers only with Frostbite unlocked", () => {
    expect(freezesTower({ t: 7, l: 6, pl: 0 })).toBe(false);
    expect(freezesTower({ t: 7, l: 6, pl: 1 })).toBe(true);
  });

  it("stomps only with all three, even at level 6", () => {
    expect(stomps({ t: 7, l: 6, pl: 2 })).toBe(0);
    expect(stomps({ t: 7, l: 6, pl: 3 })).toBeGreaterThan(0);
  });

  it("defends from the cage the same way: frostbite on attackers only with a crystal", () => {
    expect(frostbitesAttackers(0)).toBe(false);
    expect(frostbitesAttackers(1)).toBe(true);
  });

  it("fights by his level under the rules before (krampusCrystals false), as an older attack was fought", () => {
    const old = { krampusCrystals: false } as const;
    const { blows, loss } = onHarvester({ t: 7, l: 1, pl: 0 }, old);
    expect(loss).toBeGreaterThan(blows);
    expect(freezesTower({ t: 7, l: 6, pl: 0 }, old)).toBe(true);
    expect(stomps({ t: 7, l: 5, pl: 0 }, old)).toBeGreaterThan(0);
    expect(stomps({ t: 7, l: 4, pl: 3 }, old)).toBe(0);
    expect(frostbitesAttackers(0, old)).toBe(true);
  });

  it("leaves the raid Krampus by his level under both rules", () => {
    for (const options of [{}, { krampusCrystals: false }]) {
      const { blows, loss } = onHarvester({ t: 6, l: 1 }, options);
      expect(loss).toBeGreaterThan(blows);
      expect(stomps({ t: 6, l: 4 }, options)).toBe(0);
      expect(stomps({ t: 6, l: 5 }, options)).toBeGreaterThan(0);
    }
  });
});
