import { describe, expect, it } from "vitest";
import { Container, Texture } from "pixi.js";
import { JAM_OFF_TICKS, JAM_ON_TICKS, JamFx, capBox, jamSheetUrl, puddleBox } from "./jamFx";

/** The goo stuck on a jammed tower or bunker (beta 13). */

const BOX = { x: 100, y: 50, width: 80, height: 120 };

const rig = async (reducedMotion = false) => {
  const air = new Container();
  const ground = new Container();
  const asked: string[] = [];
  const fx = new JamFx(
    { among: () => air, ground: () => ground, pictureOf: (id) => (id === 99 ? null : { box: BOX, depth: 12 }) },
    { classic: false, reducedMotion, load: async (url) => (asked.push(url), Texture.WHITE) },
  );
  fx.prepare();
  await Promise.resolve();
  await Promise.resolve();
  return { fx, air, ground, asked };
};
const standing = (): boolean => true;

describe("JamFx", () => {
  it("has a sheet for each look", () => {
    expect(jamSheetUrl(false)).toContain("goo-jam.modern.webp");
    expect(jamSheetUrl(true)).toContain("goo-jam.classic.webp");
  });

  it("sticks a cap over each jammed building and a puddle at its foot, and nothing else", async () => {
    const { fx, air, ground, asked } = await rig();
    fx.update([4, 7, 99], 100, standing);
    expect(fx.shown).toEqual([4, 7]);
    expect(air.children).toHaveLength(2);
    expect(ground.children).toHaveLength(2);
    // Fetched once, however often it is asked for.
    fx.update([4, 7], 100 + JAM_ON_TICKS, standing);
    expect(asked).toHaveLength(1);
    const cap = air.children[0]!;
    expect({ x: cap.x, y: cap.y }).toEqual({ x: capBox(BOX).x, y: capBox(BOX).y });
    expect(cap.alpha).toBe(1);
    expect(cap.zIndex).toBe(12);
    expect(ground.children[0]!.x).toBeCloseTo(puddleBox(BOX).x);
  });

  it("slides off once the jam ends, and is gone after half a second", async () => {
    const { fx, air } = await rig();
    fx.update([4], 0, standing);
    fx.update([], 100, standing);
    fx.update([], 100 + JAM_OFF_TICKS / 2, standing);
    expect(air.children[0]!.alpha).toBeCloseTo(0.5);
    fx.update([], 100 + JAM_OFF_TICKS, standing);
    expect(fx.shown).toEqual([]);
    expect(air.children).toHaveLength(0);
  });

  it("goes at once with a building that falls, and without the slide under reduced motion", async () => {
    const { fx } = await rig();
    fx.update([4], 0, standing);
    fx.update([4], 10, () => false);
    expect(fx.shown).toEqual([]);
    const still = await rig(true);
    still.fx.update([4], 0, standing);
    still.fx.update([], 10, standing);
    still.fx.update([], 11, standing);
    expect(still.fx.shown).toEqual([]);
  });
});
