import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { Sprite, Texture } from "pixi.js";
import {
  IMMUNE_CELLS,
  IMMUNE_KIND,
  IMMUNE_POPS_SHOWN,
  IMMUNE_POP_GAP,
  IMMUNE_POP_CLEAR,
  IMMUNE_POP_LIFE,
  type ImmuneKind,
  ImmunePops,
  immuneAtlas,
  pieceBox,
  popCentre,
  popPieces,
} from "./immunePop";

/**
 * The immune pop (the champion pentagon, owner 1 Dec 2026; art helper
 * champ-immune-art's sheet and timeline): its sheet, its pieces over its
 * half second, its pace, and where it sits.
 */

const FX = path.resolve(__dirname, "../../../../server/public/assets/fx");

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

/** Pops whose sheet is in, by a champion whose health bar starts at 100, its middle line at 20. */
const popsAt = async (where: { x: number; y: number } | null = { x: 100, y: 20 }, low = false) => {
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
    expect(pops.pop(100, 7, "chill", { x: 0, y: 0 })).toBe(true);
    // Frostbite is frost too; a frost aura looks round every 30 ticks.
    expect(pops.pop(110, 7, "frostbite", { x: 0, y: 0 })).toBe(false);
    for (let tick = 130; tick < 100 + IMMUNE_POP_GAP; tick += 30) expect(pops.pop(tick, 7, "chill", { x: 0, y: 0 })).toBe(false);
    expect(pops.pop(100 + IMMUNE_POP_GAP, 7, "chill", { x: 0, y: 0 })).toBe(true);
  });

  it("shows one at a time over a champion, the newest, and a few on screen", async () => {
    const pops = await popsAt();
    pops.pop(0, 7, "chill", { x: 0, y: 0 });
    pops.pop(1, 7, "burn", { x: 0, y: 0 });
    expect(pops.shown).toEqual([{ creepId: 7, kind: "fire" }]);
    for (let id = 8; id < 8 + IMMUNE_POPS_SHOWN; id += 1) pops.pop(2, id, "stun", { x: 0, y: 0 });
    expect(pops.shown).toHaveLength(IMMUNE_POPS_SHOWN);
    expect(pops.shown[0]!.creepId).toBe(8);
  });

  it("sits left of the champion's health bar, the glyph on its middle line, and goes after half a second", async () => {
    const pops = await popsAt();
    pops.pop(0, 7, "stun", { x: 0, y: 0 });
    pops.update(5);
    const glyph = sprites(pops).at(-1)!;
    expect(glyph.x).toBeCloseTo(popCentre({ x: 100, y: 20 }, "stun").x);
    expect(glyph.x).toBeLessThan(100 - 15);
    expect(glyph.x).toBeGreaterThan(100 - 35);
    expect(glyph.y).toBeCloseTo(20);
    pops.update(IMMUNE_POP_LIFE);
    expect(pops.shown).toEqual([]);
    expect(sprites(pops)).toHaveLength(0);
  });

  it("never reaches the bar: all its paint stays a small gap left of it, every kind, every moment", () => {
    const bar = { x: 100, y: 20 };
    for (const kind of ["fire", "frost", "stun"] as ImmuneKind[]) {
      for (const low of [false, true]) {
        const centre = popCentre(bar, kind, low);
        let furthest = Number.NEGATIVE_INFINITY;
        for (let age = 0; age < IMMUNE_POP_LIFE; age += 1) {
          for (const piece of popPieces(kind, age, low)) furthest = Math.max(furthest, centre.x + pieceBox(kind, piece).right);
        }
        expect(furthest).toBeLessThanOrEqual(bar.x - IMMUNE_POP_CLEAR + 1e-9);
        expect(furthest).toBeGreaterThan(bar.x - IMMUNE_POP_CLEAR - 0.5);
      }
    }
  });

  it("measures a piece by its paint, turned with it", () => {
    const glyph = pieceBox("frost", { cell: "frost", dx: 0, dy: 0, scale: 1, rotation: 0, alpha: 1 });
    // The frost glyph's paint runs 16..175 of its 192 px cell, 26 px wide.
    expect(glyph.left).toBeCloseTo(((16 - 96) * 26) / 192);
    expect(glyph.right).toBeCloseTo(((175 - 96) * 26) / 192);
    const turned = pieceBox("frost", { cell: "frost", dx: 0, dy: 0, scale: 1, rotation: Math.PI / 2, alpha: 1 });
    expect(turned.right).toBeCloseTo(-glyph.top);
  });

  it("stays where it was made when the champion is no longer drawn", async () => {
    const pops = await popsAt(null);
    pops.pop(0, 7, "burn", { x: 40, y: 10 });
    pops.update(0);
    expect(sprites(pops).at(-1)!.x).toBeCloseTo(popCentre({ x: 40, y: 10 }, "fire").x);
  });

  it("draws a light piece over its ink copy, tinted", async () => {
    const pops = await popsAt();
    pops.pop(0, 7, "burn", { x: 0, y: 0 });
    pops.update(0);
    // The ward's ink, the ward, the glyph.
    const [ink, ward, glyph] = sprites(pops);
    expect(ink!.width).toBeGreaterThan(ward!.width);
    expect(ink!.tint).toBe(0x1c0d0a);
    expect(ward!.tint).toBe(0xe6eef5);
    expect(glyph!.tint).toBe(0xffffff);
  });
});
