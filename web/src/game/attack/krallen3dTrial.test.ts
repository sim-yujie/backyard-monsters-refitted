import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sheetCopies } from "@/game/quality";
import { MONSTER_SPRITES } from "./monsterSpriteData";
import { KRALLEN_3D_SHEETS } from "./krallen3dTrial";
import { modernSheet, REPAINTED_SHEETS, sheetStandInUrl, sheetUrl, spriteFor } from "./monsterSprites";

const look = vi.hoisted(() => ({ classic: false }));
vi.mock("@/game/classicLook", () => ({ classicLook: () => look.classic }));

const LOOKS = [1, 2, 3] as const;
const KRALLEN_FILES = new Set(LOOKS.map((n) => MONSTER_SPRITES[`G5_${n}`]!.file));
const bare = (url: string): string => url.replace(/\?v=.*$/, "");
const at = (search: string): void => {
  vi.stubGlobal("location", { search });
};

afterEach(() => {
  look.classic = false;
  vi.unstubAllGlobals();
});

describe("Krallen in 3D (Modern look; ?champ3d=0 for the paintings)", () => {
  it("changes nothing with ?champ3d=0: every sheet keeps its repaint", () => {
    at("?champ3d=0");
    for (const sheet of Object.values(MONSTER_SPRITES)) {
      expect(modernSheet(sheet.file), sheet.key).toBe(REPAINTED_SHEETS[sheet.file]);
    }
    expect(bare(sheetUrl(MONSTER_SPRITES["G5_3"]!))).toMatch(/\/assets\/monsters\/krallen_3_rev_65-repaint(@\dx)?\.png$/);
  });

  it("draws every Krallen look from its 3D sheet on the Modern look, and its 1x copy while loading", () => {
    at("");
    expect(Object.keys(KRALLEN_3D_SHEETS).sort()).toEqual([...KRALLEN_FILES].sort());
    for (const n of LOOKS) {
      const krallen = MONSTER_SPRITES[`G5_${n}`]!;
      const sheet = new RegExp(`/assets/monsters/krallen_${n}_rev_65-3d(@\\dx)?\\.png$`);
      expect(bare(sheetUrl(krallen)), `look ${n}`).toMatch(sheet);
      expect(bare(sheetUrl(krallen.file)), `look ${n}`).toMatch(sheet);
      const standIn = sheetStandInUrl(krallen);
      if (standIn !== null) expect(bare(standIn)).toMatch(new RegExp(`/assets/monsters/krallen_${n}_rev_65-3d\\.png$`));
    }
  });

  it("leaves the Classic look alone", () => {
    at("");
    look.classic = true;
    const krallen = MONSTER_SPRITES["G5_1"]!;
    expect(modernSheet(krallen.file)).toBeUndefined();
    expect(sheetUrl(krallen)).toMatch(/\/assets\/monsters\/krallen_1_rev_65\.png$/);
    expect(sheetStandInUrl(krallen)).toBeNull();
  });

  it("keeps today's rows, cells, anchor and timing: 10 run frames and 6 attack frames, no layout of its own", () => {
    for (const level of [1, 3, 5]) {
      at("?champ3d=0");
      const painted = spriteFor("G5", level)!;
      at("");
      const sheet = spriteFor("G5", level)!;
      expect(sheet, `level ${level}`).toBe(painted);
      expect(sheet.rows).toBe(16);
      expect(sheet.animations.walk).toEqual({ first: 0, count: 10, ticksPerFrame: 8 });
      expect(sheet.animations.attack).toEqual({ first: 10, count: 6, ticksPerFrame: 8 });
    }
  });

  it("stands in only for sheets that have a repaint, and ships every copy the Quality setting can ask for", () => {
    for (const [original, trial] of Object.entries(KRALLEN_3D_SHEETS)) {
      expect(REPAINTED_SHEETS[original], original).toBeDefined();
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
