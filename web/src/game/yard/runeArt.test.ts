import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setClassicLook } from "@/game/classicLook";
import { RUNE_FILL, RUNE_MAX_REACH, RUNE_REACH, runeArtFor, runePulse } from "./runeArt";

const ASSETS = resolve(__dirname, "../../../../server/public");

/** Under Hall, Resource Pod, Sharpshooter, Quake, Blast, Magma. */
const TYPES = [14, 6, 21, 129, 130, 132];

/** A tower's footprint box: 70 yard units make a diamond 140 world px wide. */
const TOWER_BOX = 140;

/** A WebP's width and height, from whichever header it has (lossy, lossless or extended). */
const webpSize = (file: string): [number, number] => {
  const bytes = readFileSync(file);
  const chunk = bytes.toString("latin1", 12, 16);
  if (chunk === "VP8X")
    return [bytes.readUIntLE(24, 3) + 1, bytes.readUIntLE(27, 3) + 1];
  if (chunk === "VP8 ")
    return [bytes.readUInt16LE(26) & 0x3fff, bytes.readUInt16LE(28) & 0x3fff];
  expect(chunk, file).toBe("VP8L");
  const bits = bytes.readUInt32LE(21);
  return [(bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1];
};

describe("runeArtFor", () => {
  afterAll(() => setClassicLook(false));

  it("draws a ring only on the Inferno yard: elsewhere `fort` is Fortify", () => {
    expect(runeArtFor(21, 2, "inferno", TOWER_BOX)).not.toBeNull();
    expect(runeArtFor(21, 2, "main", TOWER_BOX)).toBeNull();
    expect(runeArtFor(21, 2, "outpost", TOWER_BOX)).toBeNull();
    expect(runeArtFor(21, 2, undefined, TOWER_BOX)).toBeNull();
  });

  it("draws nothing at rune 0 or for a type that never takes a rune", () => {
    for (const type of TYPES)
      expect(runeArtFor(type, 0, "inferno", TOWER_BOX)).toBeNull();
    expect(runeArtFor(17, 3, "inferno", TOWER_BOX)).toBeNull(); // a wall block
    expect(runeArtFor(15, 3, "inferno", TOWER_BOX)).toBeNull(); // housing
  });

  it("shows rune N's own picture, the one with N marks lit; above 4 reads as 4", () => {
    setClassicLook(false);
    for (let level = 1; level <= 4; level++) {
      expect(runeArtFor(21, level, "inferno", TOWER_BOX)?.url).toBe(
        `/assets/buildings/brimstonerunes/sigil${level}-s.modern.v2@2x.webp`,
      );
    }
    expect(runeArtFor(130, 9, "inferno", TOWER_BOX)?.url).toContain(
      "sigil4-s.",
    );
  });

  it("gives the Under Hall the big picture and the rest the small one", () => {
    setClassicLook(false);
    expect(runeArtFor(14, 1, "inferno", 320)?.url).toContain("sigil1-l.");
    for (const type of [6, 21, 129, 130, 132])
      expect(runeArtFor(type, 1, "inferno", TOWER_BOX)?.url).toContain(
        "sigil1-s.",
      );
  });

  it("follows the look: Classic's own painting with Classic", () => {
    setClassicLook(true);
    expect(runeArtFor(21, 3, "inferno", TOWER_BOX)?.url).toBe(
      "/assets/buildings/brimstonerunes/sigil3-s.classic.v2@2x.webp",
    );
    expect(runeArtFor(14, 4, "inferno", 320)?.url).toBe(
      "/assets/buildings/brimstonerunes/sigil4-l.classic.v2@2x.webp",
    );
    setClassicLook(false);
  });

  it("sizes the ring inside the footprint and grows it a little each level", () => {
    const widths = [1, 2, 3, 4].map(
      (level) => runeArtFor(21, level, "inferno", TOWER_BOX)!.width,
    );
    for (let i = 1; i < 4; i++)
      expect(widths[i]).toBeGreaterThan(widths[i - 1]!);
    // The ring's own edge (not the picture's) stays inside the footprint
    // diamond at every level, so two neighbours' rings never overlap; rune 4
    // nearly fills it.
    expect(widths[0]! * RUNE_FILL).toBeCloseTo(TOWER_BOX * RUNE_REACH[0]!);
    for (const width of widths)
      expect(width * RUNE_FILL).toBeLessThanOrEqual(TOWER_BOX * RUNE_MAX_REACH);
    expect(widths[3]! * RUNE_FILL).toBeGreaterThan(TOWER_BOX * 0.95 * RUNE_MAX_REACH);
    const hall = runeArtFor(14, 2, "inferno", 320)!;
    expect(
      hall.width / runeArtFor(21, 2, "inferno", TOWER_BOX)!.width,
    ).toBeCloseTo(320 / TOWER_BOX);
    expect(hall.height).toBe(hall.width / 2);
  });

  it("breathes gently between 0.88 and 1", () => {
    for (let t = 0; t < 6; t += 0.1) {
      expect(runePulse(t)).toBeGreaterThanOrEqual(0.88 - 1e-9);
      expect(runePulse(t)).toBeLessThanOrEqual(1 + 1e-9);
    }
  });
});

describe("the rune pictures on disk", () => {
  beforeAll(() => setClassicLook(false));

  it("every picture runeArtFor names exists, twice as wide as tall, even sizes, big enough for 2x", () => {
    for (const classic of [false, true]) {
      setClassicLook(classic);
      for (const type of TYPES) {
        const box = type === 14 ? 320 : TOWER_BOX * (type === 6 ? 80 / 70 : 1);
        for (let level = 1; level <= 4; level++) {
          const art = runeArtFor(type, level, "inferno", box)!;
          const file = resolve(ASSETS, art.url.slice(1));
          expect(existsSync(file), art.url).toBe(true);
          const [width, height] = webpSize(file);
          expect(width, art.url).toBe(height * 2);
          expect(width % 2, art.url).toBe(0);
          // Drawn at most at half its pixels at rune 4, so it stays sharp on a 2x screen.
          expect(width, art.url).toBeGreaterThanOrEqual(
            Math.floor(art.width * 2 * 0.99),
          );
        }
      }
    }
  });
});
