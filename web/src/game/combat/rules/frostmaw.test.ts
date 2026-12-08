import { describe, expect, it } from "vitest";

import { isTrap, isWall } from "./damagePercent.js";
import { createBattle, type BattleOptions, type BattleVisualEvent } from "./engine.js";
import {
  AURORA_BEACON_TYPE,
  FROST_SPIRE_TYPE,
  FROSTMAW_TYPES,
  HUSH_TOTEM_TYPE,
  ICE_SPIKE_TRAP,
  ICE_SPIKE_TRAP_TYPE,
  ICICLE_LANCE_TYPE,
  RIME_WALL_TYPE,
  SNOWBALL_MORTAR_TYPE,
  WARM_BONUS_PERCENT,
  frostifyLayout,
  frostmawArtTier,
  lancePierce,
  warmMultiplier,
} from "./frostmaw.js";
import { flyerMode, isTower, maxHp, towerStats, trapStats } from "./stats.js";
import { buildEngineYard, buildingClass, footprintOf } from "./yard.js";
import type { CombatBuildingDataMap } from "./types.js";

/**
 * The Frostmaw defences and the Frozen Wasteland's rules (`frostmaw.ts`,
 * owner 8 Dec 2026): each defence does its one job in a battle the server's
 * replay runs too.
 */

const yardOf = (buildings: CombatBuildingDataMap, health: Record<string, number> = {}) =>
  buildEngineYard({
    buildingdata: buildings,
    buildinghealthdata: health,
    resources: { r1: 100000, r2: 0, r3: 0, r4: 0 },
    kind: "tribe",
  });

type Battle = ReturnType<typeof createBattle>;

/** Runs `ticks` steps, gathering every visual event as it goes. */
const run = (battle: Battle, ticks: number): BattleVisualEvent[] => {
  const seen: BattleVisualEvent[] = [];
  for (let step = 0; step < ticks && !battle.over(); step += 1) {
    battle.step();
    for (const event of battle.recentEvents(battle.tick - 1)) {
      if (event.tick === battle.tick) seen.push(event);
    }
  }
  return seen;
};

const fight = (
  buildings: CombatBuildingDataMap,
  monsters: Record<string, number>,
  at: { x: number; y: number },
  options: Partial<BattleOptions> = {},
  health: Record<string, number> = {},
): Battle => {
  const battle = createBattle(yardOf(buildings, health), { seed: 11, ...options });
  battle.apply({ kind: "fling", t: 0, x: at.x, y: at.y, r: 0, monsters });
  return battle;
};

describe("the Frostmaw data", () => {
  it("names seven types, five towers, a wall and a trap", () => {
    expect(FROSTMAW_TYPES).toEqual([160, 161, 162, 163, 164, 165, 166]);
    for (const type of [160, 161, 162, 163, 164]) {
      expect(buildingClass(type)).toBe("tower");
      expect(isTower(type)).toBe(true);
      expect(footprintOf(type)).toEqual({ w: 70, h: 70 });
    }
    expect(buildingClass(RIME_WALL_TYPE)).toBe("wall");
    expect(buildingClass(ICE_SPIKE_TRAP_TYPE)).toBe("trap");
    expect(isWall(RIME_WALL_TYPE)).toBe(true);
    expect(isTrap(ICE_SPIKE_TRAP_TYPE)).toBe(true);
    expect(footprintOf(RIME_WALL_TYPE)).toEqual({ w: 20, h: 20 });
  });

  it("gives the Rime Wall the owner's 27,000 health", () => {
    expect(maxHp(RIME_WALL_TYPE, 1)).toBe(27000);
  });

  it("reads each tower's level, the top one past level 5, in any yard", () => {
    expect(towerStats(ICICLE_LANCE_TYPE, 1, "inferno")?.damage).toBe(320);
    expect(towerStats(ICICLE_LANCE_TYPE, 9)?.damage).toBe(1100);
    expect(towerStats(SNOWBALL_MORTAR_TYPE, 1, "outpost")?.splash).toBe(60);
    expect(trapStats(ICE_SPIKE_TRAP_TYPE)).toEqual(ICE_SPIKE_TRAP);
    expect(flyerMode(SNOWBALL_MORTAR_TYPE)).toBe(0);
    expect(flyerMode(ICICLE_LANCE_TYPE)).toBe(1);
  });

  it("draws levels 1-2 at tier 1, 3-4 at tier 2, 5 at tier 3", () => {
    expect([1, 2, 3, 4, 5, 6].map(frostmawArtTier)).toEqual([1, 1, 2, 2, 3, 3]);
  });

  it("makes a placeholder layout Frostmaw's, keeping everything else", () => {
    const out = frostifyLayout({
      "1": { t: 21, l: 8, X: 0, Y: 0 },
      "2": { t: 17, l: 5, X: 10, Y: 0 },
      "3": { t: 24, X: 20, Y: 0 },
      "4": { t: 14, l: 6, X: 30, Y: 0 },
      "5": { t: 20, l: 1, X: 40, Y: 0 },
    }, 3);
    expect(out["1"]).toEqual({ t: ICICLE_LANCE_TYPE, l: 4, X: 0, Y: 0 });
    expect(out["2"]).toEqual({ t: RIME_WALL_TYPE, l: 1, X: 10, Y: 0 });
    expect(out["3"]).toEqual({ t: ICE_SPIKE_TRAP_TYPE, l: 1, X: 20, Y: 0 });
    expect(out["4"]).toEqual({ t: 14, l: 6, X: 30, Y: 0 });
    // Lifted to the ring's least level.
    expect(out["5"]).toEqual({ t: SNOWBALL_MORTAR_TYPE, l: 3, X: 40, Y: 0 });
  });

  it("warms only fire, the Inferno and Korath", () => {
    expect(warmMultiplier("IC1")).toBe(1 + WARM_BONUS_PERCENT / 100);
    expect(warmMultiplier("G4")).toBe(1 + WARM_BONUS_PERCENT / 100);
    expect(warmMultiplier("C14")).toBe(1 + WARM_BONUS_PERCENT / 100);
    expect(warmMultiplier("C1")).toBe(1);
  });
});

