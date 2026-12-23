import { describe, expect, test } from "bun:test";
import { battleDefence, buildEngineYard, createBattle, LandFeature } from "../../game-rules/combat/index.js";
import type { ChampionData } from "../../schemas/ChampionSchema.js";
import { replayAbandonedAttack } from "../base/combat/abandonedAttack.js";
import {
  dominionDefenderForces,
  dominionDropAllowed,
  simulateDominionBattle,
  type DominionBattleInput,
} from "./battle.js";

const clearYard = {
  buildingdata: {
    1: { id: 1, t: 14, l: 4, X: 0, Y: 0 },
    2: { id: 2, t: 6, l: 2, X: 140, Y: 0 },
  },
  resources: { r1: 10_000_000, r2: 10_000_000, r3: 10_000_000, r4: 10_000_000 },
};
const daves = { id: "C12", count: 12, x: -400, y: -350 };
const attack: DominionBattleInput = {
  seed: 17, defender: clearYard, attackerChampions: [], deployments: [daves],
};
const catapult = { catapultLevel: 4, resources: clearYard.resources };

describe("Monster Dominion battle", () => {
  test("uses Map Room 2 land bonuses for camps and outposts", () => {
    for (const kind of ["wild", "outpost"] as const) {
      const defender = { ...clearYard, kind, land: LandFeature.FOREST, height: 150 };
      const result = simulateDominionBattle({ ...attack, defender });
      expect(result.replay.defence.land).toBe(LandFeature.FOREST);
      expect(battleDefence(result.replay.defence).defenceBonus).toEqual({ hp: 0.2, damage: 0, range: -0.1 });
    }
    expect(dominionDefenderForces({ ...clearYard, kind: "main", land: LandFeature.FOREST }).land).toBeUndefined();
    expect(dominionDefenderForces({ ...clearYard, kind: "outpost", land: LandFeature.OPEN }).land).toBeUndefined();
  });

  test("the seeded practice attack damages real buildings, takes loot and can be replayed", () => {
    const input = structuredClone(attack);
    const result = simulateDominionBattle(input);
    expect(result.damage).toBe(100);
    expect(result.buildinghealthdata).toEqual({ 1: 0, 2: 0 });
    expect(result.loot.r1).toBeGreaterThan(0);
    expect(result.defenderDelta.r1).toBeLessThan(0);
    expect(result.flung).toEqual({ C12: 12 });
    expect(result.replay.levels.C12).toBe(6);
    expect(result.replay.ranks.C12).toBe(3);
    expect(input).toEqual(attack);
    expect(simulateDominionBattle(attack)).toEqual(result);

    const { seed, levels, ranks, defence, events, tick } = result.replay;
    const playback = createBattle(buildEngineYard(clearYard), { seed, levels, ranks, ...battleDefence(defence) });
    for (const event of events) {
      playback.runTo(event.t);
      playback.apply(event);
    }
    playback.runTo(tick);
    expect(playback.state().health).toEqual(result.buildinghealthdata);
    expect(Math.floor(playback.state().loot.r1)).toBe(result.loot.r1);
  });

  test("the same drop rule informs suggestions and excludes blocked deployments from combat and replay", () => {
    const blocked = { ...daves, x: 45, y: 45 };
    expect(dominionDropAllowed(clearYard, blocked)).toBe(false);
    expect(dominionDropAllowed(clearYard, daves)).toBe(true);
    const result = simulateDominionBattle({ ...attack, deployments: [blocked, daves] });
    expect(result.refusedDrops).toEqual([expect.objectContaining({ index: 0, buildings: expect.arrayContaining([1]) })]);
    expect(result.flung).toEqual({ C12: 12 });
    expect(result.replay.events).toHaveLength(1);
    expect(result.replay.events[0]).toMatchObject({ x: daves.x, y: daves.y });
  });

  test("practice yard coordinates and prior damage carry into a repeat attack", () => {
    const defender = {
      buildingdata: {
        1: { id: 1, t: 14, l: 4, x: 0, y: 0 },
        2: { id: 2, t: 6, l: 2, x: 350, y: 300, hp: 0 },
      },
      buildinghealthdata: { 2: 0 },
      resources: clearYard.resources,
    };
    const fromRubble = { ...daves, x: 380, y: 330 };
    expect(dominionDropAllowed(defender, fromRubble)).toBe(true);
    const result = simulateDominionBattle({ ...attack, defender, deployments: [fromRubble] });
    expect(result.damage).toBe(100);
    expect(result.buildinghealthdata).toEqual({ 1: 0, 2: 0 });
    expect(result.loot.r1).toBeLessThan(simulateDominionBattle(attack).loot.r1);
  });

  test("champion health carries through on both sides and the undeployed Krallen remains untouched", () => {
    const gorgo: ChampionData = { t: 1, l: 6, hp: 10, pl: 3, fb: 3, status: 0, ft: 0, fd: 0 };
    const krallen: ChampionData = { t: 5, l: 5, hp: 62_000, pl: 0, fb: 3, status: 0, ft: 0, fd: 0 };
    const defender = {
      buildingdata: {
        1: { id: 1, t: 14, l: 10, X: -50, Y: -50 },
        2: { id: 2, t: 114, l: 3, X: 100, Y: 0 },
        3: { id: 3, t: 20, l: 10, X: -170, Y: 0 },
      },
      champion: [{ ...gorgo, hp: 100 }],
    };
    const result = simulateDominionBattle({
      seed: 7, defender, attackerChampions: [gorgo, krallen],
      deployments: [
        { id: "G1", count: 1, x: -300, y: 40 },
        { id: "C12", count: 12, x: 540, y: 15 },
      ],
    });
    expect(result.attackerChampions).toEqual([{ ...gorgo, hp: 0 }, krallen]);
    expect(result.defenderChampions).toEqual([{ ...defender.champion[0], hp: 0 }]);
    expect(result.replay.events[0]).toMatchObject({ champion: { t: 1, hp: 10, l: 6, pl: 3 } });
    expect(result.attackers).toContainEqual(expect.objectContaining({ monsterId: "G1", champion: true, lost: 1 }));
  });

  test("malformed, oversized or unavailable deployments never reach the engine", () => {
    for (const invalid of [
      { ...daves, id: "prototype" },
      { ...daves, count: 0 },
      { ...daves, count: 15 },
      { ...daves, count: 1.5 },
      { ...daves, x: Infinity },
      { ...daves, y: 1_300 },
      { ...daves, at: 300 },
      { ...daves, at: -1 },
      { ...daves, at: 1.5 },
      { ...daves, id: "G1", count: 1 },
    ]) {
      expect(() => simulateDominionBattle({ ...attack, deployments: [invalid] })).toThrow(RangeError);
    }
    expect(() => simulateDominionBattle({ ...attack, deployments: [] })).toThrow(RangeError);
  });

  test("a damage bomb opens a later drop, and same-time putty follows the new troops", () => {
    const defender = {
      ...clearYard,
      buildingdata: { ...clearYard.buildingdata, 3: { id: 3, t: 17, l: 1, X: -390, Y: -350 } },
    };
    const drop = { ...daves, at: 8 };
    expect(dominionDropAllowed(defender, drop)).toBe(false);
    const result = simulateDominionBattle({
      ...attack, defender, deployments: [drop], catapult,
      // Deliberately submit the two shots out of order.
      bombs: [{ id: "pu3", x: -400, y: -350, at: 8 }, { id: "tw2", x: -380, y: -340, at: 4 }],
    });
    expect(result.buildinghealthdata["3"]).toBe(0);
    expect(result.flung).toEqual({ C12: 12 });
    expect(result.bombSpend).toEqual({ r1: 5_000_000, r2: 0, r3: 10_000_000, r4: 0 });
    expect(result.acceptedDrops).toEqual([0]);
    expect(result.acceptedBombs).toEqual([1, 0]);
    expect(result.replay.events.map(({ kind, t }) => [kind, t])).toEqual([["bomb", 320], ["fling", 640], ["bomb", 640]]);
  });

  test("Goo Jam is charged in goo, goes off before same-time troops and must reach a tower or bunker", () => {
    const defender = {
      ...clearYard,
      buildingdata: { ...clearYard.buildingdata, 3: { id: 3, t: 20, l: 10, X: -170, Y: 0 } },
    };
    const jam = { id: "gj1", x: -170, y: 0, at: 8 };
    const result = simulateDominionBattle({ ...attack, defender, catapult, deployments: [{ ...daves, at: 8 }], bombs: [jam] });
    expect(result.refusedBombs).toEqual([]);
    expect(result.bombSpend).toEqual({ r1: 0, r2: 0, r3: 0, r4: 100_000 });
    expect(result.replay.events.map(({ kind }) => kind)).toEqual(["bomb", "fling"]);

    // On open ground, or on a Town Hall alone, it stops nothing: neither fought nor paid.
    const missed = simulateDominionBattle({ ...attack, catapult, bombs: [{ ...jam, id: "gj0", x: 50, y: 50, at: 1 }] });
    expect(missed.refusedBombs).toEqual([expect.objectContaining({ index: 0, id: "gj0" })]);
    expect(missed.bombSpend.r4).toBe(0);
  });

  test("a Goo Jam holds a camp's towers twice as long as a player's", () => {
    const buildings = { 1: { id: 1, t: 14, l: 4, X: 0, Y: 0 }, 3: { id: 3, t: 20, l: 10, X: -170, Y: 0 } };
    const heldFor = (kind: "wild" | "main" | "outpost") => {
      const battle = createBattle(buildEngineYard({ buildingdata: buildings, kind }), { seed: 5, levels: {} });
      battle.apply({ kind: "bomb", id: "gj1", x: -170, y: 0, t: 0 });
      let held = 0;
      for (let t = 1; t <= 1_200; t++) {
        battle.runTo(t);
        if (battle.abilityMarks?.().jammed?.includes(3)) held++;
      }
      return held;
    };
    expect(heldFor("wild") / heldFor("main")).toBeCloseTo(2, 1);
    expect(heldFor("outpost")).toBe(heldFor("main"));
  });

  test("a missed shot and a targetless putty bomb never appear in replay or spend", () => {
    const result = simulateDominionBattle({
      ...attack, catapult, deployments: [{ ...daves, at: 12 }],
      bombs: [{ id: "tw0", x: 900, y: -900, at: 3 }, { id: "pu0", x: -400, y: -350, at: 4 }],
    });
    expect(result.refusedBombs).toHaveLength(2);
    expect(result.bombSpend).toEqual({ r1: 0, r2: 0, r3: 0, r4: 0 });
    expect(result.replay.events).toHaveLength(1);
    expect(result.replay.events[0]).toMatchObject({ kind: "fling", t: 960 });
  });

  test("a battle ending before a later wave only applies and charges the first shot", () => {
    const result = simulateDominionBattle({
      ...attack, catapult,
      defender: { buildingdata: { 1: { id: 1, t: 14, l: 1, X: 0, Y: 0 } } },
      deployments: [{ ...daves, at: 9 }],
      bombs: [{ id: "tw2", x: 50, y: 50 }, { id: "pb0", x: 50, y: 50, at: 12 }],
    });
    expect(result.damage).toBe(100);
    expect(result.bombSpend).toEqual({ r1: 5_000_000, r2: 0, r3: 0, r4: 0 });
    expect(result.acceptedDrops).toEqual([]);
    expect(result.acceptedBombs).toEqual([0]);
    expect(result.replay.events).toHaveLength(1);
  });

  test("normal Catapult tier, resource and one-shot-per-resource checks apply to plans", () => {
    const shot = { id: "tw0", x: 50, y: 50 };
    expect(() => simulateDominionBattle({ ...attack, catapult, bombs: [shot, { ...shot, id: "tw1" }] }))
      .toThrow("Only one Catapult shot");
    expect(() => simulateDominionBattle({ ...attack, catapult: { catapultLevel: 0, resources: {} }, bombs: [shot] }))
      .toThrow("Catapult does not unlock");
    expect(() => simulateDominionBattle({ ...attack, catapult: { catapultLevel: 4, resources: {} }, bombs: [shot] }))
      .toThrow("more resources");
  });

  test("ordinary MR2 replay keeps its previous handling when planned targeting is disabled", () => {
    const ordinary = replayAbandonedAttack({
      defender: { ...clearYard, type: "main", buildinghealthdata: null },
      attacker: { academy: null, champion: null, siege: null },
      log: { v: 1, seed: 17, events: [{ kind: "bomb", id: "tw0", t: 0, x: 900, y: -900 }] },
      tick: 30, declareWar: false,
    });
    expect(ordinary.damage).toBe(0);
    expect(ordinary.tick).toBe(30);
    expect(ordinary.attackreport).toContain("Fired a twig bomb");
    expect(ordinary.refusedBombs).toBeUndefined();
    expect(ordinary.appliedEventIndices).toBeUndefined();
  });
});
