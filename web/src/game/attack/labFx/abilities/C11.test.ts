import { describe, expect, it } from "vitest";
import { PROJECT_X_RADIUS } from "@/game/combat/rules";
import { areaCount } from "./area";
import { checkCaps, checkClassic, checkCrowd, checkInk, checkInsideReach, plan } from "./areaChecks";
import { PROJECT_X_B } from "./C11";

describe("Project X's acid spores, take B", () => {
  it("fills its true 60 px reach and no more, at every level", () => {
    checkInsideReach(PROJECT_X_B, () => PROJECT_X_RADIUS, 0.9);
  });

  it("keeps to the caps: 10 sprites or fewer on full, 4 on low, more at each level", () => {
    checkCaps(PROJECT_X_B);
    expect([1, 2, 3].map((rank) => areaCount(PROJECT_X_B, rank, false))).toEqual([5, 7, 10]);
    expect([1, 2, 3].map((rank) => areaCount(PROJECT_X_B, rank, false, true))).toEqual([4, 6, 9]);
  });

  it("Classic is the same paint at full strength, with no added light", () => {
    checkClassic(PROJECT_X_B, PROJECT_X_RADIUS);
  });

  it("gives way in a crowd of bursts", () => {
    checkCrowd(PROJECT_X_B, PROJECT_X_RADIUS);
  });

  it("every pale stroke has its ink under it, moving with it", () => {
    checkInk(PROJECT_X_B);
  });

  it("its spore pod ruptures in four frames; slime at level 2, pods and a dart at level 3", () => {
    const specs = (rank: number) => {
      const all = plan(PROJECT_X_B, rank, PROJECT_X_RADIUS);
      return [...all.flat, ...all.upright];
    };
    expect(specs(1).find((spec) => spec.frames)?.frames).toEqual(["spore1", "spore2", "spore3", "spore4"]);
    expect(specs(2).filter((spec) => spec.cell === "slime")).toHaveLength(2);
    expect(specs(3).filter((spec) => spec.cell === "pod")).toHaveLength(2);
    expect(specs(3).filter((spec) => spec.cell === "dart")).toHaveLength(1);
  });
});
