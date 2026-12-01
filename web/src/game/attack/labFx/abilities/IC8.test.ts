import { describe, expect, it } from "vitest";
import { kingWormzerRadius } from "@/game/combat/rules";
import { areaCount } from "./area";
import { checkCaps, checkClassic, checkCrowd, checkInk, checkInsideReach, checkSwing, plan } from "./areaChecks";
import { WORMZER_B } from "./C13";
import { KING_WORMZER_B } from "./IC8";

describe("King Wormzer's quake, take B", () => {
  it("fills its true reach and no more: 60, 80, 100 px at Lab levels 1, 2, 3", () => {
    expect([1, 2, 3].map(kingWormzerRadius)).toEqual([60, 80, 100]);
    checkInsideReach(KING_WORMZER_B, kingWormzerRadius, 0.9);
  });

  it("keeps to the caps: 10 sprites or fewer on full, 4 on low, more at each level", () => {
    checkCaps(KING_WORMZER_B);
    expect([1, 2, 3].map((rank) => areaCount(KING_WORMZER_B, rank, false))).toEqual([6, 8, 10]);
  });

  it("is over before its next blow", () => {
    checkSwing(KING_WORMZER_B, 100);
  });

  it("Classic is the same paint at full strength, with no added light", () => {
    checkClassic(KING_WORMZER_B, 100);
  });

  it("gives way in a crowd", () => {
    checkCrowd(KING_WORMZER_B, 100);
  });

  it("every pale stroke has its ink under it, moving with it", () => {
    checkInk(KING_WORMZER_B);
  });

  it("its rupture is a four-frame flipbook as wide as its true reach, growing with the level", () => {
    const rupture = (rank: number) => plan(KING_WORMZER_B, rank, kingWormzerRadius(rank)).upright.find((spec) => spec.frames)!;
    expect(rupture(1).frames).toEqual(["rupture1", "rupture2", "rupture3", "rupture4"]);
    expect(rupture(3).size1! / rupture(1).size1!).toBeCloseTo(100 / 60, 5);
  });

  it("shares no painting with Wormzer (C13), which often fights beside it", () => {
    const cells = (kit: typeof WORMZER_B) => new Set(kit.pieces.map((piece) => piece.cell));
    const shared = [...cells(KING_WORMZER_B)].filter((cell) => cells(WORMZER_B).has(cell));
    expect(shared).toEqual([]);
    expect(KING_WORMZER_B.modern.ink).not.toEqual(WORMZER_B.modern.ink);
  });
});
