// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { Texture } from "pixi.js";
import { flakeCount, MAX_FLAKES, MAX_SNOW_FLAKES, MAX_STORM_FLAKES, newFlake, seeded, SNOW_FLAKES, STORM_FLAKES, YardSnowfall } from "./YardSnowfall";

/** The Christmas snowfall (owner, 27 Nov 2026): off on Low, half on Medium, a fixed pool for the screen. */
describe("flakeCount", () => {
  it("is about one flake per 7,500 screen px on High, half on Medium, none on Low", () => {
    expect(flakeCount(1366, 768, "high")).toBe(140);
    expect(flakeCount(1366, 768, "medium")).toBe(70);
    expect(flakeCount(1366, 768, "low")).toBe(0);
    expect(flakeCount(390, 844, "high")).toBe(44);
    expect(flakeCount(390, 844, "medium")).toBe(22);
    expect(flakeCount(390, 844, "low")).toBe(0);
  });

  it("never passes the cap, and an empty screen has none", () => {
    expect(flakeCount(3840, 2160, "high")).toBe(MAX_FLAKES);
    expect(flakeCount(0, 800, "high")).toBe(0);
  });
});

describe("YardSnowfall", () => {

  it("makes its flakes once and keeps them while the count stays the same", () => {
    const snow = new YardSnowfall(Texture.WHITE);
    snow.setFlakes(40);
    const first = snow.root.children[0];
    snow.setFlakes(40);
    expect(snow.count).toBe(40);
    expect(snow.root.children[0]).toBe(first);
    expect(snow.root.visible).toBe(true);
    snow.setFlakes(0);
    expect(snow.count).toBe(0);
    expect(snow.root.visible).toBe(false);
    snow.destroy();
  });

  it("falls inside the world rectangle on screen, the same screen size at any zoom", () => {
    const snow = new YardSnowfall(Texture.WHITE);
    snow.setFlakes(30);
    const view = { x: 500, y: 200, width: 1000, height: 500 };
    for (let frame = 0; frame < 120; frame++) snow.update(view, 1000, 500, 1 / 60);
    for (const flake of snow.root.children) {
      expect(flake.x).toBeGreaterThanOrEqual(500);
      expect(flake.x).toBeLessThanOrEqual(1500);
      expect(flake.y).toBeGreaterThanOrEqual(200 - 0.03 * 500);
      expect(flake.y).toBeLessThanOrEqual(700 + 0.03 * 500);
    }
    // Zoomed out twice as far: twice the world size per flake.
    const near = snow.root.children[0]!.scale.x;
    snow.update({ ...view, width: 2000, height: 1000 }, 1000, 500, 0);
    expect(snow.root.children[0]!.scale.x).toBeCloseTo(near * 2);
    snow.destroy();
  });
});

/** The living yard's plain Snow (owner, 9 Dec 2026): clearly visible, but calmer than the Snowstorm. */
describe("the living yard's Snow", () => {
  it("lays more flakes than Christmas snow, never as many as the Snowstorm", () => {
    for (const [width, height] of [[1366, 768], [1920, 1080], [390, 844]] as const) {
      const flakes = flakeCount(width, height, "high");
      const snow = Math.min(MAX_SNOW_FLAKES, Math.round(flakes * SNOW_FLAKES * 1.05));
      const storm = Math.min(MAX_STORM_FLAKES, Math.round(flakes * STORM_FLAKES));
      expect(snow).toBeGreaterThan(flakes);
      expect(snow).toBeLessThan(storm);
    }
  });

  it("draws painted flakes bigger than the dots, as slow", () => {
    const dot = seeded(7);
    const painted = seeded(7);
    for (let index = 0; index < 50; index++) {
      const small = newFlake(dot, false);
      const big = newFlake(painted, false, false, true);
      expect(big.size).toBeGreaterThanOrEqual(9);
      expect(big.size).toBeGreaterThan(small.size);
      expect(big.fall).toBeLessThanOrEqual(small.fall);
    }
  });

  it("uses the look's painted flake, at its size on screen, turning a little; laid again when the look changes", () => {
    const flake = new Texture();
    Object.defineProperty(flake, "width", { value: 32 });
    const snow = new YardSnowfall(Texture.WHITE);
    snow.setFlakes(20, false, false, { flake });
    const sprite = snow.root.children[0] as unknown as { texture: Texture; scale: { x: number }; rotation: number };
    expect(sprite.texture).toBe(flake);
    snow.setFlakes(20, false, false, { flake });
    expect(snow.root.children[0]).toBe(sprite);
    const view = { x: 0, y: 0, width: 1000, height: 500 };
    for (let frame = 0; frame < 30; frame++) snow.update(view, 1000, 500, 1 / 60);
    // 9 to 19 screen px across a 32 px picture, at zoom 1.
    for (const one of snow.root.children) {
      expect(one.scale.x * 32).toBeGreaterThanOrEqual(9 - 1e-6);
      expect(one.scale.x * 32).toBeLessThanOrEqual(19 + 1e-6);
    }
    expect(snow.root.children.some((one) => one.rotation !== 0)).toBe(true);
    // Back to the Christmas dot: laid again.
    snow.setFlakes(20);
    expect(snow.root.children[0]).not.toBe(sprite);
    expect((snow.root.children[0] as unknown as { texture: Texture }).texture).toBe(Texture.WHITE);
    snow.destroy();
  });
});
