import { describe, expect, it } from "vitest";
import { WORMZER_RADIUS } from "@/game/combat/rules";
import { areaCount, areaExtent } from "./area";
import { WORMZER_B } from "./C13";
import { checkCaps, checkClassic, checkCrowd, checkInk, checkInsideReach, checkSwing, plan } from "./areaChecks";

describe("Wormzer's splash, take B", () => {
  it("fills its true 100 px reach and no more, at every level (a 200 x 100 ellipse on screen)", () => {
    checkInsideReach(WORMZER_B, () => WORMZER_RADIUS, 0.9);
  });

  it("keeps to the caps: 10 sprites or fewer on full, 4 on low, more at each level", () => {
    checkCaps(WORMZER_B);
    expect([1, 2, 3].map((rank) => areaCount(WORMZER_B, rank, false))).toEqual([8, 9, 10]);
  });

  it("is over before its next swing", () => {
    checkSwing(WORMZER_B, WORMZER_RADIUS);
  });

  it("Classic is the same paint at full strength, with no added light", () => {
    checkClassic(WORMZER_B, WORMZER_RADIUS);
  });

  it("gives way in a crowd", () => {
    checkCrowd(WORMZER_B, WORMZER_RADIUS);
  });

  it("every pale stroke has its ink under it, moving with it", () => {
    checkInk(WORMZER_B);
  });

  it("one shock-front ring out to the true edge, never turning; grit and a crack to the edge; earth from level 2", () => {
    const cells = (rank: number, crowd = 0) => {
      const specs = plan(WORMZER_B, rank, WORMZER_RADIUS, { crowd });
      return [...specs.flat, ...specs.upright].map((spec) => spec.cell).sort();
    };
    expect(cells(1)).toEqual(["fissure", "fissure", "front", "front", "grit", "grit", "grit", "grit"]);
    expect(cells(2)).toEqual(["clod", "fissure", "fissure", "front", "front", "grit", "grit", "grit", "grit"]);
    expect(cells(3)).toEqual(["clod", "clod", "fissure", "fissure", "front", "front", "grit", "grit", "grit", "grit"]);
    expect(cells(3, 3)).toEqual(["front", "front", "grit", "grit"]);
    const specs = plan(WORMZER_B, 3, WORMZER_RADIUS);
    for (const spec of specs.flat) expect(spec.spin ?? 0).toBe(0);
    // The front ends at the edge.
    const front = { ...specs, flat: specs.flat.filter((spec) => spec.cell === "front"), upright: [] };
    expect(areaExtent(WORMZER_B, front, { x: 400, y: 300 }, WORMZER_RADIUS)).toBeGreaterThan(0.95);
    // The crack runs to the edge even toward a near target.
    const near = plan(WORMZER_B, 1, WORMZER_RADIUS, { targets: [{ x: 420, y: 300 }] });
    const crack = { ...near, flat: near.flat.filter((spec) => spec.cell === "fissure"), upright: [] };
    expect(areaExtent(WORMZER_B, crack, { x: 400, y: 300 }, WORMZER_RADIUS)).toBeGreaterThan(0.9);
  });
});