describe("the Frost Spire", () => {
  it("slows monsters in reach and then freezes them solid", () => {
    const battle = fight(
      {
        "1": { id: 1, t: FROST_SPIRE_TYPE, l: 1, X: 0, Y: 0 },
        "2": { id: 2, t: 1, l: 1, X: 120, Y: 120 },
      },
      { C1: 6 },
      { x: 140, y: 140 },
    );
    let chilled = false;
    let iced = false;
    let freezes = 0;
    for (let step = 0; step < 80 * 12 && !battle.over(); step += 1) {
      for (const event of run(battle, 1)) if (event.kind === "frostPulse" && event.what === "freeze") freezes += 1;
      for (const creep of battle.creeps()) {
        if (creep.chilled) chilled = true;
        if (creep.iced) iced = true;
      }
    }
    expect(chilled).toBe(true);
    expect(freezes).toBeGreaterThan(0);
    expect(iced).toBe(true);
  });
});

describe("the Aurora Beacon", () => {
  const layout = (beacon: boolean): CombatBuildingDataMap => ({
    "1": { id: 1, t: beacon ? AURORA_BEACON_TYPE : 28, l: 5, X: 0, Y: 0 },
    "2": { id: 2, t: 1, l: 5, X: 80, Y: 80 },
  });

  it("heals what this fight took off a building near it", () => {
    const healed = fight(layout(true), { C1: 4 }, { x: 160, y: 160 });
    const plain = fight(layout(false), { C1: 4 }, { x: 160, y: 160 });
    const events = run(healed, 80 * 20);
    run(plain, 80 * 20);
    expect(events.some((event) => event.kind === "frostPulse" && event.what === "heal")).toBe(true);
    const harvester = (battle: Battle) => battle.state().health["2"] ?? maxHp(1, 5);
    expect(harvester(healed)).toBeGreaterThan(harvester(plain));
  });

  it("never heals the damage an earlier attack left", () => {
    const battle = fight(layout(true), {}, { x: 900, y: 900 }, {}, { "2": 100 });
    run(battle, 80 * 10);
    expect(battle.state().health["2"]).toBe(100);
  });
});

describe("the Icicle Lance", () => {
  it("goes through several monsters in a line, no more than its pierce", () => {
    const battle = fight(
      {
        "1": { id: 1, t: ICICLE_LANCE_TYPE, l: 1, X: 0, Y: 0 },
        "2": { id: 2, t: 1, l: 1, X: 200, Y: 200 },
      },
      { C1: 10 },
      { x: 220, y: 220 },
    );
    let best = 0;
    let icicles = 0;
    for (let step = 0; step < 80 * 8 && !battle.over(); step += 1) {
      const events = run(battle, 1);
      const shots = events.filter((event) => event.kind === "shot" && event.icicle);
      icicles += shots.length;
      if (shots.length > 0) {
        best = Math.max(best, events.filter((event) => event.kind === "hurt").length);
      }
    }
    expect(icicles).toBeGreaterThan(0);
    expect(best).toBeGreaterThan(1);
    expect(best).toBeLessThanOrEqual(lancePierce(1));
  });
});

