import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import {
  ENRAGE_INTERVAL,
  FLAME_INTERVAL,
  KORATH_BREATH_HIT_TICKS,
  QUAKE_STRIKE_FRAME,
  korathBreathDamage,
  fomorBuff,
  hasLootAura,
  krallenAuraRadius,
  linearAreaDamage,
  lootAuraBonus,
} from "./champions.js";
import {
  KRALLEN_AGGRO_RADIUS,
  bunkerGarrisons,
  createBattle,
  dropRadius,
  type BattleVisualEvent,
  type CreepSnapshot,
} from "./engine.js";
import { championStat, championStatWithFood } from "./stats.js";
import { findChampionTarget } from "./targeting.js";
import { buildEngineYard } from "./yard.js";
import type { CombatBuildingDataMap, Roster } from "./types.js";

/**
 * Issue #222: the Flash champions' own behaviour, one ability at a time, on
 * both sides of the fight where Flash gives it both.
 */

const yardOf = (buildings: CombatBuildingDataMap) =>
  buildEngineYard({
    buildingdata: buildings,
    buildinghealthdata: {},
    resources: { r1: 1_000_000, r2: 0, r3: 0, r4: 0 },
  });

type Battle = ReturnType<typeof createBattle>;

/** Steps `ticks` times, handing every new visual event to `seen`. */
const watch = (
  battle: Battle,
  ticks: number,
  seen: (event: BattleVisualEvent, battle: Battle) => void = () => {},
): void => {
  for (let step = 0; step < ticks && !battle.over(); step += 1) {
    const before = battle.tick;
    battle.step();
    for (const event of battle.recentEvents(before)) seen(event, battle);
  }
};

const run = (battle: Battle, ticks: number): void => watch(battle, ticks);

const fling = (
  battle: Battle,
  at: number,
  monsters: Roster,
  champion?: { t: number; l: number; pl?: number; aura?: boolean },
  t = 0,
) =>
  battle.apply({
    kind: "fling",
    t,
    x: at,
    y: at,
    r: 100,
    monsters,
    ...(champion ? { champion } : {}),
  });

const championOf = (battle: Battle, friendly: boolean): CreepSnapshot | undefined =>
  battle.creeps().find((creep) => creep.champion && creep.friendly === friendly);

describe("a champion's building (`ChampionBase.findTarget`)", () => {
  const context = { bunkerInUse: () => false };
  // A Hatchery (13) right by the champion, a Cannon Tower a little further,
  // a harvester further still.
  const yard = () =>
    yardOf({
      "1": { id: 1, t: 13, l: 1, X: 20, Y: 20 },
      "2": { id: 2, t: 20, l: 1, X: 300, Y: 300 },
      "3": { id: 3, t: 1, l: 1, X: 600, Y: 600, st: 5000 },
    });

  it("takes the closest harvester, store, Town Hall, outpost, tower or bunker in use", () => {
    // The Hatchery is a `special` none of the three lists holds.
    expect(findChampionTarget(yard(), 0, 0, context, false)?.id).toBe(2);
  });

  it("takes any main building only when those lists are empty", () => {
    const hatcheryOnly = yardOf({ "1": { id: 1, t: 13, l: 1, X: 20, Y: 20 } });
    expect(findChampionTarget(hatcheryOnly, 0, 0, context, false)?.id).toBe(1);
  });

  it("sends Krallen to loot first, past a closer tower (`Krallen.as:88-103`)", () => {
    expect(findChampionTarget(yard(), 0, 0, context, true)?.id).toBe(3);
  });

  it("counts storage as never drained, and a drained harvester only after towers", () => {
    const drained = yardOf({
      "2": { id: 2, t: 20, l: 1, X: 300, Y: 300 },
      "3": { id: 3, t: 1, l: 1, X: 50, Y: 50 },
      "4": { id: 4, t: 6, l: 1, X: 900, Y: 900 },
    });
    // The harvester holds nothing, so it is drained; the silo never is.
    expect(findChampionTarget(drained, 0, 0, context, true)?.id).toBe(4);
    const noStore = yardOf({
      "2": { id: 2, t: 20, l: 1, X: 300, Y: 300 },
      "3": { id: 3, t: 1, l: 1, X: 50, Y: 50 },
    });
    expect(findChampionTarget(noStore, 0, 0, context, true)?.id).toBe(2);
    const noTower = yardOf({ "3": { id: 3, t: 1, l: 1, X: 50, Y: 50 } });
    expect(findChampionTarget(noTower, 0, 0, context, true)?.id).toBe(3);
  });
});

