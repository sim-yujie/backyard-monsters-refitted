import { closeSync, existsSync, openSync, readSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sheetCopies } from "@/game/quality";
import { MONSTER_SPRITES } from "./monsterSpriteData";
import { KRALLEN_3D_LEVELS, KRALLEN_3D_SHEETS, KRALLEN_3D_SPRITES } from "./krallen3dTrial";
import { krallenLook, modernSheet, REPAINTED_SHEETS, sheetStandInUrl, sheetUrl, spriteFor } from "./monsterSprites";

const look = vi.hoisted(() => ({ classic: false }));
vi.mock("@/game/classicLook", () => ({ classicLook: () => look.classic }));

const LOOKS = [1, 2, 3] as const;
const FLASH_FILES = new Set(LOOKS.map((n) => MONSTER_SPRITES[`G5_${n}`]!.file));
const ASSETS = resolve(__dirname, "../../../../server/public/assets");
const bare = (url: string): string => url.replace(/\?v=.*$/, "");
const at = (search: string): void => {
  vi.stubGlobal("location", { search });
};

/** A PNG's pixel size from its IHDR header; the sheets are megabytes each. */
const pngSize = (file: string): { width: number; height: number } => {
  const head = Buffer.alloc(24);
  const handle = openSync(`${ASSETS}/${file}`, "r");
  try {
    readSync(handle, head, 0, 24, 0);
  } finally {
    closeSync(handle);
  }
  return { width: head.readUInt32BE(16), height: head.readUInt32BE(20) };
};

afterEach(() => {
  look.classic = false;
  vi.unstubAllGlobals();
});

