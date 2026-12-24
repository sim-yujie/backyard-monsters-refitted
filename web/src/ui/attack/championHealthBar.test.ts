// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { championHealthBar, championHealthPercent } from "./championHealthBar";

describe("a champion's health on its Repeat plan tile", () => {
  it("hurt never reads 100%, alive never 0%", () => {
    expect(championHealthPercent({ hp: 59_999, max: 60_000 })).toBe(99);
    expect(championHealthPercent({ hp: 1, max: 60_000 })).toBe(1);
    expect(championHealthPercent({ hp: 0, max: 60_000 })).toBe(0);
    expect(championHealthPercent({ hp: 60_000, max: 60_000 })).toBe(100);
  });

  it("green over half, yellow over a fifth, then red", () => {
    const band = (hp: number) => championHealthBar({ hp, max: 100 })!.className.match(/champion-health--(\w+)/)![1];
    expect([51, 50, 21, 20, 0].map(band)).toEqual(["high", "mid", "mid", "low", "low"]);
  });

  it("no bar without figures (an older server, a champion the player lacks)", () => {
    expect(championHealthBar({})).toBeNull();
  });
});
