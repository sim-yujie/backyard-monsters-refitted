import { describe, expect, it } from "vitest";
import { servedLootPercent, withAllianceLoot } from "./allianceLoot";

describe("the alliance change on shown loot", () => {
  const loot = { r1: 5_000, r2: 33.9, r3: 0, r4: 1 };

  it("adds a bonus and takes a penalty, as the server rounds it", () => {
    expect(withAllianceLoot(loot, 10)).toEqual({ r1: 5_500, r2: 36, r3: 0, r4: 1 });
    expect(withAllianceLoot(loot, -20)).toEqual({ r1: 4_000, r2: 26, r3: 0, r4: 1 });
    expect(withAllianceLoot(loot, -150)).toEqual({ r1: 0, r2: 0, r3: 0, r4: 0 });
  });

  it("changes nothing without a percent", () => {
    expect(withAllianceLoot(loot, 0)).toBe(loot);
    expect([undefined, null, "10", Number.NaN].map(servedLootPercent)).toEqual([0, 0, 0, 0]);
    expect(servedLootPercent(-12.5)).toBe(-12.5);
  });
});
