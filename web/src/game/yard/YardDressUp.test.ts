import { describe, expect, it, vi } from "vitest";
import type * as Pixi from "pixi.js";
import type { Sprite } from "pixi.js";

vi.mock("pixi.js", async (original) => {
  const pixi = await original<typeof Pixi>();
  return { ...pixi, Assets: { ...pixi.Assets, load: () => Promise.resolve(pixi.Texture.WHITE) } };
});
import { yardBounds } from "./YardGrid";
import { YardDressUp } from "./YardDressUp";
import { winterDressUp } from "./winterSkin";
import { scenerySeed } from "./yardModel";

/** The season's props round the plot stay where they are over a save (owner, 23 Dec 2026). */
describe("YardDressUp", () => {
  const stand = () => {
    const guests: Sprite[] = [];
    const stage = {
      addGuest: (sprite: Sprite) => void (guests.includes(sprite) || guests.push(sprite)),
      removeGuest: (sprite: Sprite) => void guests.splice(guests.indexOf(sprite), 1),
    };
    return { guests, dressUp: new YardDressUp(stage as never) };
  };

  it("keeps the same props when the yard is shown again", async () => {
    const { guests, dressUp } = stand();
    const set = winterDressUp();
    await dressUp.layout(yardBounds(5), scenerySeed("1234"), set, false);
    const before = [...guests];
    expect(before.length).toBeGreaterThan(0);
    await dressUp.layout(yardBounds(5), scenerySeed("1234"), set, false);
    expect(guests).toEqual(before);
    expect(before.every((sprite) => !sprite.destroyed)).toBe(true);
  });

  it("leaves out only the prop a building now stands on", async () => {
    const { guests, dressUp } = stand();
    const set = winterDressUp();
    await dressUp.layout(yardBounds(5), scenerySeed("1234"), set, false);
    const places = guests.map((sprite) => `${sprite.x},${sprite.y}`);
    const taken = guests[0]!;
    await dressUp.layout(yardBounds(5), scenerySeed("1234"), set, false, [{ x: taken.x, y: taken.y }]);
    expect(guests.length).toBeLessThan(places.length);
    expect(guests.every((sprite) => places.includes(`${sprite.x},${sprite.y}`))).toBe(true);
  });
});

describe("scenerySeed", () => {
  it("is the base's own, whole and never 0", () => {
    expect(scenerySeed("1234")).toBe(scenerySeed("1234"));
    expect(scenerySeed("1234")).not.toBe(scenerySeed("1235"));
    for (const id of ["0", "", undefined, "99999999999"]) {
      expect(scenerySeed(id)).toBeGreaterThan(0);
      expect(Number.isInteger(scenerySeed(id))).toBe(true);
    }
  });
});
