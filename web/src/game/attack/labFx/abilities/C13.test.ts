import { describe, expect, it } from "vitest";
import { WORMZER_RADIUS } from "@/game/combat/rules";
import { areaCount } from "./area";
import { WORMZER_B } from "./C13";
import { checkCaps, checkClassic, checkCrowd, checkInk, checkInsideReach, checkSwing, plan } from "./areaChecks";

describe("Wormzer's splash, take B", () => {
  it("fills its true 100 px reach and no more, at every level (a 200 x 100 ellipse on screen)", () => {
    checkInsideReach(WORMZER_B, () => WORMZER_RADIUS, 0.9);
  });

  it("keeps to the caps: 10 sprites or fewer on full, 4 on low, more at each level", () => {
    checkCaps(WORMZER_B);
    expect([1, 2, 3].map((rank) => areaCount(WORMZER_B, rank, false))).toEqual([4, 8, 8]);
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

  it("two arcs at level 1, three at 2, three doubled at 3; the horn joins at level 2 and leaves a crowd first", () => {
    const cells = (rank: number, crowd = 0) => {
      const specs = plan(WORMZER_B, rank, WORMZER_RADIUS, { crowd });
      return [...specs.flat, ...specs.upright].map((spec) => spec.cell).sort();
    };
    expect(cells(1)).toEqual(Array(4).fill("tremor"));
    expect(cells(2)).toEqual(["horn", "horn", ...Array(6).fill("tremor")]);
    expect(cells(3)).toEqual([...Array(6).fill("echo"), "horn", "horn"]);
    expect(cells(3, 3)).toEqual(["echo", "echo", "echo", "echo"]);
    expect(cells(3, 4)).toEqual(["echo", "echo"]);
  });
});