describe("Korath (issue #222)", () => {
  /** A Champion Cage with a Town Hall beside it for the attackers to go for. */
  const cageYard = () =>
    yardOf({
      "1": { id: 1, t: 114, l: 1, X: 0, Y: 0 },
      "2": { id: 2, t: 14, l: 10, X: 120, Y: 120 },
    });

  const korathHits = (battle: Battle, ticks: number) => {
    const hits: Array<{ tick: number; amount: number; target: number }> = [];
    const hurts: Array<{ tick: number; amount: number; creep: number }> = [];
    const quakes: Array<{ tick: number; radius: number }> = [];
    watch(battle, ticks, (event, current) => {
      const korath = championOf(current, true) ?? championOf(current, false);
      if (event.kind === "hit" && event.creepId === korath?.id) {
        hits.push({ tick: event.tick, amount: event.amount, target: event.creepTargetId });
      }
      if (event.kind === "hurt") {
        hurts.push({ tick: event.tick, amount: event.amount, creep: event.creepId });
      }
      if (event.kind === "quake") quakes.push({ tick: event.tick, radius: event.radius });
    });
    return { hits, hurts, quakes };
  };

  it("breathes at a flyer from power level 2 at level 4, his quarter-damage fireballs' worth landing 22 ticks later, and it burns", () => {
    const battle = createBattle(cageYard(), {
      seed: 5,
      defenderChampions: [{ t: 4, l: 4, hp: 200_000, pl: 2, fb: 2 }],
    });
    // An attacking Fomor, a flyer that outlives his breaths and burns.
    fling(battle, 140, {}, { t: 3, l: 6, pl: 0 });
    const watched = korathHits(battle, 1200);
    const hurts = watched.hurts;
    // Korath's breaths (before he is out, the watch follows Fomor's blows at the yard).
    const hits = watched.hits.filter((hit) => hit.target >= 0);
    const damage = championStatWithFood("G4", "damage", 4, 2);
    // A breath every 130 ticks deals what a fireball every 81 did over that time (owner, 5 Dec 2026).
    const breath = korathBreathDamage(damage, 130, 81);
    expect(breath).toBe(Math.trunc((Math.trunc(damage / 4) * 130) / 81));
    expect(hits.length).toBeGreaterThan(0);
    // The breath deals nothing on its own tick; the hit lands with the flame.
    for (const hit of hits) expect(hit.amount).toBe(0);
    const first = hits[0]!;
    const lands = first.tick + KORATH_BREATH_HIT_TICKS;
    expect(hurts.filter((hurt) => hurt.creep === first.target && hurt.tick === first.tick)).toEqual([]);
    expect(hurts.filter((hurt) => hurt.creep === first.target && hurt.tick === lands).map((hurt) => hurt.amount)).toContain(breath);
    // The flame: a tenth of his damage every 40 ticks, from the first breath's landing on.
    const flame = hurts.filter(
      (hurt) => hurt.creep === first.target && hurt.amount === damage * 0.1,
    );
    expect(flame.length).toBeGreaterThan(0);
    expect(flame[0]!.tick - lands).toBe(FLAME_INTERVAL);
  });

  /** Whether any foe of Korath's caught his flame within `ticks`, and every hurt's amount. */
  const flamesOf = (battle: Battle, ticks: number, korathFriendly: boolean) => {
    let burning = false;
    const hurts: number[] = [];
    watch(battle, ticks, (event, current) => {
      if (current.creeps().some((creep) => creep.friendly !== korathFriendly && creep.burning)) burning = true;
      if (event.kind === "hurt") hurts.push(event.amount);
    });
    return { burning, hurts };
  };

  for (const [pl, burns] of [
    [0, false],
    [1, true],
    [2, true],
    [3, true],
  ] as const) {
    it(`${burns ? "leaves" : "leaves no"} flame on what he hits defending at power level ${pl} (Burn, owner 11 Nov 2026)`, () => {
      // An attacking Gorgo, tough enough to outlive his blows and burn.
      const battle = createBattle(cageYard(), {
        seed: 5,
        defenderChampions: [{ t: 4, l: 3, hp: 500_000, pl }],
      });
      fling(battle, 140, {}, { t: 1, l: 6, pl: 0 });
      const { burning, hurts } = flamesOf(battle, 1500, true);
      const flame = championStatWithFood("G4", "damage", 3, 0) * 0.1;
      expect(burning).toBe(burns);
      expect(hurts.includes(flame)).toBe(burns);
    });
  }

  for (const [pl, burns] of [
    [0, false],
    [1, true],
  ] as const) {
    it(`${burns ? "burns" : "does not burn"} a defending champion when he attacks at power level ${pl}`, () => {
      // Korath flung at a yard whose cage holds a Gorgo, who comes out to fight him.
      const battle = createBattle(cageYard(), {
        seed: 5,
        defenderChampions: [{ t: 1, l: 6, hp: 500_000, pl: 0 }],
      });
      fling(battle, 140, {}, { t: 4, l: 3, pl });
      expect(flamesOf(battle, 1500, false).burning).toBe(burns);
    });
  }

  it("cannot touch a flyer without the fireball", () => {
    const battle = createBattle(cageYard(), {
      seed: 5,
      defenderChampions: [{ t: 4, l: 4, hp: 200_000, pl: 1 }],
    });
    fling(battle, 140, { C14: 3 });
    expect(korathHits(battle, 1200).hits).toEqual([]);
  });

  it("quakes after three blows, 48 frames after he stops, from power level 3 at level 5", () => {
    const battle = createBattle(cageYard(), {
      seed: 5,
      levels: { C6: 10 },
      defenderChampions: [{ t: 4, l: 5, hp: 500_000, pl: 3 }],
    });
    fling(battle, 140, { C6: 30 });
    const { hits, quakes } = korathHits(battle, 1500);
    const range = championStatWithFood("G4", "range", 5, 3);
    expect(quakes.length).toBeGreaterThan(0);
    expect(quakes[0]!.radius).toBe(range * 2.5);
    // Three blows, then the stand: nothing lands until the quake, 48 frames in.
    const before = hits.filter((hit) => hit.tick < quakes[0]!.tick);
    expect(before.length).toBe(3);
    expect(quakes[0]!.tick - before[2]!.tick).toBeGreaterThanOrEqual(QUAKE_STRIKE_FRAME);
  });

  it("never quakes a power level short", () => {
    const battle = createBattle(cageYard(), {
      seed: 5,
      levels: { C6: 10 },
      defenderChampions: [{ t: 4, l: 5, hp: 500_000, pl: 2 }],
    });
    fling(battle, 140, { C6: 30 });
    expect(korathHits(battle, 1500).quakes).toEqual([]);
  });

  it("quakes buildings too when he attacks, walls included, looting at 1", () => {
    // A Town Hall ringed by walls; Korath swings at the hall and then stomps.
    const buildings: Record<string, CombatBuildingDataMap[string]> = {
      "1": { id: 1, t: 14, l: 10, X: 0, Y: 0 },
    };
    for (let index = 0; index < 6; index += 1) {
      const id = 10 + index;
      buildings[String(id)] = { id, t: 17, l: 1, X: -40 + index * 20, Y: 140 };
    }
    const yard = yardOf(buildings);
    const battle = createBattle(yard, { seed: 9 });
    fling(battle, 160, {}, { t: 4, l: 6, pl: 3 });
    const { quakes } = korathHits(battle, 1200);
    expect(quakes.length).toBeGreaterThan(0);
    const walls = yard.buildings.filter((building) => building.type === 17);
    expect(walls.some((wall) => wall.hp < wall.maxHp)).toBe(true);
  });

  describe("powerless only for a 9.6 replay (main's 9.6 merged back, 2 Dec 2026)", () => {
    // Beta 9 took Korath's powers away (patch 9.6); beta 10 gives them back
    // with event gems, so only `powerlessKorath: true` (the server's replay of
    // an attack started on 9.6's rules) fights him without them.
    const POWERLESS = { powerlessKorath: true } as const;

    it("a caged Korath at power level 3 quakes, burns and fireballs by default; a 9.6 replay does none", () => {
      const quakesOf = (options: { powerlessKorath?: boolean }) => {
        const battle = createBattle(cageYard(), {
          seed: 5,
          levels: { C6: 10 },
          defenderChampions: [{ t: 4, l: 6, hp: 500_000, pl: 3 }],
          ...options,
        });
        fling(battle, 140, { C6: 30 });
        return korathHits(battle, 1500).quakes;
      };
      expect(quakesOf({}).length).toBeGreaterThan(0);
      expect(quakesOf({ powerlessKorath: false }).length).toBeGreaterThan(0);
      expect(quakesOf(POWERLESS)).toEqual([]);

      const flyerHits = (options: { powerlessKorath?: boolean }) => {
        const battle = createBattle(cageYard(), {
          seed: 5,
          defenderChampions: [{ t: 4, l: 6, hp: 200_000, pl: 3, fb: 2 }],
          ...options,
        });
        fling(battle, 140, { C14: 3 });
        return korathHits(battle, 1200).hits;
      };
      expect(flyerHits({}).length).toBeGreaterThan(0);
      expect(flyerHits(POWERLESS)).toEqual([]);

      const burns = (options: { powerlessKorath?: boolean }) => {
        const battle = createBattle(cageYard(), {
          seed: 5,
          defenderChampions: [{ t: 4, l: 3, hp: 500_000, pl: 3 }],
          ...options,
        });
        fling(battle, 140, {}, { t: 1, l: 6, pl: 0 });
        return flamesOf(battle, 1500, true).burning;
      };
      expect(burns({})).toBe(true);
      expect(burns(POWERLESS)).toBe(false);
    });

    it("an attacking Korath at power level 3 quakes and burns by default; a 9.6 replay does neither", () => {
      const quakesOf = (options: { powerlessKorath?: boolean }) => {
        const buildings: Record<string, CombatBuildingDataMap[string]> = {
          "1": { id: 1, t: 14, l: 10, X: 0, Y: 0 },
        };
        const battle = createBattle(yardOf(buildings), { seed: 9, ...options });
        fling(battle, 160, {}, { t: 4, l: 6, pl: 3 });
        return korathHits(battle, 1200).quakes;
      };
      expect(quakesOf({}).length).toBeGreaterThan(0);
      expect(quakesOf(POWERLESS)).toEqual([]);

      const burns = (options: { powerlessKorath?: boolean }) => {
        const battle = createBattle(cageYard(), {
          seed: 5,
          defenderChampions: [{ t: 1, l: 6, hp: 500_000, pl: 0 }],
          ...options,
        });
        fling(battle, 140, {}, { t: 4, l: 3, pl: 3 });
        return flamesOf(battle, 1500, false).burning;
      };
      expect(burns({})).toBe(true);
      expect(burns(POWERLESS)).toBe(false);
    });
  });

  it("deals the linear blast of `DealLinearAEDamage`", () => {
    // Radius 162.5, full inside 97.5, a fifth at least.
    expect(linearAreaDamage(6000, 162.5, 97.5, 50)).toBe(6000);
    expect(linearAreaDamage(6000, 162.5, 97.5, 120.9)).toBe(Math.trunc((6000 / 162.5) * 42.5));
    expect(linearAreaDamage(6000, 162.5, 97.5, 160)).toBe(1200);
    expect(linearAreaDamage(6000, 162.5, 97.5, 163)).toBeUndefined();
  });
});

