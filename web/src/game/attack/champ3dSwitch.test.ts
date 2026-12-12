import { closeSync, openSync, readSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sheetCopies, SMALL_DEVICE_1X_SHEETS } from "@/game/quality";
import { champ3dOn } from "./champ3dSwitch";
import { DRULL_3D_SHEETS } from "./drull3dTrial";
import { FOMOR_3D_SHEETS } from "./fomor3dTrial";
import { GORGO_3D_SHEETS } from "./gorgo3dTrial";
import { KORATH_3D_SHEETS } from "./korath3dTrial";
import { KRALLEN_3D_SHEETS } from "./krallen3dTrial";
import { KRAMPUS_3D_SHEETS } from "./krampus3dTrial";
import { KRAMPUS_SPRITES } from "./krampusSprites";
import { MONSTER_SPRITES } from "./monsterSpriteData";
import { modernSheet, REPAINTED_SHEETS, sheetStandInUrl, sheetUrl, spriteFor } from "./monsterSprites";

const look = vi.hoisted(() => ({ classic: false }));
vi.mock("@/game/classicLook", () => ({ classicLook: () => look.classic }));

const RENDERS: Readonly<Record<string, string>> = {
  ...GORGO_3D_SHEETS,
  ...FOMOR_3D_SHEETS,
  ...KORATH_3D_SHEETS,
  ...KRALLEN_3D_SHEETS,
  ...DRULL_3D_SHEETS,
  ...KRAMPUS_3D_SHEETS,
};
const ALL_SHEETS = [...Object.values(MONSTER_SPRITES), ...Object.values(KRAMPUS_SPRITES)];
const at = (search: string): void => {
  vi.stubGlobal("location", { search });
};

afterEach(() => {
  look.classic = false;
  vi.unstubAllGlobals();
});

