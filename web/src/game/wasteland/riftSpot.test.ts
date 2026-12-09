import { describe, expect, it } from "vitest";
import { YARD_MARGIN, toIso, yardBounds, yardSize } from "@/game/yard/YardGrid";
import { RIFT_ART, RIFT_BOX, RIFT_MIRRORED, RIFT_SPOT, RIFT_TAKES, riftTake, riftYardMargin } from "./riftSpot";

/** The Frostmaw portal's spot (owner, 9 Dec 2026: north of the blueprint, behind the Trojan Horse). */

describe("the Frostmaw portal's spot", () => {
  it("stands north of the plot on the blueprint, further back than the Trojan Horse (-70, -800)", () => {
    expect(RIFT_SPOT.x).toBe(-70);
    expect(RIFT_SPOT.y).toBeLessThan(-800);
    for (let level = 0; level <= 6; level++) {
      const [, height] = yardSize(level);
      // Outside even the biggest plot, with room for its picture.
      expect(RIFT_SPOT.y).toBeLessThan(-height / 2 - 200);
    }
  });

  it("grows the yard's grass so the whole picture is in the world, at every plot size", () => {
    for (let level = 0; level <= 6; level++) {
      const margin = riftYardMargin(level);
      expect(margin).toBeGreaterThanOrEqual(YARD_MARGIN);
      const bounds = yardBounds(level, { margin });
      const iso = toIso(RIFT_SPOT.x, RIFT_SPOT.y);
      const at = { x: iso.x + bounds.originX, y: iso.y + bounds.originY };
      expect(at.x + RIFT_BOX.right).toBeLessThanOrEqual(bounds.width);
      expect(at.y + RIFT_BOX.top).toBeGreaterThanOrEqual(0);
    }
  });

  it("has a picture for every take in both looks, inside the box the world makes room for", () => {
    for (const take of RIFT_TAKES) {
      for (const look of ["modern", "classic"] as const) {
        const art = RIFT_ART[take][look];
        expect(art.file).toBe(`top.${take}.${look}@2x.webp`);
        expect(art.x).toBeGreaterThanOrEqual(RIFT_BOX.left);
        expect(art.y).toBeGreaterThanOrEqual(RIFT_BOX.top);
      }
    }
  });

  it("shows take A by default, mirrored so its mouth faces the yard, still inside its box", () => {
    expect(riftTake()).toBe("a");
    expect(RIFT_MIRRORED.has("a")).toBe(true);
    for (const look of ["modern", "classic"] as const) {
      const art = RIFT_ART.a[look];
      // Mirrored round the spot: its far edge becomes its near one.
      expect(-(art.x + 316)).toBeGreaterThanOrEqual(RIFT_BOX.left);
      expect(-art.x).toBeLessThanOrEqual(RIFT_BOX.right);
    }
  });
});