describe("Fomor (issue #222)", () => {
  it("enrages its own side within 250: faster, and a hit costs them 37% at buff 0.63", () => {
    // A Cannon Tower (20 a shot, 30 splash) beside a harvester.
    const yard = yardOf({
      "1": { id: 1, t: 1, l: 1, X: 0, Y: 0, st: 100_000 },
      "2": { id: 2, t: 20, l: 1, X: 100, Y: 0 },
    });
    const battle = createBattle(yard, { seed: 4 });
    // Power level 1, every live Fomor's: buff 0.6 + 0.03. The power levels
    // above it are his Monster Madness abilities now, not a bigger rage.
    fling(battle, -60, { C1: 6 }, { t: 3, l: 6, pl: 1 });
    expect(fomorBuff(6, 1)).toBeCloseTo(0.63, 12);
    expect(fomorBuff(6, 3)).toBeCloseTo(0.63, 12);
    const fomorId = championOf(battle, false)!.id;
    const shotsOnEnraged: number[] = [];
    watch(battle, 600, (event, current) => {
      if (event.kind !== "hurt" || event.creepId === fomorId) return;
      const creep = current.creeps().find((one) => one.id === event.creepId);
      if (creep?.enraged) shotsOnEnraged.push(event.amount);
    });
    expect(shotsOnEnraged.length).toBeGreaterThan(0);
    // 20 a shot, 6 of splash at least, each cut to 37%.
    for (const amount of shotsOnEnraged) expect(amount).toBeLessThanOrEqual(7.4);
  });

  it("enrages nothing before its aura first looks, 30 ticks in", () => {
    const yard = yardOf({ "1": { id: 1, t: 14, l: 10, X: 0, Y: 0 } });
    const battle = createBattle(yard, { seed: 4 });
    fling(battle, -60, { C1: 6 }, { t: 3, l: 6, pl: 3 });
    run(battle, ENRAGE_INTERVAL - 1);
    expect(battle.creeps().some((creep) => creep.enraged)).toBe(false);
    run(battle, 1);
    expect(battle.creeps().filter((creep) => creep.enraged).length).toBeGreaterThan(0);
    expect(championOf(battle, false)?.enraged).toBe(false);
  });

  it("enrages a bunker's defenders when it defends from the cage", () => {
    const yard = yardOf({
      "1": { id: 1, t: 114, l: 1, X: 0, Y: 0 },
      "2": { id: 2, t: 22, l: 1, X: 120, Y: 0 },
      "3": { id: 3, t: 1, l: 1, X: 120, Y: 120, st: 100_000 },
    });
    const battle = createBattle(yard, {
      seed: 4,
      bunkers: { 2: { C1: 8 } },
      defenderChampions: [{ t: 3, l: 6, hp: 40_000, pl: 3 }],
    });
    fling(battle, 140, { C1: 10 });
    let enragedDefender = false;
    watch(battle, 400, (_event, current) => {
      if (
        current.creeps().some((creep) => creep.friendly && !creep.champion && creep.enraged)
      ) {
        enragedDefender = true;
      }
    });
    expect(enragedDefender).toBe(true);
  });

  it("follows a wounded ally and takes on the building it is on", () => {
    // Fomor lands by harvester A; a Pokey pack lands by harvester B, under a tower.
    const yard = yardOf({
      "1": { id: 1, t: 1, l: 1, X: 0, Y: 0, st: 100_000 },
      "2": { id: 2, t: 1, l: 1, X: 700, Y: 700, st: 100_000 },
      "3": { id: 3, t: 20, l: 1, X: 800, Y: 700 },
    });
    const battle = createBattle(yard, { seed: 8, levels: { C6: 10 } });
    fling(battle, -40, {}, { t: 3, l: 3 });
    fling(battle, 660, { C6: 3 });
    run(battle, 20);
    expect(championOf(battle, false)?.targetBuilding).toBe(1);
    let followed = false;
    watch(battle, 600, (_event, current) => {
      if (championOf(current, false)?.targetBuilding === 2) followed = true;
    });
    expect(followed).toBe(true);
  });

  /**
   * A line of walls from -200 to 200 across Y 0..20, Fomor's harvester on the
   * near side and a Pokey pack under a Cannon Tower on the far side. Flash
   * routes a walking Fomor to its ally (`WaypointTo`, `Fomor.as:79`) and flies
   * it straight from its level 3 (`:74-76`; `CHAMPIONCAGE.as:160`).
   */
  const acrossTheWall = (fomorLevel: number) => {
    const buildings: Record<string, CombatBuildingDataMap[string]> = {
      "1": { id: 1, t: 1, l: 1, X: 0, Y: -400, st: 100_000 },
      "2": { id: 2, t: 1, l: 1, X: 0, Y: 300, st: 100_000 },
      "3": { id: 3, t: 20, l: 1, X: 100, Y: 300 },
    };
    for (let index = 0; index <= 20; index += 1) {
      const id = 10 + index;
      buildings[String(id)] = { id, t: 17, l: 1, X: -200 + index * 20, Y: 0 };
    }
    const yard = yardOf(buildings);
    const battle = createBattle(yard, { seed: 8, levels: { C6: 10 } });
    battle.apply({
      kind: "fling",
      t: 0,
      x: 0,
      y: -320,
      r: 20,
      monsters: {},
      champion: { t: 3, l: fomorLevel },
    });
    battle.apply({ kind: "fling", t: 0, x: 0, y: 360, r: 40, monsters: { C6: 3 } });
    const walls = yard.buildings.filter((building) => building.type === 17);
    let crossedIntact = false;
    let wentRound = false;
    let flying = false;
    watch(battle, 1500, (_event, current) => {
      const fomor = championOf(current, false);
      if (!fomor) return;
      flying = fomor.flying;
      if (fomor.iy >= 0 && (fomor.ix >= 220 || fomor.ix < -200)) wentRound = true;
      const inWall = walls.some(
        (wall) =>
          fomor.ix >= wall.cx &&
          fomor.ix < wall.cx + wall.w &&
          fomor.iy >= wall.cy &&
          fomor.iy < wall.cy + wall.h,
      );
      if (inWall && walls.every((wall) => wall.hp > 0)) crossedIntact = true;
    });
    return { crossedIntact, wentRound, flying };
  };

  it("walks round a wall to a wounded ally at level 1, never through it", () => {
    const { crossedIntact, wentRound, flying } = acrossTheWall(1);
    expect(flying).toBe(false);
    expect(wentRound).toBe(true);
    expect(crossedIntact).toBe(false);
  });

  it("flies straight over the wall to a wounded ally from level 3", () => {
    const { crossedIntact, flying } = acrossTheWall(3);
    expect(flying).toBe(true);
    expect(crossedIntact).toBe(true);
  });

  /**
   * A camp walled in all round: a square of walls 600 across with a harvester
   * and a Cannon Tower in the middle, some 300 from the walls. A walking
   * Fomor lands outside the north wall, a Pokey pack inside under the tower,
   * which wounds them, so they are the allies Fomor follows and the camp's
   * buildings theirs. There is no way in but through a wall. Fomor lands 180
   * out from the north wall, past its 140 reach (patch 7.9 measures that in
   * yard units from the nearest tile), so no wall falls before it follows.
   */
  const walledCamp = (seed: number) => {
    const buildings: Record<string, CombatBuildingDataMap[string]> = {
      "1": { id: 1, t: 1, l: 1, X: -30, Y: -30, st: 100_000 },
      "2": { id: 2, t: 20, l: 1, X: 60, Y: -30 },
    };
    const placed = new Set<string>();
    let id = 100;
    for (let along = -300; along <= 300; along += 20) {
      for (const [x, y] of [
        [along, -300],
        [along, 300],
        [-300, along],
        [300, along],
      ] as const) {
        if (placed.has(`${x},${y}`)) continue;
        placed.add(`${x},${y}`);
        buildings[String(id)] = { id, t: 17, l: 1, X: x, Y: y };
        id += 1;
      }
    }
    const yard = yardOf(buildings);
    const battle = createBattle(yard, { seed, levels: { C6: 10 } });
    battle.apply({
      kind: "fling",
      t: 0,
      x: 0,
      y: -480,
      r: 5,
      monsters: {},
      champion: { t: 3, l: 1 },
    });
    battle.apply({ kind: "fling", t: 0, x: 0, y: 80, r: 20, monsters: { C6: 3 } });
    return { yard, battle };
  };

  it("shoots the wall in its way when its ally's building is behind it, on foot", () => {
    // The player's report (2 Nov 2026): a level 1 Fomor beside a Kozu camp's
    // walled Town Hall the whole attack, never firing. Following its ally, it
    // was routed to the wall in its way but aimed only at the ally's building,
    // out of its 140 from there, so it planned its way again and shot neither.
    for (const seed of [3, 5, 9]) {
      const { yard, battle } = walledCamp(seed);
      const walls = new Set(
        yard.buildings.filter((building) => building.type === 17).map((one) => one.id),
      );
      let followedAt = -1;
      let shotsWhileFollowing = 0;
      let walking = false;
      let cameIn = false;
      watch(battle, 1500, (event, current) => {
        const fomor = championOf(current, false);
        if (!fomor) return;
        walking = !fomor.flying;
        if (Math.abs(fomor.ix) < 280 && Math.abs(fomor.iy) < 280) cameIn = true;
        // Following, it takes on its ally's building, inside the walls.
        if (followedAt < 0 && (fomor.targetBuilding === 1 || fomor.targetBuilding === 2)) {
          followedAt = current.tick;
        }
        if (
          followedAt >= 0 &&
          event.kind === "hit" &&
          event.creepId === fomor.id &&
          event.tick > followedAt
        ) {
          shotsWhileFollowing += 1;
        }
      });
      expect(walking).toBe(true);
      expect(followedAt).toBeGreaterThan(0);
      expect(shotsWhileFollowing).toBeGreaterThan(0);
      // It broke a wall and walked in.
      expect(
        yard.buildings.some((building) => walls.has(building.id) && building.hp <= 0),
      ).toBe(true);
      expect(cameIn).toBe(true);
    }
  });
});

