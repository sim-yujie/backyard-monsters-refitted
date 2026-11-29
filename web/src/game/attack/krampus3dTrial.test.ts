import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setClassicLook } from "@/game/classicLook";
import { setQuality, sheetCopies } from "@/game/quality";
import { KRAMPUS_3D_SHEETS } from "./krampus3dTrial";
import { KRAMPUS_SPRITES, KRAMPUS_STRIKE_FRAME } from "./krampusSprites";
import { MONSTER_SPRITES } from "./monsterSpriteData";
import {
  REPAINTED_SHEETS,
  applyLayout,
  frameRow,
  modernSheet,
  sheetStandInUrl,
  sheetUrl,
  spriteFor,
} from "./monsterSprites";

const ASSETS = fileURLToPath(new URL("../../../../server/public/assets/", import.meta.url));
const LEVELS = [1, 2, 3, 4, 5, 6] as const;
const bare = (url: string): string => url.replace(/^.*?\/assets\//, "/assets/").split("?")[0] ?? "";
const stubWindow = (): void => {
  const kept = new Map<string, string>();
  vi.stubGlobal("window", {
    localStorage: { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => kept.set(key, value) },
  });
};
const at = (search: string): void => {
  vi.stubGlobal("location", { search });
};
/** A PNG's width and height, from its header. */
const pngSize = (file: string): [number, number] => {
  const head = readFileSync(`${ASSETS}${file}`).subarray(16, 24);
  return [head.readUInt32BE(0), head.readUInt32BE(4)];
};

beforeEach(() => {
  stubWindow();
  setClassicLook(false);
  setQuality("high");
});

afterEach(() => {
  setClassicLook(false);
  vi.unstubAllGlobals();
});

describe("Krampus level 6 in 3D (Modern look; ?champ3d=0 for the painting)", () => {
  it("changes nothing with ?champ3d=0: every sheet keeps its painting", () => {
    at("?champ3d=0");
    for (const sheet of [...Object.values(MONSTER_SPRITES), ...Object.values(KRAMPUS_SPRITES)]) {
      expect(modernSheet(sheet.file), sheet.key).toBe(REPAINTED_SHEETS[sheet.file]);
    }
    for (const level of LEVELS) {
      expect(bare(sheetUrl(spriteFor("G6", level)!))).toBe(`/assets/monsters/krampus_${level}-anim@2x.png`);
    }
  });

  it("draws level 6 from its 3D sheet on the Modern look, and the 1x copy while loading; levels 1-5 keep their paintings", () => {
    at("?krampus=6");
    expect(Object.keys(KRAMPUS_3D_SHEETS)).toEqual(["monsters/krampus_6.png"]);
    for (const level of LEVELS) {
      const sheet = spriteFor("G6", level)!;
      const kind = level === 6 ? "3d" : "anim";
      expect(bare(sheetUrl(sheet))).toBe(`/assets/monsters/krampus_${level}-${kind}@2x.png`);
      expect(bare(sheetStandInUrl(sheet) ?? "")).toBe(`/assets/monsters/krampus_${level}-${kind}.png`);
    }
  });

  it("follows the Quality setting like the painting", () => {
    at("");
    setQuality("medium");
    expect(bare(sheetUrl(spriteFor("G6", 6)!))).toBe("/assets/monsters/krampus_6-3d@1.5x.png");
    setQuality("low");
    expect(bare(sheetUrl(spriteFor("G6", 6)!))).toBe("/assets/monsters/krampus_6-3d.png");
  });

  it("leaves the Classic look alone", () => {
    at("");
    setClassicLook(true);
    for (const level of LEVELS) {
      const sheet = spriteFor("G6", level)!;
      expect(bare(sheetUrl(sheet))).toBe(`/assets/monsters/krampus_${level}.png`);
      expect(sheetStandInUrl(sheet)).toBeNull();
    }
  });

  it("keeps today's grid, cell, anchor and timing: the blow on attack frame 5, the slam on stomp frame 6", () => {
    at("");
    for (const level of LEVELS) {
      const sheet = KRAMPUS_SPRITES[`G6_${level}`]!;
      const laid = applyLayout(sheet);
      expect(spriteFor("G6", level)).toEqual(laid);
      expect(laid.strikeFrame).toBe(KRAMPUS_STRIKE_FRAME);
      expect([laid.columns, laid.rows, laid.frameWidth, laid.frameHeight]).toEqual([8, 24, sheet.frameWidth, sheet.frameHeight]);
      expect(frameRow(sheet, "stomp", 48)).toBe(sheet.animations.stomp!.first + 6);
    }
  });

  it("has the 3D sheet on disk at the painting's size, with its Quality copies", () => {
    for (const sheet of [KRAMPUS_SPRITES.G6_6!]) {
      const render = KRAMPUS_3D_SHEETS[sheet.file]!;
      const copies = sheetCopies(render)!;
      for (const file of [render, copies.medium, copies.low]) expect(existsSync(`${ASSETS}${file}`), file).toBe(true);
      expect(pngSize(render)).toEqual([sheet.width * 2, sheet.height * 2]);
      expect(pngSize(copies.medium)).toEqual([sheet.width * 1.5, sheet.height * 1.5]);
      expect(pngSize(copies.low)).toEqual([sheet.width, sheet.height]);
    }
  });
});
