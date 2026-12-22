import { describe, expect, test } from "bun:test";

import type { Save } from "../../../database/models/save.model.js";
import { landDefenderLoss } from "./defenderLoss.js";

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

  test("a camp's and an outpost's producers are left alone, and their bank pays it all", () => {
    const camp = yard("tribe", { r1: 5_000 });
    landDefenderLoss(camp, null, delta(700), { "1": 700 });
    expect(heldBy(camp)).toEqual([1_000, 1_000, 1_000]);
    expect(camp.resources).toMatchObject({ r1: 4_300 });

    const outpost = yard("outpost", { r1: 5_000 });
    const owner = { resources: { r1: 9_000 } } as unknown as Save;
    expect(landDefenderLoss(outpost, owner as never, delta(700), { "1": 700 })).toBe(owner);
    expect(heldBy(outpost)).toEqual([1_000, 1_000, 1_000]);
    expect(outpost.resources).toMatchObject({ r1: 5_000 });
    expect(owner.resources).toEqual({ r1: 8_300 });
  });
});
