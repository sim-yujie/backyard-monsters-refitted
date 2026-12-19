// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { BEZEL, bendAt, bezelHeight, displacementPixels, liquidGlass, refractionWorks, roundedRectDistance } from "./liquidGlass";

/**
 * The Liquid Glass refraction (owner, 16 Dec 2026): a convex squircle rim
 * that bends the picture behind it, flat (clear) in the middle.
 */

const at = (data: Uint8ClampedArray, w: number, x: number, y: number): [number, number] => {
  const i = (y * w + x) * 4;
  return [data[i]!, data[i + 1]!];
};

describe("the bezel", () => {
  it("rises from the edge to flat, bending most at the rim and none in the middle", () => {
    expect(bezelHeight(0)).toBe(0);
    expect(bezelHeight(1)).toBe(1);
    expect(bendAt(0.02)).toBeGreaterThan(bendAt(0.5));
    expect(bendAt(0.5)).toBeGreaterThan(bendAt(0.9));
    expect(bendAt(1)).toBe(0);
  });

  it("measures the rounded rectangle: negative inside, 0 on the edge", () => {
    expect(roundedRectDistance(50, 20, 100, 40, 10)).toBeCloseTo(-20);
    expect(roundedRectDistance(0, 20, 100, 40, 10)).toBeCloseTo(0);
    expect(roundedRectDistance(-5, 20, 100, 40, 10)).toBeCloseTo(5);
  });
});

describe("the displacement map", () => {
  const w = 120;
  const h = 90;
  const data = displacementPixels(w, h);

  it("leaves the flat middle alone", () => {
    expect(at(data, w, 60, 45)).toEqual([128, 128]);
    expect(at(data, w, BEZEL + 2, 45)).toEqual([128, 128]);
  });

  it("looks inward at the rim: right at the left edge, left at the right edge, down at the top", () => {
    expect(at(data, w, 2, 45)[0]).toBeGreaterThan(140);
    expect(at(data, w, w - 3, 45)[0]).toBeLessThan(116);
    expect(at(data, w, 60, 2)[1]).toBeGreaterThan(140);
    expect(at(data, w, 60, 2)[0]).toBe(128);
  });
});

describe("where it runs", () => {
  it("only in Chromium; elsewhere the panel keeps the CSS glass", () => {
    expect(refractionWorks()).toBe(false);
    const panel = document.createElement("div");
    liquidGlass(panel);
    expect(panel.style.getPropertyValue("backdrop-filter")).toBe("");
  });
});
