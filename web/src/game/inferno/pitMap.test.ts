import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PIT_DEPTHS, pitMapArt } from "./pitMap";

describe("pitMapArt", () => {
  it("has its own painting for every ten floors, in both looks", () => {
    for (const look of [false, true]) {
      const paintings = Array.from({ length: PIT_DEPTHS }, (_, depth) => pitMapArt(look, depth));
      expect(new Set(paintings).size).toBe(PIT_DEPTHS);
      for (const art of paintings) expect(existsSync(`public/ui/pit/${art.split("/").pop()!.split("?")[0]}`)).toBe(true);
    }
  });

  it("repeats the last painting below it", () => {
    expect(pitMapArt(false, 9)).toBe(pitMapArt(false, PIT_DEPTHS - 1));
    expect(pitMapArt(false)).toContain("pit-map-modern");
  });
});