describe("Krallen in 3D, one sheet a level (Modern look; ?champ3d=0 for the paintings)", () => {
  it("changes nothing with ?champ3d=0: every Flash sheet keeps its repaint and its three looks", () => {
    at("?champ3d=0");
    for (const sheet of Object.values(MONSTER_SPRITES)) {
      expect(modernSheet(sheet.file), sheet.key).toBe(REPAINTED_SHEETS[sheet.file]);
    }
    expect([1, 2, 3, 4, 5].map((level) => spriteFor("G5", level)!.key)).toEqual(["G5_1", "G5_1", "G5_2", "G5_2", "G5_3"]);
    expect(bare(sheetUrl(MONSTER_SPRITES["G5_3"]!))).toMatch(/\/assets\/monsters\/krallen_3_rev_65-repaint(@\dx)?\.png$/);
  });

  it("draws each of Krallen's five levels from its own 3D sheet, and its 1x copy while loading", () => {
    at("");
    for (const level of KRALLEN_3D_LEVELS) {
      const krallen = spriteFor("G5", level)!;
      expect(krallen.key, `level ${level}`).toBe(`G5_3D_${level}`);
      const sheet = new RegExp(`/assets/monsters/krallen_${level}-3d(@\\dx)?\\.png$`);
      expect(bare(sheetUrl(krallen)), `level ${level}`).toMatch(sheet);
      expect(bare(sheetUrl(krallen.file)), `level ${level}`).toMatch(sheet);
      const standIn = sheetStandInUrl(krallen);
      if (standIn !== null) expect(bare(standIn)).toMatch(new RegExp(`/assets/monsters/krallen_${level}-3d\\.png$`));
    }
    // A level off the ends falls on the nearest sheet rather than nothing.
    expect(spriteFor("G5", 0)!.key).toBe("G5_3D_1");
    expect(spriteFor("G5", 9)!.key).toBe("G5_3D_5");
  });

  it("leaves the Classic look alone: the three Flash sheets, by look, unversioned", () => {
    at("");
    look.classic = true;
    expect([1, 2, 3, 4, 5].map((level) => spriteFor("G5", level)!.key)).toEqual(["G5_1", "G5_1", "G5_2", "G5_2", "G5_3"]);
    expect([1, 2, 3, 4, 5].map(krallenLook)).toEqual([1, 1, 2, 2, 3]);
    for (const n of LOOKS) {
      const krallen = MONSTER_SPRITES[`G5_${n}`]!;
      expect(modernSheet(krallen.file)).toBeUndefined();
      expect(sheetUrl(krallen)).toBe(`/assets/monsters/krallen_${n}_rev_65.png`);
      expect(sheetStandInUrl(krallen)).toBeNull();
      // The Flash rows themselves are untouched: cells, anchors and timing as generated.
      expect(krallen.rows).toBe(16);
      expect(krallen.animations.walk).toEqual({ first: 0, count: 10, ticksPerFrame: 8 });
      expect(krallen.animations.attack).toEqual({ first: 10, count: 6, ticksPerFrame: 8 });
    }
    expect([...FLASH_FILES].sort()).toEqual([1, 2, 3].map((n) => `monsters/krallen_${n}_rev_65.png`));
    // The 3D sheets are their own files: no Flash sheet maps to one.
    for (const file of FLASH_FILES) expect(KRALLEN_3D_SHEETS[file]).toBeUndefined();
  });

  it("carries each level's own cell, anchor and walk rate, with the attack left at 8", () => {
    const want = [
      { level: 1, frameWidth: 92, frameHeight: 70, anchorX: 46, anchorY: 48, walk: 4 },
      { level: 2, frameWidth: 108, frameHeight: 84, anchorX: 54, anchorY: 60, walk: 5 },
      { level: 3, frameWidth: 116, frameHeight: 94, anchorX: 58, anchorY: 66, walk: 5 },
      { level: 4, frameWidth: 134, frameHeight: 108, anchorX: 67, anchorY: 77, walk: 6 },
      { level: 5, frameWidth: 164, frameHeight: 126, anchorX: 82, anchorY: 93, walk: 6 },
    ];
    at("");
    for (const { level, frameWidth, frameHeight, anchorX, anchorY, walk } of want) {
      const sheet = spriteFor("G5", level)!;
      expect(sheet, `level ${level}`).toMatchObject({
        family: "G5",
        frameWidth,
        frameHeight,
        anchorX,
        anchorY,
        columns: 16,
        rows: 16,
        directions: 16,
        directionOffset: 45,
        movement: "ground",
        shadow: null,
      });
      // 16 headings across, 16 rows down, at 1x.
      expect([sheet.width, sheet.height], `level ${level}`).toEqual([frameWidth * 16, frameHeight * 16]);
      expect(sheet.animations.walk, `level ${level}`).toEqual({ first: 0, count: 10, ticksPerFrame: walk });
      expect(sheet.animations.idle, `level ${level}`).toEqual(sheet.animations.walk);
      // The paws slide unless the walk follows the level's stride, but the swing does not change.
      expect(sheet.animations.attack, `level ${level}`).toEqual({ first: 10, count: 6, ticksPerFrame: 8 });
      // No repaint layout of its own: the row above is the whole truth.
      expect(sheet).toBe(KRALLEN_3D_SPRITES[level]);
    }
  });

  it("ships every copy the Quality setting can ask for, each the sheet's size times its scale", () => {
    for (const level of KRALLEN_3D_LEVELS) {
      const row = KRALLEN_3D_SPRITES[level]!;
      const top = KRALLEN_3D_SHEETS[row.file]!;
      const copies = sheetCopies(top)!;
      expect(copies.low).toBe(row.file);
      for (const [file, scale] of [
        [top, 4],
        [copies.medium, 2],
        [copies.low, 1],
      ] as const) {
        expect(existsSync(`${ASSETS}/${file}`), file).toBe(true);
        expect(pngSize(file), file).toEqual({ width: row.width * scale, height: row.height * scale });
      }
    }
  });

  it("has dropped the old look-named 3D sheets, which nothing asks for any more", () => {
    for (const n of LOOKS) {
      for (const copy of ["", "@2x", "@4x"]) {
        expect(existsSync(`${ASSETS}/monsters/krallen_${n}_rev_65-3d${copy}.png`), `look ${n}${copy}`).toBe(false);
      }
    }
  });
});
