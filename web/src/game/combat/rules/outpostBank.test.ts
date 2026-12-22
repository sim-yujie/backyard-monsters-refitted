import { describe, expect, it } from "vitest";

import { buildEngineYard, createBattle, type BattleOptions, type ResourceAmounts } from "./index";

/**
 * An attack on a player's outpost takes only what the owner's bank holds
 * (owner, 22 Dec 2026, `BattleOptions.outpostBank`): the loot counter, which
 * reads `state().loot`, shows just what the owner loses.
 */
const KEYS = ["r1", "r2", "r3", "r4"] as const;
const four = (amount: number): ResourceAmounts => ({ r1: amount, r2: amount, r3: amount, r4: amount });

/** The core, a silo and one producer of each kind, all within the army's reach. */
const YARD = {
  "0": { id: 0, t: 112, l: 1, X: 0, Y: 0 },
  "1": { id: 1, t: 1, l: 5, X: 200, Y: 200 },
  "2": { id: 2, t: 2, l: 5, X: 200, Y: 100 },
  "3": { id: 3, t: 3, l: 5, X: 100, Y: 200 },
  "4": { id: 4, t: 4, l: 5, X: 100, Y: 300 },
  "6": { id: 6, t: 6, l: 1, X: -200, Y: 0 },
};

const fight = (
  bank: ResourceAmounts,
  options: Partial<BattleOptions> = {},
  kind: "main" | "outpost" | "wild" = "outpost",
) => {
  const yard = buildEngineYard({ buildingdata: YARD, resources: { ...bank }, kind });
  const battle = createBattle(yard, { seed: 5, playerLevel: 20, ...options });
  battle.apply({ kind: "fling", t: 0, x: 400, y: 400, r: 150, monsters: { C4: 20, C5: 10 } });
  battle.apply({ kind: "fling", t: 40, x: -350, y: -100, r: 150, monsters: { C5: 10 } });
  const seen: ResourceAmounts[] = [];
  while (!battle.over() && battle.state().tick < 6_000) {
    battle.runTo(battle.state().tick + 40);
    seen.push({ ...battle.state().loot });
  }
  const { loot, defenderLoss, tick, destroyedIds } = battle.state();
  return {
    loot: { ...loot },
    lost: { ...defenderLoss },
    left: { ...yard.resources },
    seen,
    tick,
    destroyedIds: [...destroyedIds],
  };
};

describe("an outpost gives only what its owner's bank holds", () => {
  it.each([
    ["a full", four(10_000_000)],
    ["a low", four(500)],
    ["a mixed", { r1: 90, r2: 0, r3: 10_000_000, r4: 7 }],
    ["an empty", four(0)],
  ])("%s bank: the gain is the owner's loss at every moment, and never more than the bank", (_name, bank) => {
    const { loot, lost, left, seen } = fight(bank);
    expect(loot).toEqual(lost);
    for (const key of KEYS) {
      expect(left[key]).toBe(bank[key] - lost[key]);
      expect(left[key]).toBeGreaterThanOrEqual(0);
      for (const at of seen) expect(at[key]).toBeLessThanOrEqual(bank[key]);
    }
  });

  it("an empty bank keeps the counter at 0 through the whole battle", () => {
    for (const at of fight(four(0)).seen) expect(at).toEqual(four(0));
  });

  it("a low bank is emptied to the last unit", () => {
    expect(fight(four(500)).loot).toEqual(four(500));
  });

  it("a full bank pays the attacker what the old rules did, and the owner loses less", () => {
    const now = fight(four(10_000_000));
    const old = fight(four(10_000_000), { outpostBank: false });
    // The fallen storage shares come off a slightly fuller bank now.
    for (const key of KEYS) {
      expect(now.loot[key]).toBeGreaterThanOrEqual(old.loot[key]);
      expect(now.loot[key]).toBeLessThan(old.loot[key] * 1.01);
      expect(now.lost[key]).toBeLessThanOrEqual(old.lost[key]);
    }
    expect(now.tick).toBe(old.tick);
    expect(now.destroyedIds).toEqual(old.destroyedIds);
  });

  it("the older rules pay an empty bank's producers out, as they were fought", () => {
    const { loot } = fight(four(0), { outpostBank: false });
    for (const key of KEYS) expect(loot[key]).toBeGreaterThan(0);
  });

  it("changes no other yard", () => {
    for (const kind of ["main", "wild"] as const) {
      expect(fight(four(5_000), {}, kind)).toEqual(fight(four(5_000), { outpostBank: false }, kind));
    }
  });
});