describe("the 3D champions' switch (?champ3d=0)", () => {
  it("is on unless the address says champ3d=0", () => {
    expect(champ3dOn("")).toBe(true);
    expect(champ3dOn("?x=2")).toBe(true);
    expect(champ3dOn("?champ3d=1")).toBe(true);
    expect(champ3dOn("?champ3d")).toBe(true);
    expect(champ3dOn("?champ3d=0")).toBe(false);
    expect(champ3dOn("?x=2&champ3d=0")).toBe(false);
    at("?champ3d=0");
    expect(champ3dOn()).toBe(false);
    at("");
    expect(champ3dOn()).toBe(true);
  });

  it("draws exactly the six approved champions in 3D: 35 sheets, each in place of a painting", () => {
    expect(Object.keys(RENDERS).sort()).toEqual(
      [
        ...[1, 2, 3, 4, 5, 6].flatMap((n) => [`monsters/ape_${n}.png`, `monsters/fly_${n}.png`, `monsters/korath_${n}.png`, `monsters/dragon_${n}.png`]),
        // Krallen is the one champion rendered per level rather than per Flash
        // look, so her five sheets stand on their own files (`krallen3dTrial.ts`).
        ...[1, 2, 3, 4, 5].map((n) => `monsters/krallen_${n}-3d.png`),
        ...[1, 2, 3, 4, 5, 6].map((n) => `monsters/krampus_${n}.png`),
      ].sort(),
    );
    for (const [original, render] of Object.entries(RENDERS)) {
      if (!(original in KRALLEN_3D_SHEETS)) expect(REPAINTED_SHEETS[original], original).toBeDefined();
      // Krampus's sheets are named after neon, who rebuilt his model (`krampus3dTrial.ts`).
      expect(render, original).toMatch(/-(3d|neon)@[\d.]+x\.png$/);
    }
  });

  it("leaves every other sheet with its painting: every monster", () => {
    at("");
    for (const sheet of ALL_SHEETS) {
      expect(modernSheet(sheet.file), sheet.key).toBe(RENDERS[sheet.file] ?? REPAINTED_SHEETS[sheet.file]);
    }
    for (const level of [1, 2, 3, 4, 5, 6]) {
      expect(sheetUrl(spriteFor("G1", level)!), `Gorgo ${level}`).toContain(`ape_${level}-3d`);
      expect(sheetUrl(spriteFor("G6", level)!), `Krampus ${level}`).toContain(`krampus_${level}-neon`);
    }
  });

  it("with ?champ3d=0 draws every sheet as before the 3D champions: its painting, with the painting's layout", () => {
    at("?champ3d=0");
    for (const sheet of ALL_SHEETS) {
      expect(modernSheet(sheet.file), sheet.key).toBe(REPAINTED_SHEETS[sheet.file]);
      expect(modernSheet(sheet.file, "?champ3d=0"), sheet.key).toBe(REPAINTED_SHEETS[sheet.file]);
      expect(sheetUrl(sheet), sheet.key).not.toMatch(/-(3d|neon)/);
      expect(sheetStandInUrl(sheet) ?? "", sheet.key).not.toMatch(/-(3d|neon)/);
    }
  });

  it("never draws a 3D sheet on the Classic look, whatever the address says", () => {
    look.classic = true;
    for (const search of ["", "?champ3d=1", "?champ3d=0"]) {
      at(search);
      for (const sheet of ALL_SHEETS) {
        expect(modernSheet(sheet.file), sheet.key).toBeUndefined();
        expect(sheetUrl(sheet), sheet.key).toMatch(new RegExp(`/assets/${sheet.file.replace(".", "\\.")}$`));
        expect(sheetStandInUrl(sheet), sheet.key).toBeNull();
      }
      for (const family of ["G1", "G2", "G3", "G4", "G5"]) {
        for (const level of [1, 2, 3, 4, 5, 6]) {
          const sheet = spriteFor(family, level)!;
          expect(MONSTER_SPRITES[sheet.key], sheet.key).toBe(sheet);
        }
      }
    }
  });

  it("treats a 3D sheet on a phone as its painting, unless it is clearly heavier: the painting is on the 1x list, or the 3D @2x has over 1.25x its pixels and more than the painted Fomor 6's", () => {
    const assets = fileURLToPath(new URL("../../../../server/public/assets/", import.meta.url));
    const pixels = (file: string): number => {
      // Only the PNG header: the sheets are megabytes each.
      const head = Buffer.alloc(24);
      const handle = openSync(`${assets}${file}`, "r");
      readSync(handle, head, 0, 24, 0);
      closeSync(handle);
      return head.readUInt32BE(16) * head.readUInt32BE(20);
    };
    /** The copy a phone draws unless the sheet is on the list: `@2x`, or `@1.5x` under a `@2x` top copy. */
    const phoneCopy = (file: string): string => sheetCopies(file)!.medium;
    const limit = 3968 * 1470; // the painted Fomor 6 @2x, the lightest painting on the list
    const listed: string[] = [];
    for (const [original, render] of Object.entries(RENDERS)) {
      // Krallen's five level sheets have no painted twin to weigh against; the
      // owner has not put them on the list, so they are left off it (see
      // `krallen3dTrial.ts`).
      if (original in KRALLEN_3D_SHEETS) {
        expect(SMALL_DEVICE_1X_SHEETS.has(render), render).toBe(false);
        continue;
      }
      const painting = REPAINTED_SHEETS[original]!;
      const twinListed = SMALL_DEVICE_1X_SHEETS.has(painting);
      const mine = pixels(phoneCopy(render));
      const heavier = mine > 1.25 * pixels(phoneCopy(painting)) && mine > limit;
      expect(SMALL_DEVICE_1X_SHEETS.has(render), render).toBe(twinListed || heavier);
      if (twinListed || heavier) listed.push(render);
    }
    expect(listed.sort()).toEqual(
      [
        ...["ape_3", "fly_3", "fly_4", "fly_5", "fly_6", "korath_2", "korath_3", "dragon_3"].map((name) => `monsters/${name}-3d@4x.png`),
        // Krampus 4-6: the 8 added idle rows make the 3D sheet a third bigger than the painting.
        ...[4, 5, 6].map((n) => `monsters/krampus_${n}-neon@2x.png`),
      ].sort(),
    );
    expect([...SMALL_DEVICE_1X_SHEETS].filter((file) => /-(3d|neon)@/.test(file)).sort()).toEqual(listed);
  });
});
