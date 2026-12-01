import { describe, expect, it } from "vitest";
import { grokusRadius } from "@/game/combat/rules";
import { areaCount } from "./area";
import { checkCaps, checkClassic, checkCrowd, checkInk, checkInsideReach, checkSwing, plan, someTargets } from "./areaChecks";
import { GROKUS_B } from "./IC6";

describe("Grokus's shockwave, take B", () => {
  it("fills its true reach and no more: 60, 70, 80 px at Lab levels 1, 2, 3", () => {
    expect([1, 2, 3].map(grokusRadius)).toEqual([60, 70, 80]);
    checkInsideReach(GROKUS_B, grokusRadius, 0.9);
  });

  it("keeps to the caps: 10 sprites or fewer on full, 4 on low, more at each level", () => {
    checkCaps(GROKUS_B);
    expect([1, 2, 3].map((rank) => areaCount(GROKUS_B, rank, false))).toEqual([6, 8, 10]);
  });

  it("is over before its next blow", () => {
    checkSwing(GROKUS_B, 80);
  });

  it("Classic is the same paint at full strength, with no added light", () => {
    checkClassic(GROKUS_B, 80);
  });

  it("gives way in a crowd; the slam star fades from two neighbours and goes from five", () => {
    checkCrowd(GROKUS_B, 80);
    const star = (crowd: number) => plan(GROKUS_B, 3, 80, { crowd }).upright.filter((spec) => spec.cell === "star");
    expect(star(4).length).toBeGreaterThan(0);
    expect(star(5)).toEqual([]);
    expect(Math.max(...star(2).map((spec) => spec.peak ?? 0))).toBeLessThan(Math.max(...star(0).map((spec) => spec.peak ?? 0)) * 0.6);
  });

  it("every pale stroke has its ink under it, moving with it", () => {
    checkInk(GROKUS_B);
  });

  it("its shockwave grows with its true reach; a coral shard flies at the first building struck, a second at the next", () => {
    const widest = (rank: number) =>
      Math.max(...plan(GROKUS_B, rank, grokusRadius(rank)).flat.filter((spec) => spec.cell === "tide").map((spec) => spec.size1 ?? 0));
    expect(widest(2) / widest(1)).toBeGreaterThan(1.1);
    expect(widest(3) / widest(2)).toBeGreaterThan(1.1);
    const target = { x: 450, y: 300 };
    const spike = plan(GROKUS_B, 2, 70, { targets: [target, ...someTargets(70, 2, 4)] }).upright.find((spec) => spec.cell === "spike")!;
    const end = spike.to!()!;
    expect(end.y).toBeCloseTo(300, 5);
    expect(end.x).toBeGreaterThan(spike.at.x);
    const second = { x: 300, y: 320 };
    const shards = plan(GROKUS_B, 3, 80, { targets: [target, second] }).upright.filter((spec) => spec.cell === "spike");
    expect(shards).toHaveLength(4);
    expect(shards[3]!.to!()!.x).toBeLessThan(shards[3]!.at.x);
  });
});
