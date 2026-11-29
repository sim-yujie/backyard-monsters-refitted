import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sheetCopies } from "@/game/quality";
import { MONSTER_SPRITES } from "./monsterSpriteData";
import { GORGO_3D_SHEETS } from "./gorgo3dTrial";
import { frameRect, modernSheet, REPAINTED_SHEETS, sheetStandInUrl, sheetUrl, spriteFor } from "./monsterSprites";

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
      expect(bare(sheetUrl(gorgo.file)), `level ${n}`).toMatch(sheet);
      const standIn = sheetStandInUrl(gorgo);
      if (standIn !== null) expect(bare(standIn)).toMatch(new RegExp(`/assets/monsters/ape_${n}-3d\\.png$`));
    }
  });

  it("leaves the Classic look alone", () => {
    at("");
    look.classic = true;
    const gorgo = MONSTER_SPRITES["G1_1"]!;
    expect(modernSheet(gorgo.file)).toBeUndefined();
    expect(sheetUrl(gorgo)).toMatch(/\/assets\/monsters\/ape_1\.png$/);
    expect(sheetStandInUrl(gorgo)).toBeNull();
  });

  it("keeps the painting's rows, cells, anchor and timing: idle, 7 walk and 7 or 8 attack frames, the same sheet object", () => {
    for (const level of LEVELS) {
      at("?champ3d=0");
      const painted = spriteFor("G1", level)!;
      const paintedCell = frameRect(painted, 15, painted.rows - 1);
      at("");
      const sheet = spriteFor("G1", level)!;
      expect(sheet, `level ${level}`).toBe(painted);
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
