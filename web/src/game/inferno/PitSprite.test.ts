import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PIT_ART_ROOT, PIT_PICTURES, pitPicture } from "./PitSprite";

/** The Cinder Pit's Cinder Rift pictures (owner's pick, desk pit-pick2, 13 Dec 2026). */

const PUBLIC = new URL("../../../../server/public/", import.meta.url);

describe("The Cinder Pit art", () => {
  it("has a picture for both looks, sealed and open, on disk", () => {
    for (const look of ["modern", "classic"] as const) {
      for (const state of ["sealed", "open"] as const) {
        const file = PIT_PICTURES[look][state].file;
        expect(existsSync(new URL(`.${PIT_ART_ROOT}${file}`, PUBLIC)), file).toBe(true);
      }
    }
  });

  it("picks the look and the state", () => {
    expect(pitPicture(false, false).file).toBe("modern-sealed@2x.webp");
    expect(pitPicture(true, false).file).toBe("modern-open@2x.webp");
    expect(pitPicture(false, true).file).toBe("classic-sealed@2x.webp");
    expect(pitPicture(true, true).file).toBe("classic-open@2x.webp");
  });

  it("stands both states of a look on the same middle, so opening it does not move it", () => {
    for (const look of ["modern", "classic"] as const) {
      const { sealed, open } = PIT_PICTURES[look];
      expect(Math.abs(sealed.x - open.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(sealed.y - open.y)).toBeLessThanOrEqual(1);
    }
  });
});
