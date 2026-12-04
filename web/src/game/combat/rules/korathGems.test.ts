import { describe, expect, it } from "vitest";

import { createBattle, type BattleVisualEvent } from "./engine.js";
import { buildEngineYard } from "./yard.js";

/**
 * Korath's abilities unlock only with event gems in beta 10 (owner, 1 Dec
 * 2026). A gem raises his power level (`services/events/championCrystals.ts`),
 * and the fight rules give a Korath whose gems unlocked all three his Burn,
 * Breath of Fire and Fists of Doom under the default options, as every page
 * and the server fight a new attack.
 *
 * A tripwire for merging patch 9.6 back: beta 9 took his powers away in the
 * rules themselves (`BattleOptions.powerlessKorath`, on by default there). On
 * revamp that rule must hold only for an attack started on 9.6's rules; if it
 * came across as the default, this test fails.
 */

type Battle = ReturnType<typeof createBattle>;

const quakesOf = (battle: Battle, ticks: number): number => {
  let quakes = 0;
  for (let step = 0; step < ticks && !battle.over(); step += 1) {
    const before = battle.tick;
    battle.step();
    quakes += battle.recentEvents(before).filter((event: BattleVisualEvent) => event.kind === "quake").length;
  }
  return quakes;
};

describe("Korath's gem-unlocked powers fight by default (beta 10)", () => {
  it("a caged level 6 Korath with three gems quakes the ground monsters", () => {
    const yard = buildEngineYard({
      buildingdata: {
        "1": { id: 1, t: 114, l: 1, X: 0, Y: 0 },
        "2": { id: 2, t: 14, l: 10, X: 120, Y: 120 },
      },
      buildinghealthdata: {},
      resources: { r1: 1_000_000, r2: 0, r3: 0, r4: 0 },
    });
    const battle = createBattle(yard, {
      seed: 5,
      levels: { C6: 10 },
      defenderChampions: [{ t: 4, l: 6, hp: 500_000, pl: 3 }],
    });
    battle.apply({ kind: "fling", t: 0, x: 140, y: 140, r: 100, monsters: { C6: 30 } });
    expect(quakesOf(battle, 1500)).toBeGreaterThan(0);
  });

  it("an attacking level 6 Korath with three gems quakes a Town Hall", () => {
    const yard = buildEngineYard({
      buildingdata: { "1": { id: 1, t: 14, l: 10, X: 0, Y: 0 } },
      buildinghealthdata: {},
      resources: { r1: 1_000_000, r2: 0, r3: 0, r4: 0 },
    });
    const battle = createBattle(yard, { seed: 9 });
    battle.apply({ kind: "fling", t: 0, x: 160, y: 160, r: 100, monsters: {}, champion: { t: 4, l: 6, pl: 3 } });
    expect(quakesOf(battle, 1200)).toBeGreaterThan(0);
  });
});