describe("Krallen (issue #222)", () => {
  const lootWith = (l: number, pl = 0, aura = true) => {
    const yard = yardOf({ "1": { id: 1, t: 14, l: 10, X: 0, Y: 0 } });
    const battle = createBattle(yard, { seed: 6 });
    fling(battle, -60, { C1: 6 }, { t: 5, l, pl, aura });
    let boosted = false;
    watch(battle, 600, (_event, current) => {
      if (current.creeps().some((creep) => creep.lootBoosted)) boosted = true;
    });
    return { loot: battle.state().loot.r1, boosted };
  };

  it("adds 0.2, 0.35, 0.5, 0.9 and 1.3 to a looting property at her levels 1 to 5 (owner, 15 Nov 2026)", () => {
    expect([0, 1, 2, 3, 4, 5, 6].map(lootAuraBonus)).toEqual([0, 0.2, 0.35, 0.5, 0.9, 1.3, 1.3]);
    // Level 5 is Flash's own `1 + _buff` at her top `buffs` rung.
    expect(lootAuraBonus(5)).toBeCloseTo(1 + championStat("G5", "buffs", 5), 12);
    expect([1, 2, 3, 4, 5].map(krallenAuraRadius)).toEqual([250, 275, 300, 325, 350]);
  });

  it("raises the looting of the creeps around her at every level with the 3x earned, more at each level", () => {
    const looted = [1, 2, 3, 4, 5].map((level) => lootWith(level));
    for (const one of looted) expect(one.boosted).toBe(true);
    for (let level = 1; level < looted.length; level += 1) {
      expect(looted[level]!.loot).toBeGreaterThanOrEqual(looted[level - 1]!.loot);
    }
    expect(looted[4]!.loot).toBeGreaterThan(looted[0]!.loot);
  });

  it("carries it at her levels 1 and 2 too, powered up or not (levels 1-2 added 15 Nov 2026)", () => {
    expect(lootWith(1).boosted).toBe(true);
    expect(lootWith(1, 2).boosted).toBe(true);
    expect(lootWith(2, 2).boosted).toBe(true);
    expect(hasLootAura("G5", 1, false, true)).toBe(true);
    expect(lootWith(1).loot).toBeGreaterThan(lootWith(1, 0, false).loot);
  });

  it("has no aura at any level without the Krallen Hunt's 3x (owner, 13 Nov 2026)", () => {
    for (const level of [1, 2, 3, 4, 5]) {
      expect(lootWith(level, 0, false).boosted).toBe(false);
      expect(lootWith(level, 2, false).boosted).toBe(false);
      expect(lootWith(level, 0, true).loot).toBeGreaterThan(lootWith(level, 0, false).loot);
    }
    expect(hasLootAura("G5", 5, false, false)).toBe(false);
  });

  it("finishes a harvester she has drained before she picks another (`ChampionBase.as:704-716`, owner 24 Nov 2026)", () => {
    // Two Twig Snappers holding little loot: her first hit drains either. In
    // Flash the look a drained harvester sets off comes to nothing while she
    // still holds it (`setWaypoints`), so she hits it until it falls.
    const yard = yardOf({
      "1": { id: 1, t: 1, l: 6, X: 100, Y: 100, st: 500 },
      "2": { id: 2, t: 1, l: 6, X: 260, Y: 100, st: 500 },
    });
    const battle = createBattle(yard, { seed: 4 });
    fling(battle, -60, {}, { t: 5, l: 5 });
    const hpOf = (id: number) => yard.buildings.find((building) => building.id === id)!.hp;
    // The health each building had when she turned away from it.
    const left: Array<{ id: number; hp: number }> = [];
    let on = -1;
    for (let step = 0; step < 6000 && !battle.over(); step += 1) {
      battle.step();
      const krallen = battle.creeps().find((creep) => creep.monsterId === "G5");
      if (!krallen || krallen.targetBuilding === on) continue;
      if (on >= 0) left.push({ id: on, hp: hpOf(on) });
      on = krallen.targetBuilding;
    }
    expect(left.length).toBeGreaterThan(0);
    expect(yard.buildings.find((building) => building.id === left[0]!.id)!.looted).toBe(true);
    // She left each harvester only once it had fallen, and felled both.
    expect(left.every((one) => one.hp === 0)).toBe(true);
    expect(yard.buildings.every((building) => building.hp === 0)).toBe(true);
  });

  it("gives the monsters attacking her yard nothing while she defends it", () => {
    expect(hasLootAura("G5", 5, true, true)).toBe(false);
    expect(hasLootAura("G5", 5, false, true)).toBe(true);
    expect(hasLootAura("G1", 5, false, true)).toBe(false);
  });

  it("keeps her aura on until she has walked off, not the moment she is called back", () => {
    const yard = yardOf({ "1": { id: 1, t: 14, l: 10, X: 0, Y: 0 } });
    const battle = createBattle(yard, { seed: 6 });
    // Flung far from the harvester, so her walk back is a long one.
    battle.apply({
      kind: "fling",
      t: 0,
      x: -400,
      y: -400,
      r: 100,
      monsters: { C1: 6 },
      champion: { t: 5, l: 5, pl: 2, aura: true },
    });
    run(battle, 500);
    expect(battle.creeps().some((creep) => creep.lootBoosted)).toBe(true);
    const hp = championOf(battle, false)!.hp;
    battle.apply({ kind: "championRetreat", t: battle.tick, c: 5 });
    run(battle, 1);
    expect(championOf(battle, false)).toBeUndefined();
    expect(battle.state().championsHp["G5"]).toBe(hp);
    expect(battle.creeps().some((creep) => creep.lootBoosted)).toBe(true);
    run(battle, 1500);
    expect(battle.creeps().some((creep) => creep.lootBoosted)).toBe(false);
  });
});

