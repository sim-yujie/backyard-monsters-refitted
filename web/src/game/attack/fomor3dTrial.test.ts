import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sheetCopies } from "@/game/quality";
import { MONSTER_SPRITES } from "./monsterSpriteData";
import { FOMOR_3D_LAYOUTS, FOMOR_3D_SHEETS } from "./fomor3dTrial";
import { attackRow, frameRow, modernSheet, REPAINTED_SHEETS, sheetStandInUrl, sheetUrl, spriteFor } from "./monsterSprites";

const look = vi.hoisted(() => ({ classic: false }));
vi.mock("@/game/classicLook", () => ({ classicLook: () => look.classic }));

const LEVELS = [1, 2, 3, 4, 5, 6] as const;
const FOMOR_FILES = new Set(LEVELS.map((level) => MONSTER_SPRITES[`G3_${level}`]!.file));
const bare = (url: string): string => url.replace(/\?v=.*$/, "");
const at = (search: string): void => {
  vi.stubGlobal("location", { search });
};

afterEach(() => {
  look.classic = false;
  vi.unstubAllGlobals();
});

describe("Fomor in 3D (Modern look; ?champ3d=0 for the paintings)", () => {
  it("changes nothing with ?champ3d=0: every sheet keeps its repaint", () => {
    at("?champ3d=0");
    for (const sheet of Object.values(MONSTER_SPRITES)) {
      expect(modernSheet(sheet.file), sheet.key).toBe(REPAINTED_SHEETS[sheet.file]);
    }
    expect(bare(sheetUrl(MONSTER_SPRITES["G3_6"]!))).toMatch(/\/assets\/monsters\/fly_6-repaint(@\dx)?\.png$/);
  });

  it("draws every Fomor level from its 3D sheet on the Modern look, and its 1x copy while loading", () => {
    at("");
    expect(Object.keys(FOMOR_3D_SHEETS).sort()).toEqual([...FOMOR_FILES].sort());
    for (const level of LEVELS) {
      const fomor = MONSTER_SPRITES[`G3_${level}`]!;
      const sheet = new RegExp(`/assets/monsters/fly_${level}-3d(@\\dx)?\\.png$`);
      expect(bare(sheetUrl(fomor)), `level ${level}`).toMatch(sheet);
      expect(bare(sheetUrl(fomor.file)), `level ${level}`).toMatch(sheet);
      const standIn = sheetStandInUrl(fomor);
      if (standIn !== null) expect(bare(standIn)).toMatch(new RegExp(`/assets/monsters/fly_${level}-3d\\.png$`));
    }
  });

  it("leaves the Classic look alone", () => {
    at("");
    look.classic = true;
    for (const level of LEVELS) {
      const fomor = MONSTER_SPRITES[`G3_${level}`]!;
      expect(modernSheet(fomor.file)).toBeUndefined();
      expect(sheetUrl(fomor)).toMatch(new RegExp(`/assets/monsters/fly_${level}\\.png$`));
      expect(sheetStandInUrl(fomor)).toBeNull();
    }
  });

  it("keeps today's cells, anchor, standing row and walk at every level, and adds an attack row of the same length", () => {
    for (const level of LEVELS) {
      const painted = (at("?champ3d=0"), spriteFor("G3", level)!);
      at("");
      const sheet = spriteFor("G3", level)!;
      const walk = [7, 8, 6, 6, 6, 6][level - 1]!;
      expect(painted.rows, `level ${level}`).toBe(1 + walk);
      expect(painted.animations.attack, `level ${level}`).toBeUndefined();
      expect(sheet.rows, `level ${level}`).toBe(1 + 2 * walk);
      expect(sheet.height, `level ${level}`).toBe(sheet.rows * painted.frameHeight);
      expect(sheet.width, `level ${level}`).toBe(painted.width);
      expect([sheet.frameWidth, sheet.frameHeight, sheet.anchorX, sheet.anchorY], `level ${level}`).toEqual([
        painted.frameWidth,
        painted.frameHeight,
        painted.anchorX,
        painted.anchorY,
      ]);
      expect(sheet.animations.idle, `level ${level}`).toEqual(painted.animations.idle);
      expect(sheet.animations.walk, `level ${level}`).toEqual(painted.animations.walk);
      expect(sheet.animations.attack, `level ${level}`).toEqual({ first: 1 + walk, count: walk, ticksPerFrame: 8 });
      expect(spriteFor("G3", level), `level ${level}`).toBe(sheet);
      // within what graphics cards hold, as far as today's sheet is (fly_5 is 8512 px wide at @4x today)
      expect(sheet.height * 4, `level ${level}`).toBeLessThanOrEqual(8192);
    }
  });

  it("loops the attack row on the clock, as the wing beat loops today: no strike frame, never the standing row", () => {
    for (const level of LEVELS) {
      at("?champ3d=0");
      const today = spriteFor("G3", level)!;
      at("");
      const sheet = spriteFor("G3", level)!;
      const walk = sheet.animations.walk!.count;
      expect(sheet.strikeFrame, `level ${level}`).toBeUndefined();
      for (let age = 0; age < 200; age++) {
        // today: the walk / wing-beat row; 3D: the attack row at the same step of the cycle
        expect(attackRow(today, age, age), `level ${level} tick ${age}`).toBe(frameRow(today, "walk", age));
        for (const swingAge of [undefined, age, 0, 500]) {
          expect(attackRow(sheet, swingAge, age), `level ${level} tick ${age}`).toBe(frameRow(today, "walk", age) + walk);
          expect(attackRow(sheet, swingAge, age, { period: 40 }), `level ${level} tick ${age}`).toBe(frameRow(today, "walk", age) + walk);
        }
        expect(frameRow(sheet, "walk", age), `level ${level} tick ${age}`).toBe(frameRow(today, "walk", age));
      }
    }
  });

  it("gives only Fomor a layout: Gorgo, the painted Fomor and the Classic look keep theirs", () => {
    expect(Object.keys(FOMOR_3D_LAYOUTS).sort()).toEqual([...FOMOR_FILES].sort());
    at("");
    for (const level of LEVELS) expect(spriteFor("G1", level)!.rows).toBe(MONSTER_SPRITES[`G1_${level}`]!.rows);
    look.classic = true;
    for (const level of LEVELS) expect(spriteFor("G3", level)).toBe(MONSTER_SPRITES[`G3_${level}`]);
    look.classic = false;
    at("?champ3d=0");
    for (const level of LEVELS) expect(spriteFor("G3", level)!.rows).toBe(MONSTER_SPRITES[`G3_${level}`]!.rows);
  });

  it("stands in only for sheets that have a repaint, and ships every copy the Quality setting can ask for", () => {
    for (const [original, trial] of Object.entries(FOMOR_3D_SHEETS)) {
      expect(REPAINTED_SHEETS[original], original).toBeDefined();
      const copies = sheetCopies(trial)!;
      for (const file of [trial, copies.medium, copies.low]) {
        expect(existsSync(resolve(__dirname, "../../../../server/public/assets", file)), file).toBe(true);
      }
    }
  });
});
