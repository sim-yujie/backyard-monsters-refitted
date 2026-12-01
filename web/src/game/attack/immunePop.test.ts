import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { Sprite, Texture } from "pixi.js";
import {
  IMMUNE_CELLS,
  IMMUNE_KIND,
  IMMUNE_POPS_SHOWN,
  IMMUNE_POP_GAP,
  IMMUNE_POP_LIFE,
  IMMUNE_POP_LIFT,
  IMMUNE_POP_LOWER,
  ImmunePops,
  immuneAtlas,
  popPieces,
} from "./immunePop";

/**
 * The immune pop (the champion pentagon, owner 1 Dec 2026; art helper
 * champ-immune-art's sheet and timeline): its sheet, its pieces over its
 * half second, its pace, and where it sits.
 */

const FX = path.resolve(__dirname, "../../../../server/public/assets/fx");

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

/** Pops whose sheet is in, by a champion at 100 (its sprite cell's top at 20). */
const popsAt = async (where: { x: number; top: number; monsterId?: string } | null = { x: 100, top: 20 }, low = false) => {
  const pops = new ImmunePops(() => where, false, low, () => Promise.resolve(Texture.WHITE));
  await flush();
  return pops;
};

const sprites = (pops: ImmunePops): Sprite[] => pops.root.children.filter((child): child is Sprite => child instanceof Sprite && child.visible);

describe("the immune pop's sheet", () => {
  it("ships in both looks, 12 cells six across", () => {
    for (const look of ["modern", "classic"]) expect(existsSync(path.join(FX, `immune.${look}.webp`))).toBe(true);
    expect(IMMUNE_CELLS).toHaveLength(12);
    expect(immuneAtlas().columns).toBe(6);
    expect(immuneAtlas().url(true)).toContain("immune.classic.webp");
    expect(immuneAtlas().url(false)).toContain("immune.modern.webp");
  });

  it("shows a flame for a burn, an ice shard for a chill or frostbite, a swirl for a stun", () => {
    expect(IMMUNE_KIND).toEqual({ burn: "fire", chill: "frost", frostbite: "frost", stun: "stun" });
  });
});

describe("a pop's half second", () => {
  const cells = (age: number, low = false) => popPieces("frost", age, low).map((piece) => piece.cell);

  it("grows the whole glyph in over its ward, then the slash cleaves it", () => {
    expect(cells(0)).toEqual(["ward", "frost"]);
    expect(cells(8)).toEqual(["ward", "frost", "slash"]);
    const grown = popPieces("frost", 5).find((piece) => piece.cell === "frost")!;
    expect(grown.scale).toBeCloseTo(1.08);
    expect(grown.dy).toBeCloseTo(-4);
  });

  it("splits it into halves that drift apart across the crack while the sprays fly", () => {
    expect(cells(14)).toEqual(["ward", "frost-a", "frost-b", "spray", "spray"]);
    const [a, b] = popPieces("frost", 30).filter((piece) => piece.cell.includes("-"));
    expect(a!.dx).toBeLessThan(0);
    expect(a!.dy).toBeLessThan(b!.dy);
    expect(a!.scale).toBeLessThan(1);
    expect(cells(30)).toEqual(["frost-a", "frost-b"]);
  });

  it("is gone after half a second", () => {
    expect(IMMUNE_POP_LIFE).toBe(40);
    expect(cells(39)).toEqual(["frost-a", "frost-b"]);
    expect(cells(IMMUNE_POP_LIFE)).toEqual([]);
  });

  it("keeps only the glyph, its halves and the slash on low effects", () => {
    expect(cells(8, true)).toEqual(["frost", "slash"]);
    expect(cells(16, true)).toEqual(["frost-a", "frost-b"]);
  });
});

describe("the pops over a fight", () => {
  it("come once per champion and kind a second, however often the engine blocks", async () => {
    const pops = await popsAt();
    expect(pops.pop(100, 7, "chill", { x: 0, top: 0 })).toBe(true);
    // Frostbite is frost too; a frost aura looks round every 30 ticks.
    expect(pops.pop(110, 7, "frostbite", { x: 0, top: 0 })).toBe(false);
    for (let tick = 130; tick < 100 + IMMUNE_POP_GAP; tick += 30) expect(pops.pop(tick, 7, "chill", { x: 0, top: 0 })).toBe(false);
    expect(pops.pop(100 + IMMUNE_POP_GAP, 7, "chill", { x: 0, top: 0 })).toBe(true);
  });

  it("shows one at a time over a champion, the newest, and a few on screen", async () => {
    const pops = await popsAt();
    pops.pop(0, 7, "chill", { x: 0, top: 0 });
    pops.pop(1, 7, "burn", { x: 0, top: 0 });
    expect(pops.shown).toEqual([{ creepId: 7, kind: "fire" }]);
    for (let id = 8; id < 8 + IMMUNE_POPS_SHOWN; id += 1) pops.pop(2, id, "stun", { x: 0, top: 0 });
    expect(pops.shown).toHaveLength(IMMUNE_POPS_SHOWN);
    expect(pops.shown[0]!.creepId).toBe(8);
  });

  it("sits over the champion's head and goes after half a second", async () => {
    const pops = await popsAt();
    pops.pop(0, 7, "stun", { x: 0, top: 0 });
    pops.update(3);
    const glyph = sprites(pops).at(-1)!;
    expect(glyph.x).toBe(100);
    expect(glyph.y).toBeLessThan(20 - IMMUNE_POP_LIFT + 1);
    pops.update(IMMUNE_POP_LIFE);
    expect(pops.shown).toEqual([]);
    expect(sprites(pops)).toHaveLength(0);
  });

  it("comes lower over Korath, whose sprite starts well above his crown", async () => {
    const korath = await popsAt({ x: 100, top: 20, monsterId: "G4" });
    korath.pop(0, 7, "chill", { x: 0, top: 0 });
    korath.update(0);
    const drull = await popsAt({ x: 100, top: 20, monsterId: "G2" });
    drull.pop(0, 7, "chill", { x: 0, top: 0 });
    drull.update(0);
    expect(sprites(korath).at(-1)!.y - sprites(drull).at(-1)!.y).toBe(IMMUNE_POP_LOWER["G4"]);
  });

  it("stays where it was made when the champion is no longer drawn", async () => {
    const pops = await popsAt(null);
    pops.pop(0, 7, "burn", { x: 40, top: 10 });
    pops.update(0);
    expect(sprites(pops).at(-1)!.x).toBe(40);
  });

  it("draws a light piece over its ink copy, tinted", async () => {
    const pops = await popsAt();
    pops.pop(0, 7, "burn", { x: 0, top: 0 });
    pops.update(0);
    // The ward's ink, the ward, the glyph.
    const [ink, ward, glyph] = sprites(pops);
    expect(ink!.width).toBeGreaterThan(ward!.width);
    expect(ink!.tint).toBe(0x1c0d0a);
    expect(ward!.tint).toBe(0xe6eef5);
    expect(glyph!.tint).toBe(0xffffff);
  });
});
