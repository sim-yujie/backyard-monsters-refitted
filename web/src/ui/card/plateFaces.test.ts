import { describe, expect, it } from "vitest";
import { BANNER_ART } from "@/game/banners";
import { PLATE_FACE_IDS, plateFace } from "./plateFaces";

describe("the name plate's part of each banner", () => {
  it("has a face for every banner, and none for a banner that is gone", () => {
    expect([...PLATE_FACE_IDS].sort()).toEqual(BANNER_ART.map((banner) => banner.id).sort());
  });

  it("fills the plate from edge to edge for every banner", () => {
    // The plates hudChip.css draws: [plate width, plate height, painting width, the face's place across].
    const plates = [
      [267, 56, 449, 0.76],
      [160, 58, 400, 0.76],
      [118, 42, 300, 0.5 + 21 / 118],
      [78, 42, 300, 0.5 + 21 / 78],
    ] as const;
    for (const id of [...PLATE_FACE_IDS, "a-newer-one"]) {
      const [x, y] = plateFace(id);
      for (const [width, height, painting, across] of plates) {
        const left = across * width - x * painting;
        const top = height / 2 - (y * painting) / 3;
        expect(left, `${id} left`).toBeLessThanOrEqual(0);
        expect(left + painting, `${id} right`).toBeGreaterThanOrEqual(width);
        expect(top, `${id} top`).toBeLessThanOrEqual(0);
        expect(top + painting / 3, `${id} foot`).toBeGreaterThanOrEqual(height);
      }
    }
  });
});