describe("Krallen by Flash's rules (patch 8.6, owner 25 Nov 2026)", () => {
  /**
   * A real walled main yard (the krallen-flash diagnosis, drop 300,500): her
   * nearest unlooted harvester is Putty#118, then on her walking look Putty#61
   * by a shorter route, and under the old rule Twig#59 a moment later, which
   * she hit with both Putty Squishers standing.
   */
  const walled = JSON.parse(
    readFileSync(
      fileURLToPath(new URL("../../../../test/fixtures/krallen-walled-yard.json", import.meta.url)),
      "utf8",
    ),
  ) as { buildingdata: CombatBuildingDataMap; resources: { r1: number; r2: number; r3: number; r4: number } };

  const walledRun = (flashKrallen?: boolean) => {
    const yard = buildEngineYard({
      buildingdata: walled.buildingdata,
      buildinghealthdata: null,
      resources: walled.resources,
      kind: "main",
      height: null,
    });
    const battle = createBattle(yard, {
      seed: 12345,
      bunkers: bunkerGarrisons(walled.buildingdata),
      ...(flashKrallen === undefined ? {} : { flashKrallen }),
      // Rules before 8.6 lay the grid out as before the owner's 9 Dec 2026
      // footprint-cells fix too.
      ...(flashKrallen === false ? { footprintCells: false } : {}),
    });
    battle.apply({
      kind: "fling",
      t: 0,
      x: 300,
      y: 500,
      r: dropRadius(0),
      monsters: {},
      champion: { t: 5, l: 5, pl: 1, hp: 62000 },
    });
    const order: number[] = [];
    // The building she first swung at, and whether the one before it still stood.
    let firstHit = -1;
    for (let step = 0; step < 4000 && !battle.over(); step += 1) {
      battle.step();
      const krallen = battle.creeps().find((creep) => creep.monsterId === "G5" && !creep.friendly);
      if (!krallen) break;
      if (krallen.targetBuilding >= 0 && order[order.length - 1] !== krallen.targetBuilding) {
        order.push(krallen.targetBuilding);
      }
      if (firstHit < 0 && krallen.state === "attacking" && krallen.targetBuilding >= 0) {
        firstHit = krallen.targetBuilding;
      }
    }
    return { order, firstHit };
  };

  it("keeps her route on her walking look unless the new one is shorter (`ChampionBase.as:704-716`)", () => {
    // Putty#61 is reached by a shorter route than what she has left to #118,
    // so she takes it, as Flash would; Twig#59 is not, so she keeps #61.
    const now = walledRun();
    expect(now.order.slice(0, 2)).toEqual([118, 61]);
    expect(now.firstHit).toBe(61);
    // Under the rule before (an attack started under older rules), she turned
    // again to Twig#59 and hit it with Putty#61 standing.
    const before = walledRun(false);
    expect(before.order.slice(0, 3)).toEqual([118, 61, 59]);
    expect(before.firstHit).toBe(59);
  });

  /**
   * A bunker holding one Pokey, six Pokeys flung to its west, which its Pokey
   * comes out for, and an attacking champion flung where it walks past that
   * fight within its reach. `aimed` is every defender that had it as its foe.
   */
  const pastAFight = (champion: number, flashKrallen?: boolean) => {
    const yard = yardOf({
      "1": { id: 1, t: 22, l: 1, X: 0, Y: 0 },
      "2": { id: 2, t: 1, l: 6, X: 300, Y: -100, st: 100000 },
      "3": { id: 3, t: 1, l: 1, X: -200, Y: 150 },
    });
    const battle = createBattle(yard, {
      seed: 3,
      bunkers: { 1: { C1: 1 } },
      ...(flashKrallen === undefined ? {} : { flashKrallen }),
    });
    battle.apply({ kind: "fling", t: 0, x: -150, y: 140, r: 0, monsters: { C1: 6 } });
    battle.apply({ kind: "fling", t: 0, x: -100, y: 100, r: 0, monsters: {}, champion: { t: champion, l: 5 } });
    const aimed = new Set<number>();
    let fought = 0;
    let foughtIdle = 0;
    for (let step = 0; step < 1500 && !battle.over(); step += 1) {
      battle.step();
      const mine = battle.creeps().find((creep) => creep.champion && !creep.friendly);
      if (!mine) break;
      for (const other of battle.creeps()) if (other.friendly && other.targetCreep === mine.id) aimed.add(other.id);
      if (mine.targetCreep < 0) continue;
      fought += 1;
      if (!aimed.has(mine.targetCreep)) foughtIdle += 1;
    }
    return { aimed: aimed.size, fought, foughtIdle };
  };

  it("walks past a defender in her reach that never goes for her", () => {
    expect(pastAFight(5)).toEqual({ aimed: 0, fought: 0, foughtIdle: 0 });
    // Under the rule before, any defender in her reach turned her (#195).
    expect(pastAFight(5, false).foughtIdle).toBeGreaterThan(0);
  });

  it("leaves every other champion on the owner's rule: Gorgo still turns on one in his reach (#195)", () => {
    const gorgo = pastAFight(1);
    expect(gorgo.aimed).toBe(0);
    expect(gorgo.foughtIdle).toBeGreaterThan(0);
    expect(pastAFight(1, false)).toEqual(gorgo);
  });

  it("turns on a defender that goes for her (`CreepBase.as:1106-1110`, `:1176-1182`)", () => {
    const yard = yardOf({
      "1": { id: 1, t: 22, l: 1, X: 0, Y: 0 },
      "2": { id: 2, t: 1, l: 1, X: 150, Y: 150 },
    });
    const battle = createBattle(yard, { seed: 5, bunkers: { 1: { C1: 1 } } });
    fling(battle, 140, {}, { t: 5, l: 5 });
    let aimedFirst = false;
    let turned = false;
    for (let step = 0; step < 900 && !battle.over() && !turned; step += 1) {
      battle.step();
      const krallen = championOf(battle, false);
      const defender = battle.creeps().find((creep) => creep.friendly);
      if (!krallen || !defender) continue;
      if (defender.targetCreep === krallen.id) aimedFirst = true;
      if (krallen.targetCreep === defender.id) turned = true;
    }
    expect(aimedFirst).toBe(true);
    expect(turned).toBe(true);
  });

  it("turns on a defender that strikes beside her, within 50 (`CreepBase.as:1196-1203`)", () => {
    // Three Octo-oozes walk with her to a harvester by the bunker; its Pokey
    // goes for them, never her, and its blows land beside her.
    const run = (flashKrallen?: boolean) => {
      const yard = yardOf({
        "1": { id: 1, t: 22, l: 1, X: 0, Y: 0 },
        "2": { id: 2, t: 1, l: 6, X: 120, Y: 120, st: 100000 },
      });
      const battle = createBattle(yard, {
        seed: 3,
        bunkers: { 1: { C1: 1 } },
        ...(flashKrallen === undefined ? {} : { flashKrallen }),
      });
      battle.apply({ kind: "fling", t: 0, x: 140, y: 140, r: 0, monsters: { C3: 3 }, champion: { t: 5, l: 5 } });
      const aimed = new Set<number>();
      for (let step = 0; step < 1500 && !battle.over(); step += 1) {
        battle.step();
        const krallen = championOf(battle, false);
        if (!krallen) break;
        for (const other of battle.creeps()) if (other.friendly && other.targetCreep === krallen.id) aimed.add(other.id);
        if (krallen.targetCreep < 0) continue;
        const defender = battle.creeps().find((creep) => creep.id === krallen.targetCreep)!;
        return {
          aimed: aimed.has(defender.id),
          away: Math.hypot(krallen.ix - defender.ix, krallen.iy - defender.iy),
          hurt: krallen.hp < krallen.maxHp,
        };
      }
      return null;
    };
    const now = run();
    expect(now).not.toBeNull();
    expect(now!.aimed).toBe(false);
    expect(now!.hurt).toBe(false);
    expect(now!.away).toBeLessThan(KRALLEN_AGGRO_RADIUS);
    // Under the rule before she turned on it from farther, in her reach.
    expect(run(false)!.away).toBeGreaterThan(now!.away);
  });

  it("goes for a harvester that was empty when the yard loaded until a hit finds it empty (`BFOUNDATION.as:198`)", () => {
    // An empty Twig Snapper near her drop, a Storage Silo farther off. Flash's
    // `_looted` is false at load, so she goes for the harvester, finds it
    // empty, and wrecks it before she picks again; the rule before skipped it.
    const play = (flashKrallen?: boolean) => {
      const yard = yardOf({
        "1": { id: 1, t: 1, l: 6, X: 100, Y: 100, st: 0 },
        "2": { id: 2, t: 6, l: 1, X: 400, Y: 100 },
      });
      const battle = createBattle(yard, {
        seed: 4,
        ...(flashKrallen === undefined ? {} : { flashKrallen }),
      });
      fling(battle, -60, {}, { t: 5, l: 5 });
      const order: number[] = [];
      for (let step = 0; step < 3000 && !battle.over(); step += 1) {
        battle.step();
        const krallen = championOf(battle, false);
        if (krallen && krallen.targetBuilding >= 0 && order[order.length - 1] !== krallen.targetBuilding) {
          order.push(krallen.targetBuilding);
        }
      }
      return { order, twig: yard.buildings.find((building) => building.id === 1)! };
    };
    const now = play();
    expect(now.order[0]).toBe(1);
    expect(now.twig.hp).toBe(0);
    expect(now.twig.emptyUnhit).toBe(false);
    expect(play(false).order[0]).toBe(2);
  });

  it("leaves a harvester empty at load looted to every other creep", () => {
    const yard = yardOf({
      "1": { id: 1, t: 1, l: 6, X: 100, Y: 100, st: 0 },
      "2": { id: 2, t: 6, l: 1, X: 400, Y: 100 },
    });
    const twig = yard.buildings.find((building) => building.id === 1)!;
    expect(twig.looted).toBe(true);
    expect(twig.emptyUnhit).toBe(true);
    const context = { bunkerInUse: () => false };
    // Krallen under the rules before skips it for the Silo, and goes for it
    // only under Flash's; a looter's group 3 still reads `looted`.
    expect(findChampionTarget(yard, 0, 0, context, true)?.id).toBe(2);
    expect(findChampionTarget(yard, 0, 0, { ...context, flashKrallen: true }, true)?.id).toBe(1);
  });

  it("is never a defending Krallen's: both rules are an attacker's", () => {
    // A caged Krallen is fought by `tickCageChampion`, which neither looks
    // while walking nor engages; the same defence plays the same either way.
    const play = (flashKrallen: boolean) => {
      const yard = yardOf({
        "1": { id: 1, t: 114, l: 1, X: 0, Y: 0 },
        "2": { id: 2, t: 1, l: 6, X: 150, Y: 150, st: 100000 },
        "3": { id: 3, t: 1, l: 6, X: 1400, Y: 1400 },
      });
      const battle = createBattle(yard, {
        seed: 9,
        defenderChampions: [{ t: 5, l: 5, hp: 62000 }],
        flashKrallen,
      });
      fling(battle, 160, { C1: 8, C3: 4 });
      run(battle, 2000);
      return { checkpoint: battle.checkpoint(), dealt: battle.state().defenderChampions[0]!.damageDealt };
    };
    const now = play(true);
    expect(now.dealt).toBeGreaterThan(0);
    expect(now).toEqual(play(false));
  });
});

