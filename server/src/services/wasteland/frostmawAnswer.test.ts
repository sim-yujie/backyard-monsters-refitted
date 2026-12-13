import { describe, expect, mock, test } from "bun:test";

/**
 * Frostmaw's anger (owner, 13 Dec 2026, `frostmawAnswer.ts`): the yard's
 * towers one level up, held to their tops; 25% more loot. The anger's store,
 * start and landing are in `wastelandAttack.test.ts`.
 */

mock.module("../../server.js", () => ({ redis: {}, postgres: {} }));

const { ANGRY_LOOT_PERCENT, ANGRY_TOWER_LEVELS, angryLoot, angryTowers, isAngryTower, isFrostmawAnswer, towerTopLevel } = await import(
  "./frostmawAnswer.js"
);
const { FROST_SPIRE_TYPE, FROSTMAW_LEVELS, RIME_WALL_TYPE, ICE_SPIKE_TRAP_TYPE } = await import("../../game-rules/combat/index.js");

const CANNON = 20;
const SNIPER = 21;
const MONSTER_BUNKER = 22;
const TOWN_HALL = 14;
const SILO = 6;

describe("an angry yard's towers", () => {
  test("the owner's numbers: one level up, 25% more loot", () => {
    expect(ANGRY_TOWER_LEVELS).toBe(1);
    expect(ANGRY_LOOT_PERCENT).toBe(25);
  });

  test("towers are the shooting defences and Frostmaw's towers; bunkers, walls, traps and the rest are not", () => {
    expect(isAngryTower(CANNON)).toBe(true);
    expect(isAngryTower(SNIPER)).toBe(true);
    expect(isAngryTower(FROST_SPIRE_TYPE)).toBe(true);
    expect(isAngryTower(MONSTER_BUNKER)).toBe(false);
    expect(isAngryTower(RIME_WALL_TYPE)).toBe(false);
    expect(isAngryTower(ICE_SPIKE_TRAP_TYPE)).toBe(false);
    expect(isAngryTower(TOWN_HALL)).toBe(false);
    expect(isAngryTower(SILO)).toBe(false);
  });

  test("each tower goes one level up, held to its own top; the rest stay as they are", () => {
    const top = towerTopLevel(CANNON);
    expect(top).toBe(10);
    expect(towerTopLevel(FROST_SPIRE_TYPE)).toBe(FROSTMAW_LEVELS);
    const yard = {
      a: { t: CANNON, l: 4, X: 10, Y: 20, fort: 1 },
      b: { t: CANNON, l: top },
      c: { t: FROST_SPIRE_TYPE, l: 2 },
      d: { t: FROST_SPIRE_TYPE, l: FROSTMAW_LEVELS },
      e: { t: SNIPER },
      f: { t: MONSTER_BUNKER, l: 3 },
      g: { t: SILO, l: 6 },
      h: { t: RIME_WALL_TYPE, l: 1 },
    };
    const angry = angryTowers(yard);
    expect(angry).toEqual({
      a: { t: CANNON, l: 5, X: 10, Y: 20, fort: 1 },
      b: { t: CANNON, l: top },
      c: { t: FROST_SPIRE_TYPE, l: 3 },
      d: { t: FROST_SPIRE_TYPE, l: FROSTMAW_LEVELS },
      e: { t: SNIPER, l: 2 },
      f: { t: MONSTER_BUNKER, l: 3 },
      g: { t: SILO, l: 6 },
      h: { t: RIME_WALL_TYPE, l: 1 },
    });
    // The yard handed in is not changed.
    expect(yard.a.l).toBe(4);
  });
});

describe("an angry yard's loot", () => {
  test("25% more of each resource, whole numbers, never negative", () => {
    expect(angryLoot({ r1: 4000, r2: 401, r3: 0, r4: -5 })).toEqual({ r1: 5000, r2: 501, r3: 0, r4: 0 });
  });
});

describe("the answers", () => {
  test("only trash and polite", () => {
    expect(isFrostmawAnswer("trash")).toBe(true);
    expect(isFrostmawAnswer("polite")).toBe(true);
    expect(isFrostmawAnswer("rude")).toBe(false);
    expect(isFrostmawAnswer(undefined)).toBe(false);
  });
});
