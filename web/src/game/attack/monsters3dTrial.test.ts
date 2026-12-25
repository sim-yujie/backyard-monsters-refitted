import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setClassicLook } from "@/game/classicLook";
import { setQuality, sheetCopies } from "@/game/quality";
import { MONSTERS_3D, monsters3dOn } from "./monsters3dTrial";
import { MONSTER_SPRITES } from "./monsterSpriteData";
import { REPAINTED_SHEETS, REPAINT_LAYOUTS, modernSheet, spriteFor } from "./monsterSprites";

const ASSETS = fileURLToPath(new URL("../../../../server/public/assets/", import.meta.url));
const at = (search: string): void => {
  vi.stubGlobal("location", { search });
};
/** A PNG's width and height, from its header. */
const pngSize = (file: string): [number, number] => {
  const head = readFileSync(`${ASSETS}${file}`).subarray(16, 24);
  return [head.readUInt32BE(0), head.readUInt32BE(4)];
};
/** The sprite ids of every monster in the table. */
const IDS = Object.keys(MONSTER_SPRITES).filter((id) => MONSTERS_3D[spriteFor(id)?.file ?? ""]);

beforeEach(() => {
  setClassicLook(false);
  setQuality("high");
});

afterEach(() => {
  setClassicLook(false);
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("normal monsters in 3D (a trial: only with ?monsters3d=1)", () => {
  it("is off without the switch, and in a released build even with it", () => {
    expect(monsters3dOn("")).toBe(false);
    expect(monsters3dOn("?monsters3d=0")).toBe(false);
    expect(monsters3dOn("?monsters3d=1")).toBe(true);
    vi.stubEnv("DEV", false);
    expect(monsters3dOn("?monsters3d=1")).toBe(false);
  });

  it("without the switch every monster keeps its painting and layout", () => {
    at("");
    for (const file of Object.keys(MONSTERS_3D)) expect(modernSheet(file)).toBe(REPAINTED_SHEETS[file]);
    for (const id of IDS) expect(spriteFor(id)!.rows).toBe(REPAINT_LAYOUTS[spriteFor(id)!.file]!.rows);
  });

  it("keeps the painting's cell, anchor, walk, attack and blow, and adds eight idle rows", () => {
    at("");
    const painted = IDS.map((id) => spriteFor(id)!);
    at("?monsters3d=1");
    IDS.forEach((id, i) => {
      const was = painted[i]!;
      const now = spriteFor(id)!;
      expect(modernSheet(now.file)).toBe(MONSTERS_3D[now.file]!.sheet);
      for (const field of ["frameWidth", "frameHeight", "anchorX", "anchorY", "directions", "strikeFrame"] as const) {
        expect(now[field], `${id} ${field}`).toBe(was[field]);
      }
      expect(now.animations.walk).toEqual(was.animations.walk);
      expect(now.animations.attack).toEqual(was.animations.attack);
      expect(now.animations.idle).toMatchObject({ first: was.rows, count: 8 });
      expect(now.rows).toBe(was.rows + 8);
    });
  });

  it("never touches the Classic look", () => {
    at("?monsters3d=1");
    setClassicLook(true);
    for (const file of Object.keys(MONSTERS_3D)) expect(modernSheet(file)).toBeUndefined();
  });

  it.each(IDS)("ships %s's sheet and its smaller copies at the layout's size", (id) => {
    at("?monsters3d=1");
    const sheet = spriteFor(id)!;
    const file = MONSTERS_3D[sheet.file]!.sheet;
    const copies = sheetCopies(file)!;
    for (const [name, scale] of [[file, 4], [copies.medium, 2], [copies.low, 1]] as const) {
      expect(existsSync(`${ASSETS}${name}`), name).toBe(true);
      expect(pngSize(name)).toEqual([sheet.width * scale, sheet.height * scale]);
    }
  });

  it.each(["C1", "C4", "C15"])("?monsters3d=lean draws %s from its battle file, as big as the painting", (id) => {
    at("");
    const painted = spriteFor(id)!;
    at("?monsters3d=lean");
    const lean = spriteFor(id)!;
    const file = modernSheet(lean.file)!;
    expect(file).toMatch(/-3d-battle@4x\.png$/);
    expect(lean.rows).toBe(painted.rows);
    const copies = sheetCopies(file)!;
    for (const [name, scale] of [[file, 4], [copies.medium, 2], [copies.low, 1]] as const) {
      expect(pngSize(name)).toEqual([lean.width * scale, lean.height * scale]);
    }
  });
});
