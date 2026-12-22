import { describe, expect, test } from "bun:test";

import type { Save } from "../../../database/models/save.model.js";
import type { ResourceAmounts } from "../../../game-rules/combat/index.js";
import type { AttackLoot } from "./attackLoot.js";
import { heldToOwnersBank, landDefenderLoss } from "./defenderLoss.js";

/** Two Twig Snappers and a Goo Factory holding 1,000 each. */
const yard = (type: string, bank: Record<string, number>) =>
  ({
    type,
    resources: { r1: 0, r2: 0, r3: 0, r4: 0, r1max: 50_000, ...bank },
    buildingdata: {
      "0": { id: 0, t: 14, l: 1, X: 0, Y: 0 },
      "1": { id: 1, t: 1, l: 5, X: 0, Y: 0, st: 1_000, pr: 0 },
      "2": { id: 2, t: 1, l: 5, X: 0, Y: 0, st: 1_000, pr: 0 },
      "3": { id: 3, t: 4, l: 5, X: 0, Y: 0, st: 1_000, pr: 0 },
    },
  }) as unknown as Save;
const heldBy = (save: Save) => ["1", "2", "3"].map((key) => save.buildingdata![key]!.st);
const delta = (r1: number, r4 = 0) => ({ r1: -r1, r2: 0, r3: 0, r4: -r4 });

describe("what an attack looted leaves its defender (owner, 22 Dec 2026)", () => {
  test("a full bank pays only for what did not come out of a producer", () => {
    const save = yard("main", { r1: 50_000, r4: 50_000 });
    landDefenderLoss(save, null, delta(1_500, 200), { "1": 700, "3": 200 });
    expect(heldBy(save)).toEqual([300, 1_000, 800]);
    expect(save.resources).toMatchObject({ r1: 49_200, r4: 50_000, r1max: 50_000 });
  });

  test("a part-full bank keeps what it holds when the producers paid it all", () => {
    const save = yard("main", { r1: 100 });
    landDefenderLoss(save, null, delta(1_700), { "1": 1_000, "2": 700 });
    expect(heldBy(save)).toEqual([0, 300, 1_000]);
    expect(save.resources).toMatchObject({ r1: 100 });
  });

  test("an empty bank stays at 0 and the producers are still emptied", () => {
    const save = yard("main", {});
    landDefenderLoss(save, null, delta(2_000, 1_000), { "1": 1_000, "2": 1_000, "3": 1_000 });
    expect(heldBy(save)).toEqual([0, 0, 0]);
    expect(save.resources).toMatchObject({ r1: 0, r4: 0 });
  });

  test("a producer collected before the landing: its part is in the bank now, and the bank pays it", () => {
    const save = yard("main", { r1: 900 });
    save.buildingdata!["1"]!.st = 100;
    landDefenderLoss(save, null, delta(1_000), { "1": 1_000 });
    expect(heldBy(save)).toEqual([0, 1_000, 1_000]);
    expect(save.resources).toMatchObject({ r1: 0 });
  });

  test("a loss smaller than the server's battle took empties no more than that loss", () => {
    const save = yard("main", { r1: 500 });
    landDefenderLoss(save, null, delta(600), { "1": 1_000, "2": 1_000 });
    expect(heldBy(save)).toEqual([400, 1_000, 1_000]);
    expect(save.resources).toMatchObject({ r1: 500 });
  });

  test("a camp's producers pay for their part, its bank for the rest", () => {
    const camp = yard("tribe", { r1: 5_000 });
    landDefenderLoss(camp, null, delta(1_900), { "1": 700, "2": 1_000 });
    expect(heldBy(camp)).toEqual([300, 0, 1_000]);
    expect(camp.resources).toMatchObject({ r1: 4_800 });
  });

  test("an outpost's producers are left alone, and its owner's bank pays it all", () => {
    const outpost = yard("outpost", { r1: 5_000 });
    const owner = { resources: { r1: 9_000 } } as unknown as Save;
    expect(landDefenderLoss(outpost, owner as never, delta(700), { "1": 700 })).toBe(owner);
    expect(heldBy(outpost)).toEqual([1_000, 1_000, 1_000]);
    expect(outpost.resources).toMatchObject({ r1: 5_000 });
    expect(owner.resources).toEqual({ r1: 8_300 });
  });
});

describe("an outpost pays no more than its owner has (owner, 22 Dec 2026)", () => {
  const loot = (credit: ResourceAmounts, lost: ResourceAmounts): AttackLoot => ({
    credit,
    cap: credit,
    defenderDelta: { r1: -lost.r1, r2: -lost.r2, r3: -lost.r3, r4: -lost.r4 },
    basis: "replay",
    krallenBuff: 0,
    fallen: null,
  });
  const four = (r1: number, r2 = 0, r3 = 0, r4 = 0): ResourceAmounts => ({ r1, r2, r3, r4 });
  const owner = (resources: Record<string, unknown>) => ({ resources }) as never;
  const outpost = { type: "outpost" };

  test("each resource is held to the bank on its own; paid is what the owner loses", () => {
    const held = heldToOwnersBank(outpost, owner({ r1: 9_000, r2: 300, r3: 0 }), loot(four(900, 900, 900, 900), four(1_000, 900, 900, 900)), 20);
    expect(held.credit).toEqual(four(900, 300, 0, 0));
    expect(held.defenderDelta).toMatchObject({ r1: -900, r2: -300 });
    expect(Math.abs(held.defenderDelta.r3) + Math.abs(held.defenderDelta.r4)).toBe(0);
  });

  test("an empty bank, or an owner with no main yard, pays nothing", () => {
    const asked = loot(four(900, 900, 900, 900), four(900, 900, 900, 900));
    expect(heldToOwnersBank(outpost, owner({}), asked, 20).credit).toEqual(four(0));
    expect(heldToOwnersBank(outpost, null, asked, 20).credit).toEqual(four(0));
  });

  test("a low-level attacker's bonus comes on top of what the owner loses, never out of nothing", () => {
    // Level 10: 30% more on every gain.
    const asked = loot(four(1_300, 1_300, 1_300), four(1_000, 1_000, 1_000));
    const held = heldToOwnersBank(outpost, owner({ r1: 5_000, r2: 100, r3: 0 }), asked, 10);
    expect(held.credit).toEqual(four(1_300, 130, 0));
    expect(held.defenderDelta).toMatchObject({ r1: -1_000, r2: -100 });
  });

  test("a full bank pays every credit as it was, whatever the level", () => {
    for (let level = 1; level <= 22; level += 1) {
      for (const credit of [1, 2, 7, 99, 1_001, 60_143]) {
        const held = heldToOwnersBank(outpost, owner({ r1: 1e8 }), loot(four(credit), four(credit)), level);
        expect(held.credit.r1).toBe(credit);
        expect(-held.defenderDelta.r1).toBeLessThanOrEqual(credit);
      }
    }
  });

  test("a main yard's and a camp's loot is not touched", () => {
    const asked = loot(four(900), four(1_000));
    for (const type of ["main", "tribe"]) expect(heldToOwnersBank({ type }, null, asked, 20)).toBe(asked);
  });
});
