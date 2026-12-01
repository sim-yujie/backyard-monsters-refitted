import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { Texture } from "pixi.js";
import {
  IMMUNE_POP_GAP,
  IMMUNE_POP_ICON,
  IMMUNE_POP_LIFE,
  IMMUNE_POP_SIZE,
  ImmunePops,
  immunePopAlpha,
  immunePopDue,
} from "./immunePop";
import { StatusIconTextures } from "./statusIcons";

/**
 * The placeholder "immune" pop (the champion pentagon, owner 1 Dec 2026):
 * its pace, its place over the champion, and that it fades and goes.
 */

const PUBLIC_ICONS = path.resolve(__dirname, "../../../public/status-icons");

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

/** Pops whose stickers are in already, by a champion whose health bar starts at 100, 20. */
const popsAt = async (where: { x: number; y: number } | null = { x: 100, y: 20 }) => {
  const textures = new StatusIconTextures(() => Promise.resolve(Texture.WHITE));
  for (const icon of Object.values(IMMUNE_POP_ICON)) textures.get(icon);
  await flush();
  return new ImmunePops(() => where, false, () => null, textures);
};

describe("an immune pop", () => {
  it("shows an effect's own sticker, each of which ships", () => {
    for (const icon of Object.values(IMMUNE_POP_ICON)) {
      expect(existsSync(path.join(PUBLIC_ICONS, `${icon.id}.webp`))).toBe(true);
    }
  });

  it("comes once per champion and effect every 2 s, however often the engine blocks it", async () => {
    const pops = await popsAt();
    expect(pops.pop(100, 7, "chill", { x: 0, y: 0 })).toBe(true);
    // A frost aura looks round every 30 ticks.
    for (let tick = 130; tick < 100 + IMMUNE_POP_GAP; tick += 30) {
      expect(pops.pop(tick, 7, "chill", { x: 0, y: 0 })).toBe(false);
    }
    expect(pops.pop(100 + IMMUNE_POP_GAP, 7, "chill", { x: 0, y: 0 })).toBe(true);
    // Another effect, or another champion, has its own pace.
    expect(pops.pop(110, 7, "frostbite", { x: 0, y: 0 })).toBe(true);
    expect(pops.pop(110, 8, "chill", { x: 0, y: 0 })).toBe(true);
    expect(immunePopDue(undefined, 0)).toBe(true);
    expect(immunePopDue(0, IMMUNE_POP_GAP - 1)).toBe(false);
  });

  it("sits left of the champion's health bar, a second effect further left, then fades and goes", async () => {
    const pops = await popsAt();
    pops.pop(0, 7, "chill", { x: 0, y: 0 });
    pops.pop(0, 7, "frostbite", { x: 0, y: 0 });
    pops.update(10);
    const [chill, frostbite] = pops.root.children;
    expect(chill!.x + IMMUNE_POP_SIZE / 2).toBeLessThan(100);
    expect(Math.abs(chill!.y - 20)).toBeLessThanOrEqual(2);
    expect(frostbite!.x).toBeLessThan(chill!.x - IMMUNE_POP_SIZE);
    expect(chill!.alpha).toBe(1);
    pops.update(IMMUNE_POP_LIFE - 1);
    expect(chill!.alpha).toBeGreaterThan(0);
    expect(chill!.alpha).toBeLessThan(0.2);
    pops.update(IMMUNE_POP_LIFE);
    expect(pops.shown).toEqual([]);
    expect(pops.root.children).toHaveLength(0);
  });

  it("stays where it was made when the champion is no longer drawn", async () => {
    const pops = await popsAt(null);
    pops.pop(0, 7, "stun", { x: 40, y: 10 });
    pops.update(1);
    expect(pops.root.children[0]!.x).toBe(40 - 3 - IMMUNE_POP_SIZE / 2);
  });

  it("strikes the placeholder through, and leaves a painted pop as painted", async () => {
    const placeholder = await popsAt();
    placeholder.pop(0, 7, "burn", { x: 0, y: 0 });
    expect(placeholder.root.children[0]!.children).toHaveLength(2);
    const painted = new ImmunePops(() => null, true, () => Texture.WHITE);
    painted.pop(0, 7, "burn", { x: 0, y: 0 });
    expect(painted.root.children[0]!.children).toHaveLength(1);
  });

  it("fades in, holds, and fades out over its life", () => {
    expect(immunePopAlpha(-1)).toBe(0);
    expect(immunePopAlpha(0)).toBe(0);
    expect(immunePopAlpha(20)).toBe(1);
    expect(immunePopAlpha(IMMUNE_POP_LIFE)).toBe(0);
  });
});
