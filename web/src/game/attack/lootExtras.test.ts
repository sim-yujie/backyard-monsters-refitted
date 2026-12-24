import { describe, expect, it } from "vitest";
import { withLootExtras } from "./lootExtras";

describe("the server's loot extras on shown loot", () => {
  const loot = { r1: 5_000, r2: 33.9, r3: 0, r4: 101 };

  it("adds an alliance bonus and takes a penalty, as the server rounds it", () => {
    expect(withLootExtras(loot, { alliance: 10 })).toEqual({ r1: 5_500, r2: 36, r3: 0, r4: 111 });
    expect(withLootExtras(loot, { alliance: -20 })).toEqual({ r1: 4_000, r2: 26, r3: 0, r4: 81 });
    expect(withLootExtras(loot, { alliance: -150 })).toEqual({ r1: 0, r2: 0, r3: 0, r4: 0 });
  });

  it("adds a camp's extra and Tribe Plunder after the alliance, and the Goo bonus to Goo alone", () => {
    // 5,000 +10% = 5,500, +15% = 6,325, +30% = 8,222.5, rounded down.
    expect(withLootExtras(loot, { alliance: 10, camp: 15, plunder: 30 }).r1).toBe(8_222);
    expect(withLootExtras(loot, { goo: 25 })).toEqual({ r1: 5_000, r2: 33, r3: 0, r4: 126 });
  });

  it("stops at the most an outpost pays, before the alliance's change", () => {
    const big = { r1: 10_200_000, r2: 5_214_763, r3: 0, r4: 0 };
    expect(withLootExtras(big, { alliance: -26.75, most: 10_000_000 })).toEqual({ r1: 7_325_000, r2: 3_819_814, r3: 0, r4: 0 });
  });

  it("changes nothing without extras", () => {
    expect(withLootExtras(loot, undefined)).toBe(loot);
  });
});