describe("the Retreat champion button (issue #222)", () => {
  it("calls one champion back with its health, and the attack goes on", () => {
    const yard = yardOf({
      "1": { id: 1, t: 14, l: 10, X: 0, Y: 0 },
      "2": { id: 2, t: 20, l: 1, X: 150, Y: 0 },
    });
    const battle = createBattle(yard, { seed: 2 });
    fling(battle, -80, { C1: 20 }, { t: 1, l: 4 });
    run(battle, 400);
    const gorgo = championOf(battle, false)!;
    expect(gorgo.hp).toBeGreaterThan(0);
    battle.apply({ kind: "championRetreat", t: battle.tick, c: 1 });
    run(battle, 1);
    expect(championOf(battle, false)).toBeUndefined();
    expect(battle.state().championsHp["G1"]).toBe(gorgo.hp);
    expect(battle.state().creepsAlive).toBeGreaterThan(0);
    expect(battle.over()).toBe(false);
  });

  it("does nothing for a champion that is not on the field", () => {
    const yard = yardOf({ "1": { id: 1, t: 14, l: 10, X: 0, Y: 0 } });
    const battle = createBattle(yard, { seed: 2 });
    fling(battle, -80, { C1: 5 });
    run(battle, 10);
    const before = battle.checkpoint();
    battle.apply({ kind: "championRetreat", t: battle.tick, c: 3 });
    expect(battle.checkpoint()).toEqual(before);
  });
});

describe("a champion's start frame (issue #222)", () => {
  it("draws one number for a champion on foot and two for a flyer", () => {
    const draws = (champion: { t: number; l: number }) => {
      const yard = yardOf({ "1": { id: 1, t: 14, l: 10, X: 0, Y: 0 } });
      const battle = createBattle(yard, { seed: 11 });
      const before = battle.state().rngDraws;
      fling(battle, -80, {}, champion);
      const after = battle.state().rngDraws;
      // The drop point's own draws, the same for the same seed and spot.
      const bare = createBattle(yardOf({ "1": { id: 1, t: 14, l: 10, X: 0, Y: 0 } }), {
        seed: 11,
      });
      fling(bare, -80, { C1: 1 });
      return after - before - bare.state().rngDraws;
    };
    expect(draws({ t: 1, l: 1 })).toBe(1);
    // Fomor flies from level 3 (`CHAMPIONCAGE.as:160`).
    expect(draws({ t: 3, l: 3 })).toBe(2);
  });
});
