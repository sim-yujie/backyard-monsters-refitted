import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sheetCopies, sheetResolution } from "@/game/quality";
import { MONSTER_SPRITES } from "./monsterSpriteData";
import { DRULL_3D_LAYOUTS, DRULL_3D_SHEETS } from "./drull3dTrial";
import {
  attackRow,
  frameRect,
  frameRow,
  modernSheet,
  REPAINTED_SHEETS,
  sheetStandInUrl,
  sheetUrl,
  spriteFor,
} from "./monsterSprites";

const look = vi.hoisted(() => ({ classic: false }));
vi.mock("@/game/classicLook", () => ({ classicLook: () => look.classic }));

const LEVELS = [1, 2, 3, 4, 5, 6] as const;
const table = (level: number) => MONSTER_SPRITES[`G2_${level}`]!;
const bare = (url: string): string => url.replace(/\?v=.*$/, "");
const at = (search: string): void => {
  vi.stubGlobal("location", { search });
};

afterEach(() => {
  look.classic = false;
  vi.unstubAllGlobals();
});

describe("Drull in 3D (Modern look; ?champ3d=0 for the paintings)", () => {
  it("changes nothing with ?champ3d=0: every sheet keeps its repaint and its layout", () => {
    at("?champ3d=0");
    for (const sheet of Object.values(MONSTER_SPRITES)) {
      expect(modernSheet(sheet.file), sheet.key).toBe(REPAINTED_SHEETS[sheet.file]);
    }
    for (const level of LEVELS) {
      expect(bare(sheetUrl(table(level)))).toMatch(new RegExp(`/assets/monsters/dragon_${level}-repaint(@\\dx)?\\.png$`));
      expect(spriteFor("G2", level)).toBe(table(level));
    }
  });

  it("draws all six Drull levels from their 3D sheets on the Modern look, and the 1x copy while loading", () => {
    at("");
    expect(Object.keys(DRULL_3D_SHEETS)).toEqual(LEVELS.map((level) => `monsters/dragon_${level}.png`));
    for (const level of LEVELS) {
      const sheet = table(level);
      expect(bare(sheetUrl(sheet)), sheet.key).toMatch(new RegExp(`/assets/monsters/dragon_${level}-3d(@\\dx)?\\.png$`));
      expect(bare(sheetUrl(sheet.file)), sheet.key).toMatch(new RegExp(`/assets/monsters/dragon_${level}-3d(@\\dx)?\\.png$`));
      const standIn = sheetStandInUrl(sheet);
      if (standIn !== null) expect(bare(standIn)).toMatch(new RegExp(`/assets/monsters/dragon_${level}-3d\\.png$`));
    }
  });

  it("leaves the Classic look alone", () => {
    at("");
    look.classic = true;
    for (const level of LEVELS) {
      const sheet = table(level);
      expect(modernSheet(sheet.file)).toBeUndefined();
      expect(sheetUrl(sheet)).toMatch(new RegExp(`/assets/monsters/dragon_${level}\\.png$`));
      expect(sheetStandInUrl(sheet)).toBeNull();
      expect(spriteFor("G2", level)).toBe(sheet);
    }
  });

  it("keeps today's cells, anchors, rows, cycles and timing at every level", () => {
    for (const level of LEVELS) {
      at("?champ3d=0");
      const today = spriteFor("G2", level)!;
      at("");
      const trial = spriteFor("G2", level)!;
      expect(spriteFor("G2", level), `level ${level}`).toBe(trial);
      expect([trial.frameWidth, trial.frameHeight, trial.anchorX, trial.anchorY, trial.rows]).toEqual([
        today.frameWidth,
        today.frameHeight,
        today.anchorX,
        today.anchorY,
        today.rows,
      ]);
      expect(trial.animations).toEqual(today.animations);
      expect(trial.strikeFrame).toBeUndefined();
      for (let age = 0; age < 150; age++) {
        expect(frameRow(trial, "walk", age)).toBe(frameRow(today, "walk", age));
        expect(attackRow(trial, undefined, age)).toBe(attackRow(today, undefined, age));
        expect(attackRow(trial, age % 40, age)).toBe(attackRow(today, age % 40, age));
      }
    }
  });

  it("packs only levels 4 and 6, every heading and frame in its own cell inside the sheet", () => {
    at("");
    expect(Object.keys(DRULL_3D_LAYOUTS)).toEqual(["monsters/dragon_4.png", "monsters/dragon_6.png"]);
    for (const level of LEVELS) {
      const sheet = spriteFor("G2", level)!;
      const packed = level === 4 || level === 6;
      expect(sheet.packedColumns, `level ${level}`).toBe(packed ? 15 : undefined);
      const seen = new Set<string>();
      for (let row = 0; row < sheet.rows; row++) {
        for (let column = 0; column < sheet.directions; column++) {
          const cell = frameRect(sheet, column, row);
          expect(cell.x + cell.width).toBeLessThanOrEqual(sheet.width);
          expect(cell.y + cell.height).toBeLessThanOrEqual(sheet.height);
          seen.add(`${cell.x},${cell.y}`);
        }
      }
      expect(seen.size).toBe(sheet.rows * sheet.directions);
      if (!packed) expect([sheet.width, sheet.height]).toEqual([table(level).width, table(level).height]);
    }
  });

  it("stays within what graphics cards hold: no side of the top copy passes 8192 px", () => {
    at("");
    for (const level of LEVELS) {
      const sheet = spriteFor("G2", level)!;
      const scale = sheetResolution(DRULL_3D_SHEETS[sheet.file]!);
      expect(Math.max(sheet.width, sheet.height) * scale, `level ${level}`).toBeLessThanOrEqual(8192);
    }
  });

  it("stands in only for sheets that have a repaint, and ships every copy the Quality setting can ask for", () => {
    for (const [original, trial] of Object.entries(DRULL_3D_SHEETS)) {
      expect(REPAINTED_SHEETS[original], original).toBeDefined();
      const copies = sheetCopies(trial)!;
      for (const file of [trial, copies.medium, copies.low]) {
        expect(existsSync(resolve(__dirname, "../../../../server/public/assets", file)), file).toBe(true);
      }
    }
  });
});
