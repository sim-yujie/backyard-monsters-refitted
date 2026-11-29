import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sheetCopies } from "@/game/quality";
import { MONSTER_SPRITES } from "./monsterSpriteData";
import { KORATH_3D_SHEETS } from "./korath3dTrial";
import { frameRect, modernSheet, REPAINTED_SHEETS, sheetStandInUrl, sheetUrl, spriteFor } from "./monsterSprites";

const look = vi.hoisted(() => ({ classic: false }));
vi.mock("@/game/classicLook", () => ({ classicLook: () => look.classic }));

const LEVELS = [1, 2, 3, 4, 5, 6] as const;
const KORATH_FILES = new Set(LEVELS.map((n) => MONSTER_SPRITES[`G4_${n}`]!.file));
const bare = (url: string): string => url.replace(/\?v=.*$/, "");
const at = (search: string): void => {
  vi.stubGlobal("location", { search });
};

afterEach(() => {
  look.classic = false;
  vi.unstubAllGlobals();
});

describe("Korath in 3D (Modern look; ?champ3d=0 for the paintings)", () => {
  it("changes nothing with ?champ3d=0: every sheet keeps its repaint", () => {
    at("?champ3d=0");
    for (const sheet of Object.values(MONSTER_SPRITES)) {
      expect(modernSheet(sheet.file), sheet.key).toBe(REPAINTED_SHEETS[sheet.file]);
    }
    expect(bare(sheetUrl(MONSTER_SPRITES["G4_6"]!))).toMatch(/\/assets\/monsters\/korath_6-repaint(@[\d.]+x)?\.png$/);
  });

  it("draws every Korath level from its 3D sheet on the Modern look, and its 1x copy while loading", () => {
    at("");
    expect(Object.keys(KORATH_3D_SHEETS).sort()).toEqual([...KORATH_FILES].sort());
    for (const n of LEVELS) {
      const korath = MONSTER_SPRITES[`G4_${n}`]!;
      const sheet = new RegExp(`/assets/monsters/korath_${n}-3d(@[\\d.]+x)?\\.png$`);
      expect(bare(sheetUrl(korath)), `level ${n}`).toMatch(sheet);
      expect(bare(sheetUrl(korath.file)), `level ${n}`).toMatch(sheet);
      const standIn = sheetStandInUrl(korath);
      if (standIn !== null) expect(bare(standIn)).toMatch(new RegExp(`/assets/monsters/korath_${n}-3d\\.png$`));
    }
  });

  it("leaves the Classic look alone", () => {
    at("");
    look.classic = true;
    const korath = MONSTER_SPRITES["G4_1"]!;
    expect(modernSheet(korath.file)).toBeUndefined();
    expect(sheetUrl(korath)).toMatch(/\/assets\/monsters\/korath_1\.png$/);
    expect(sheetStandInUrl(korath)).toBeNull();
  });

  it("keeps today's rows, cells, anchor, timing and packing: the same sheet object, no layout of its own", () => {
    const rows = { 1: [8, 9, 0], 2: [8, 9, 0], 3: [9, 9, 0], 4: [10, 10, 0], 5: [10, 10, 10], 6: [10, 10, 10] } as const;
    for (const level of LEVELS) {
      at("?champ3d=0");
      const painted = spriteFor("G4", level)!;
      const paintedCell = frameRect(painted, 15, painted.rows - 1);
      at("");
      const sheet = spriteFor("G4", level)!;
      expect(sheet, `level ${level}`).toBe(painted);
      const [walk, attack, stomp] = rows[level];
      expect(sheet.rows).toBe(walk + attack + stomp);
      expect(sheet.animations.walk).toEqual({ first: 0, count: walk, ticksPerFrame: 8 });
      expect(sheet.animations.attack).toEqual({ first: walk, count: attack, ticksPerFrame: 8 });
      expect(sheet.animations.stomp?.count ?? 0).toBe(stomp);
      expect(sheet.packedColumns).toBe(level >= 5 ? 20 : undefined);
      expect(frameRect(sheet, 15, sheet.rows - 1)).toEqual(paintedCell);
    }
  });

  it("stands in only for sheets that have a repaint, and ships every copy the Quality setting can ask for", () => {
    for (const [original, trial] of Object.entries(KORATH_3D_SHEETS)) {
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
