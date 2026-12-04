import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sheetCopies } from "@/game/quality";
import { MONSTER_SPRITES } from "./monsterSpriteData";
import { GORGO_3D_SHEETS } from "./gorgo3dTrial";
import { anchorOffset, frameRect, modernSheet, REPAINTED_SHEETS, sheetStandInUrl, sheetUrl, spriteFor } from "./monsterSprites";

const look = vi.hoisted(() => ({ classic: false }));
vi.mock("@/game/classicLook", () => ({ classicLook: () => look.classic }));

const LEVELS = [1, 2, 3, 4, 5, 6] as const;
const GORGO_FILES = new Set(LEVELS.map((n) => MONSTER_SPRITES[`G1_${n}`]!.file));
const bare = (url: string): string => url.replace(/\?v=.*$/, "");
const at = (search: string): void => {
  vi.stubGlobal("location", { search });
};

afterEach(() => {
  look.classic = false;
  vi.unstubAllGlobals();
});

describe("Gorgo in 3D (Modern look; ?champ3d=0 for the paintings)", () => {
  it("changes nothing with ?champ3d=0: every sheet keeps its repaint", () => {
    at("?champ3d=0");
    for (const sheet of Object.values(MONSTER_SPRITES)) {
      expect(modernSheet(sheet.file), sheet.key).toBe(REPAINTED_SHEETS[sheet.file]);
    }
    expect(bare(sheetUrl(MONSTER_SPRITES["G1_6"]!))).toMatch(/\/assets\/monsters\/ape_6-repaint(@[\d.]+x)?\.png$/);
  });

  it("draws every Gorgo level from its 3D sheet on the Modern look, and its 1x copy while loading", () => {
    at("");
    expect(Object.keys(GORGO_3D_SHEETS).sort()).toEqual([...GORGO_FILES].sort());
    for (const n of LEVELS) {
      const gorgo = MONSTER_SPRITES[`G1_${n}`]!;
      const sheet = new RegExp(`/assets/monsters/ape_${n}-3d(@[\\d.]+x)?\\.png$`);
      expect(bare(sheetUrl(gorgo)), `level ${n}`).toMatch(sheet);
      expect(sheetUrl(gorgo)).toMatch(/\?v=[0-9a-z]+$/);
      expect(bare(sheetUrl(gorgo.file)), `level ${n}`).toMatch(sheet);
      const standIn = sheetStandInUrl(gorgo);
      if (standIn !== null) expect(standIn).toMatch(new RegExp(`/assets/monsters/ape_${n}-3d\\.png\\?v=[0-9a-z]+$`));
    }
  });

  it("leaves the Classic look alone", () => {
    at("");
    look.classic = true;
    const gorgo = spriteFor("G1", 6)!;
    expect(modernSheet(gorgo.file)).toBeUndefined();
    expect(anchorOffset(gorgo)).toEqual({ x: -46, y: -80 });
    expect(sheetUrl(gorgo)).toMatch(/\/assets\/monsters\/ape_6\.png$/);
    expect(sheetStandInUrl(gorgo)).toBeNull();
  });

  it("keeps the painting's cells and timing and offsets the enlarged 3D level 6 render", () => {
    for (const level of LEVELS) {
      at("?champ3d=0");
      const painted = spriteFor("G1", level)!;
      const paintedCell = frameRect(painted, 15, painted.rows - 1);
      at("");
      const sheet = spriteFor("G1", level)!;
      expect(anchorOffset(sheet), `level ${level}`).toEqual({
        x: -painted.anchorX - (level === 6 ? 7 : 0),
        y: -painted.anchorY + (level === 6 ? 1 : 0),
      });
      const attack = level >= 4 ? 8 : 7;
      expect(sheet.rows).toBe(1 + 7 + attack);
      expect(sheet.animations.idle).toEqual({ first: 0, count: 1, ticksPerFrame: 8 });
      expect(sheet.animations.walk).toEqual({ first: 1, count: 7, ticksPerFrame: 8 });
      expect(sheet.animations.attack).toEqual({ first: 8, count: attack, ticksPerFrame: 8 });
      expect(sheet.packedColumns).toBeUndefined();
      expect(frameRect(sheet, 15, sheet.rows - 1)).toEqual(paintedCell);
    }
  });

  it("stands in only for sheets that have a repaint, and ships every copy the Quality setting can ask for", () => {
    for (const [original, trial] of Object.entries(GORGO_3D_SHEETS)) {
      expect(REPAINTED_SHEETS[original], original).toBeDefined();
      expect(trial.replace("-3d", "-repaint")).toBe(REPAINTED_SHEETS[original]);
      const copies = sheetCopies(trial)!;
      const repaint = sheetCopies(REPAINTED_SHEETS[original]!)!;
      expect(copies.medium.replace("-3d", "-repaint")).toBe(repaint.medium);
      expect(copies.low.replace("-3d", "-repaint")).toBe(repaint.low);
      for (const file of [trial, copies.medium, copies.low]) {
        expect(existsSync(resolve(__dirname, "../../../../server/public/assets", file)), file).toBe(true);
      }
    }
  });
});