describe("the Snowball Mortar", () => {
  it("lobs a snowball whose splash slows", () => {
    const battle = fight(
      {
        "1": { id: 1, t: SNOWBALL_MORTAR_TYPE, l: 1, X: 0, Y: 0 },
        "2": { id: 2, t: 1, l: 1, X: 150, Y: 150 },
      },
      { C1: 6 },
      { x: 170, y: 170 },
    );
    let chilled = false;
    let hurt = false;
    for (let step = 0; step < 80 * 10 && !battle.over(); step += 1) {
      if (run(battle, 1).some((event) => event.kind === "hurt")) hurt = true;
      if (battle.creeps().some((creep) => creep.chilled)) chilled = true;
    }
    expect(hurt).toBe(true);
    expect(chilled).toBe(true);
  });
});

describe("the Hush Totem", () => {
  const zafreetiFight = (hush: boolean) =>
    fight(
      {
        "1": { id: 1, t: 20, l: 6, X: 0, Y: 0 },
        "2": { id: 2, t: hush ? HUSH_TOTEM_TYPE : 28, l: 5, X: 90, Y: 90 },
        "3": { id: 3, t: 1, l: 1, X: 120, Y: 120 },
      },
      { C1: 4, C15: 2 },
      { x: 150, y: 150 },
    );

  it("stops a Zafreeti's heal near it", () => {
    const hushed = run(zafreetiFight(true), 80 * 20);
    const plain = run(zafreetiFight(false), 80 * 20);
    const heals = (events: BattleVisualEvent[]) =>
      events.filter((event) => event.kind === "hit" && event.amount < 0).length;
    expect(heals(plain)).toBeGreaterThan(0);
    expect(heals(hushed)).toBe(0);
    expect(hushed.some((event) => event.kind === "hushed")).toBe(true);
  });
});

describe("the Rime Wall", () => {
  it("refreezes once it has rested since its last hit", () => {
    const battle = fight(
      {
        "1": { id: 1, t: RIME_WALL_TYPE, l: 1, X: 0, Y: 0 },
        "2": { id: 2, t: 1, l: 1, X: 400, Y: 400 },
      },
      {},
      { x: 900, y: 900 },
      {},
      { "1": 20000 },
    );
    run(battle, 80 * 10);
    // 135 a second from the first second, never hit: 20,000 + 10 x 135.
    expect(battle.state().health["1"]).toBe(20000 + 10 * 135);
  });
});

describe("the Ice Spike Trap", () => {
  it("bursts under monsters and is spent", () => {
    const battle = fight(
      {
        "1": { id: 1, t: ICE_SPIKE_TRAP_TYPE, l: 1, X: 100, Y: 100 },
        "2": { id: 2, t: 1, l: 1, X: 160, Y: 160 },
      },
      { C1: 3 },
      { x: 60, y: 60 },
    );
    run(battle, 80 * 15);
    const state = battle.state();
    expect(state.firedTraps).toEqual([1]);
    expect(state.traps[0]?.damageDealt).toBeGreaterThan(0);
  });
});

describe("the warm bonus", () => {
  it("makes an Inferno monster hit harder in a Frostmaw yard only", () => {
    const dealt = (frostmaw: boolean) => {
      const battle = fight(
        { "1": { id: 1, t: 1, l: 10, X: 0, Y: 0 } },
        { IC2: 1 },
        { x: 80, y: 80 },
        { frostmaw },
      );
      run(battle, 80 * 6);
      return maxHp(1, 10) - (battle.state().health["1"] ?? maxHp(1, 10));
    };
    const warm = dealt(true);
    const plain = dealt(false);
    expect(plain).toBeGreaterThan(0);
    expect(warm / plain).toBeCloseTo(1 + WARM_BONUS_PERCENT / 100, 1);
  });
});

describe("the Ice Throne's Krampus", () => {
  it("defends from the Town Hall in a Frostmaw yard with no cage", () => {
    const throne = (frostmaw: boolean) => {
      const battle = fight(
        {
          "1": { id: 1, t: 14, l: 6, X: 0, Y: 0 },
          "2": { id: 2, t: 1, l: 1, X: 200, Y: 200 },
        },
        { C1: 6 },
        { x: 180, y: 180 },
        { frostmaw, defenderChampions: [{ t: 6, l: 6, hp: 170500, pl: 3 }] },
      );
      run(battle, 80 * 10);
      return battle.state().defenderChampions[0]?.damageDealt ?? 0;
    };
    expect(throne(true)).toBeGreaterThan(0);
    expect(throne(false)).toBe(0);
  });
});
