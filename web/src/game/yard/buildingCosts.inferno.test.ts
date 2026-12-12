import { describe, expect, it } from "vitest";
import { INFERNO_BUILDABLE_TYPES } from "./buildingCostData";
import {
  costOf,
  fortifyStepsOf,
  hallTypeOf,
  infernoTraitsOf,
  maxLevel,
  nameOf,
  quantityOf,
  UNDER_HALL_TYPE,
} from "./buildingCosts";

/**
 * The Inferno props table as the client reads it. Mirrors
 * `server/src/game-data/buildingCosts.inferno.test.ts`: the two copies hold the
 * same rows, so the price shown is the price charged.
 */
describe("the Inferno cost table", () => {
  it("offers design §2.5's sixteen buildings, the Yard Planner, the General Store, the Incubator Control Centre and the Infernal Monster Lab", () => {
    // The Yard Planner (10) is the owner's addition of 29 Oct 2026, the
    // Incubator Control Centre (16) of 2 Nov 2026, the General Store (12) of
    // 20 Nov 2026, the Infernal Monster Lab (116) of 21 Nov 2026 (beta 9);
    // Flash blocked all four in the Inferno.
    expect([...INFERNO_BUILDABLE_TYPES]).toEqual([
      1, 2, 3, 4, 6, 8, 9, 10, 12, 13, 16, 17, 21, 24, 26, 116, 128, 129, 130, 132,
    ]);
    expect(nameOf(116, "inferno")).toBe("Infernal Lab");
    expect(nameOf(16, "inferno")).toBe("Incubator Control Centre");
    expect(nameOf(12, "inferno")).toBe("General Store");
  });

  it("reads caps at the Under Hall's level", () => {
    expect(hallTypeOf("inferno")).toBe(UNDER_HALL_TYPE);
    expect(nameOf(14, "inferno")).toBe("Under Hall");
    expect(quantityOf(129, 2, "inferno")).toBe(0);
    expect(quantityOf(129, 3, "inferno")).toBe(2);
    expect(quantityOf(17, 6, "inferno")).toBe(220);
    expect(maxLevel(14, "inferno")).toBe(10);
  });

  it("charges Flash's prices", () => {
    expect(costOf(14, 1, "inferno")?.slice(0, 5)).toEqual([7000, 7000, 0, 0, 600]);
    expect(costOf(9, 0, "inferno")?.slice(0, 5)).toEqual([1000000, 1000000, 1000000, 0, 43200]);
  });

  it("carries the Housing Bunker's room, and Brimstone runes as its fortify ladders (beta 12)", () => {
    expect(infernoTraitsOf(128)?.[4]).toEqual([200, 300, 520, 780, 1140, 1500]);
    // Four runes at Under Hall 7-10 on the Under Hall, Pods and four towers; none on the Compound.
    for (const type of [6, 14, 21, 129, 130, 132]) {
      expect(fortifyStepsOf(type, "inferno").map((step) => step[5])).toEqual([
        [[14, 1, 7]],
        [[14, 1, 8]],
        [[14, 1, 9]],
        [[14, 1, 10]],
      ]);
    }
    expect(fortifyStepsOf(128, "inferno")).toEqual([]);
    expect(fortifyStepsOf(17, "inferno")).toEqual([]);
    expect(fortifyStepsOf(21, "main").length).toBeGreaterThan(0);
  });
});
