import { describe, expect, it } from "vitest";

import {
  buildingReachOf,
  championLookId,
  frostAuraRadius,
  frostAuraSlow,
  frostSlowPercent,
  hasFireball,
  hasQuake,
  immuneTo,
  isKrampus,
  KRAMPUS_AURA_INTERVAL,
  KRAMPUS_ID,
  MELEE_BUILDING_REACH,
  OWNED_KRAMPUS_ID,
} from "./champions.js";
import { cagedChampions } from "./defence.js";
import { createBattle, type CreepSnapshot } from "./engine.js";
import { championByType, championIds, championStat, isWildChampion } from "./stats.js";
import { buildEngineYard } from "./yard.js";
import type { CombatBuildingDataMap, Roster } from "./types.js";

/**
 * The player's own Krampus (G7), the Frozen Wasteland's Ice Throne prize
 * (owner, 8 Dec 2026: "an OWNED Krampus L1, nerfed to champion par; the raid
 * Krampus keeps its boss numbers"): an ownable champion with his own numbers
 * who fights, chills and stomps as the raid's Krampus (G6) does.
 */

const yardOf = (buildings: CombatBuildingDataMap) =>
  buildEngineYard({
    buildingdata: buildings,
    buildinghealthdata: {},
    resources: { r1: 1_000_000, r2: 0, r3: 0, r4: 0 },
  });

type Battle = ReturnType<typeof createBattle>;

const watch = (battle: Battle, ticks: number, each: () => void = () => {}): void => {
  for (let step = 0; step < ticks && !battle.over(); step += 1) {
    battle.step();
    each();
  }
};

const fling = (battle: Battle, at: number, monsters: Roster, champion?: { t: number; l: number }) =>
  battle.apply({
    kind: "fling",
    t: battle.tick,
    x: at,
    y: at,
    r: 100,
    monsters,
    ...(champion ? { champion } : {}),
  });

const ownedOf = (battle: Battle): CreepSnapshot | undefined =>
  battle.creeps().find((creep) => creep.monsterId === OWNED_KRAMPUS_ID);

/** A Cannon Tower (2) and a bunker of Pokeys (3) by a well-stocked harvester (1). */
const frostYard = () =>
  yardOf({
    "1": { id: 1, t: 1, l: 1, X: 0, Y: 0, st: 1_000_000 },
    "2": { id: 2, t: 20, l: 1, X: 100, Y: 0 },
    "3": { id: 3, t: 22, l: 1, X: 0, Y: 120 },
  });

describe("the owned Krampus's numbers (championStats.ts G7)", () => {
  it("is champion type 7, G7, an ownable champion apart from the raid's G6", () => {
    expect(championByType(7)).toBe(OWNED_KRAMPUS_ID);
    expect(isWildChampion(OWNED_KRAMPUS_ID)).toBe(false);
    expect(championIds()).toContain(OWNED_KRAMPUS_ID);
    expect(championIds()).not.toContain(KRAMPUS_ID);
    expect([KRAMPUS_ID, OWNED_KRAMPUS_ID, "G4", undefined].map(isKrampus)).toEqual([true, true, false, false]);
    expect(championLookId(OWNED_KRAMPUS_ID)).toBe(KRAMPUS_ID);
    expect(championLookId("G1")).toBe("G1");
  });

  it("starts at the owner's level 1: 30,000 health, 1,500 damage, speed 1.3, range 35, a 15% frost aura", () => {
    const at = (key: "health" | "damage" | "speed" | "range") => championStat(OWNED_KRAMPUS_ID, key, 1);
    expect([at("health"), at("damage"), at("speed"), at("range")]).toEqual([30_000, 1_500, 1.3, 35]);
    expect(frostAuraSlow(OWNED_KRAMPUS_ID, 1)).toBe(0.15);
    expect(frostSlowPercent(OWNED_KRAMPUS_ID, 1)).toBe(15);
    expect(frostAuraRadius(OWNED_KRAMPUS_ID, 1)).toBe(200);
  });

  it("never shares the raid boss's numbers: under him at every level", () => {
    for (let level = 1; level <= 6; level += 1) {
      for (const key of ["health", "damage", "buffs"] as const) {
        const owned = championStat(OWNED_KRAMPUS_ID, key, level);
        const boss = championStat(KRAMPUS_ID, key, level);
        if (key === "buffs" && level === 1) expect(owned).toBe(boss);
        else expect(owned).toBeLessThan(boss);
      }
    }
  });

  it("has the boss's abilities by his crystals (patch 12.4), not his level: shards with 2, the stomp with 3, never stunned, melee reach", () => {
    expect([0, 1, 2].map((pl) => hasFireball(OWNED_KRAMPUS_ID, 6, pl))).toEqual([false, false, true]);
    expect([2, 3].map((pl) => hasQuake(OWNED_KRAMPUS_ID, 6, pl))).toEqual([false, true]);
    expect([4, 5].map((level) => hasQuake(OWNED_KRAMPUS_ID, level, 0))).toEqual([false, false]);
    expect(immuneTo("stun", { monsterId: OWNED_KRAMPUS_ID, champion: true, abilities: 0, power: 0 })).toBe(true);
    expect(buildingReachOf(OWNED_KRAMPUS_ID, true, 35)).toBe(MELEE_BUILDING_REACH);
  });
});

