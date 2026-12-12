import { describe, expect, test } from "bun:test";
import { ClientSafeError } from "../../middleware/clientSafeError.js";
import { planCancelFortify, planFortify, type FortifySave } from "./fortify.js";

/**
 * Brimstone runes (beta 12): the Inferno's fortify ladder. They start, cost,
 * gate and cancel exactly as Fortify does, on the Under Hall, Resource Pods
 * and the four Inferno towers only, one rune level per Under Hall from 7.
 *
 * Sharpshooter (21) rune 1 = 250,000 Bone / 250,000 Coal / 125,000 Sulfur /
 * 125,000 Magma, 6 h, Under Hall 7.
 */

const NOW = 1_700_000_000;
const HALL = 14;
const SHARPSHOOTER = 21;
const POD = 6;
const COMPOUND = 128;
const BLOCK = 17;

const RICH = { r1: 100_000_000, r2: 100_000_000, r3: 100_000_000, r4: 100_000_000 };
const RUNE_1 = { r1: 250000, r2: 250000, r3: 125000, r4: 125000 };

const yard = (hall: number, extra: Record<string, unknown> = {}): FortifySave => ({
  type: "inferno",
  buildingdata: {
    "0": { id: 0, t: HALL, x: 0, y: 0, l: hall },
    "1": { id: 1, t: SHARPSHOOTER, x: 100, y: 0, l: 7, ...extra },
    "2": { id: 2, t: POD, x: 200, y: 0, l: 10 },
    "3": { id: 3, t: COMPOUND, x: 300, y: 0, l: 6 },
    "4": { id: 4, t: BLOCK, x: 400, y: 0, l: 3 },
  },
  buildinghealthdata: {},
  resources: { ...RICH },
  storedata: {},
});

const refusal = (run: () => unknown): ClientSafeError => {
  try {
    run();
  } catch (err) {
    if (err instanceof ClientSafeError) return err;
    throw err;
  }
  throw new Error("expected a refusal");
};

describe("Brimstone runes in the Inferno", () => {
  test("rune 1 needs Under Hall 7", () => {
    expect(refusal(() => planFortify(yard(6), 1, NOW)).data).toEqual({
      reason: "townHall",
      townHall: { have: 6, need: 7 },
    });
  });

  test("rune 1 at Under Hall 7: the ladder's price and time, on the fortify countdown", () => {
    const outcome = planFortify(yard(7), 1, NOW);
    expect(outcome.debit).toEqual(RUNE_1);
    expect(outcome.report).toEqual({ id: 1, from: 0, to: 1, seconds: 21600, cost: RUNE_1 });
    expect(outcome.slices.buildingdata["1"]).toMatchObject({ cF: 21600 });
  });

  test("each rune level needs the next Under Hall", () => {
    expect(refusal(() => planFortify(yard(7, { fort: 1 }), 1, NOW)).data).toEqual({
      reason: "townHall",
      townHall: { have: 7, need: 8 },
    });
    expect(planFortify(yard(8, { fort: 1 }), 1, NOW).report.to).toBe(2);
  });

  test("four runes is the top", () => {
    expect(refusal(() => planFortify(yard(10, { fort: 4 }), 1, NOW)).data).toEqual({
      reason: "maxFortify",
      fort: 4,
      max: 4,
    });
  });

  test("the Resource Pod takes runes; the Compound and walls do not", () => {
    expect(planFortify(yard(7), 2, NOW).debit).toEqual({ r1: 100000, r2: 100000, r3: 0, r4: 50000 });
    for (const id of [3, 4]) {
      expect(refusal(() => planFortify(yard(10), id, NOW)).data).toMatchObject({ reason: "notFortifiable" });
    }
  });

  test("cancelling gives the rune's price back", () => {
    const running = yard(7, { cF: 21600 });
    const outcome = planCancelFortify(running, 1);
    expect(outcome.credit).toEqual(RUNE_1);
    expect(outcome.slices.buildingdata["1"]).not.toHaveProperty("cF");
  });
});
