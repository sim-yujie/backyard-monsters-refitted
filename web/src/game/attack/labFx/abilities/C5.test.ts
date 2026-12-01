import { describe, expect, it } from "vitest";
import { AIRBURST_BUILDING_RADIUS, airburstRadius } from "@/game/combat/rules";
import { areaCount } from "./area";
import { checkCaps, checkClassic, checkCrowd, checkInk, checkInsideReach, plan } from "./areaChecks";
import { EYE_RA_B } from "./C5";

// The engine's splash radius: the blast's circle on buildings (72, 78, 84 yard px) drawn on screen, times root two (`noteBlast`).
const radius = (rank: number) => Math.round(airburstRadius(AIRBURST_BUILDING_RADIUS, rank) * Math.SQRT2);

describe("Eye-ra's airburst, take B", () => {
  it("fills its true reach on buildings and no more: 102, 110, 119 px at Lab levels 1, 2, 3", () => {
    expect([1, 2, 3].map(radius)).toEqual([102, 110, 119]);
    checkInsideReach(EYE_RA_B, radius, 0.9);
  });

  it("keeps to the caps: 10 sprites or fewer on full, 4 on low, more at each level", () => {
    checkCaps(EYE_RA_B);
    expect([1, 2, 3].map((rank) => areaCount(EYE_RA_B, rank, false))).toEqual([8, 10, 10]);
  });

  it("Classic is the same paint at full strength, with no added light", () => {
    checkClassic(EYE_RA_B, 119);
  });

  it("gives way in a crowd of blasts", () => {
    checkCrowd(EYE_RA_B, 119);
  });

  it("every pale stroke has its ink under it, moving with it", () => {
    checkInk(EYE_RA_B);
  });

  it("its rims take sparks at level 3; a pressure ray joins at level 2", () => {
    const cells = (rank: number) => new Set([...plan(EYE_RA_B, rank, radius(rank)).flat, ...plan(EYE_RA_B, rank, radius(rank)).upright].map((spec) => spec.cell));
    expect(cells(1)).toEqual(new Set(["scorch", "rim", "star"]));
    expect(cells(2)).toEqual(new Set(["scorch", "rim", "star", "ray"]));
    expect(cells(3)).toEqual(new Set(["scorch", "rim2", "star", "ray"]));
  });
});