describe("the owned Krampus in a fight", () => {
  it("goes out on an ordinary fling log (wild champions off) at his own health", () => {
    const battle = createBattle(frostYard(), { seed: 3 });
    fling(battle, -60, { C1: 2 }, { t: 7, l: 1 });
    watch(battle, 5);
    const krampus = ownedOf(battle);
    expect(krampus).toBeDefined();
    expect(krampus?.maxHp).toBe(30_000);
    expect(krampus?.champion).toBe(true);
  });

  it("chills the defenders and cuts the towers' sight in his aura, never his own side", () => {
    const battle = createBattle(frostYard(), { seed: 3, bunkers: { 3: { C1: 6 } } });
    fling(battle, 40, { C2: 3 }, { t: 7, l: 1 });
    watch(battle, KRAMPUS_AURA_INTERVAL);
    expect(battle.blindedTowers()).toEqual([2]);
    let chilled = false;
    watch(battle, 300, () => {
      if (battle.creeps().some((creep) => creep.friendly && creep.chilled)) chilled = true;
      expect(battle.creeps().some((creep) => !creep.friendly && creep.chilled)).toBe(false);
    });
    expect(chilled).toBe(true);
  });

  it("hits for his own damage, less than the boss's at the same level", () => {
    /** The Town Hall's health left after the champion's first 8 seconds alone on it. */
    const left = (t: number) => {
      const battle = createBattle(yardOf({ "1": { id: 1, t: 14, l: 10, X: 0, Y: 0 } }), {
        seed: 4,
        wildChampions: true,
      });
      fling(battle, -40, {}, { t, l: 1 });
      watch(battle, 80 * 8);
      return battle.state().health["1"];
    };
    const owned = left(7);
    const boss = left(6);
    expect(owned).toBeDefined();
    expect(boss).toBeDefined();
    expect(owned!).toBeGreaterThan(boss!);
  });

  it("defends from the cage: a basic champion at home, beside Krallen, never beside another basic one", () => {
    expect(cagedChampions([{ t: 7, l: 1, hp: 30_000, status: 0 }]).map((one) => one.t)).toEqual([7]);
    expect(
      cagedChampions([
        { t: 1, l: 2, hp: 5_000, status: 0 },
        { t: 7, l: 1, hp: 30_000, status: 0 },
        { t: 5, l: 1, hp: 50_000, status: 0 },
      ]).map((one) => one.t),
    ).toEqual([1, 5]);
    // Frozen in the Chamber he does not defend.
    expect(cagedChampions([{ t: 7, l: 1, hp: 30_000, status: 1 }])).toEqual([]);

    const battle = createBattle(
      yardOf({
        "1": { id: 1, t: 14, l: 6, X: 0, Y: 0 },
        "2": { id: 2, t: 114, l: 1, X: 160, Y: 160 },
        "3": { id: 3, t: 1, l: 1, X: 200, Y: 200, st: 1_000_000 },
      }),
      { seed: 5, defenderChampions: [{ t: 7, l: 1, hp: 30_000, pl: 0, fb: 0 }] },
    );
    battle.apply({ kind: "fling", t: battle.tick, x: 180, y: 180, r: 60, monsters: { C1: 6 } });
    watch(battle, 80 * 10);
    expect(battle.state().defenderChampions[0]?.damageDealt ?? 0).toBeGreaterThan(0);
  });
});
