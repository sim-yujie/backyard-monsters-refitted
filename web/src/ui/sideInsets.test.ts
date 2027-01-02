import { describe, expect, it } from "vitest";

import { insetsAlreadyKept } from "./sideInsets";

describe("insetsAlreadyKept", () => {
  it("is true for Chrome on an iPhone held sideways, whose page already stops at the notch (report 147)", () => {
    expect(insetsAlreadyKept({ pageWidth: 805, pageHeight: 368, screenLong: 932, left: 59, right: 59 })).toBe(true);
  });

  it("is false for Safari, whose page runs under the notch", () => {
    expect(insetsAlreadyKept({ pageWidth: 932, pageHeight: 368, screenLong: 932, left: 59, right: 59 })).toBe(false);
  });

  it("is false upright and without a notch", () => {
    expect(insetsAlreadyKept({ pageWidth: 430, pageHeight: 800, screenLong: 932, left: 0, right: 0 })).toBe(false);
    expect(insetsAlreadyKept({ pageWidth: 740, pageHeight: 360, screenLong: 800, left: 0, right: 0 })).toBe(false);
  });
});
