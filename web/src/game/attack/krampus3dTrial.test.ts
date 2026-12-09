import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setClassicLook } from "@/game/classicLook";
import { setQuality, sheetCopies } from "@/game/quality";
import { walkerPose } from "@/game/yard/YardLifeLayer";
import { KRAMPUS_3D_IDLE, KRAMPUS_3D_ROWS, KRAMPUS_3D_SHEETS } from "./krampus3dTrial";
import { KRAMPUS_SPRITES, KRAMPUS_STRIKE_FRAME } from "./krampusSprites";
import { MONSTER_SPRITES } from "./monsterSpriteData";
import {
  REPAINTED_SHEETS,
  attackRow,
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

describe("Krampus in 3D, all six levels (Modern look; ?champ3d=0 for the painting)", () => {
  it("is on for every player: no address switch needed", () => {
    at("");
    expect(Object.keys(KRAMPUS_3D_SHEETS)).toEqual(LEVELS.map((level) => `monsters/krampus_${level}.png`));
    for (const level of LEVELS) {
      expect(modernSheet(`monsters/krampus_${level}.png`)).toBe(`monsters/krampus_${level}-neon@2x.png`);
    }
  });

  it("changes nothing with ?champ3d=0: every sheet keeps its painting and the painting's grid", () => {
    at("?champ3d=0");
    for (const sheet of [...Object.values(MONSTER_SPRITES), ...Object.values(KRAMPUS_SPRITES)]) {
      expect(modernSheet(sheet.file), sheet.key).toBe(REPAINTED_SHEETS[sheet.file]);
    }
    for (const level of LEVELS) {
      const sheet = spriteFor("G6", level)!;
      expect(bare(sheetUrl(sheet))).toBe(`/assets/monsters/krampus_${level}-anim@2x.png`);
      expect(sheet.rows).toBe(24);
      expect(sheet.animations.idle?.count).toBe(1);
    }
  });

  it("draws all 6 levels from the 3D sheets and respects High/Medium/Low quality", () => {
    at("");
    for (const level of LEVELS) {
      const sheet = spriteFor("G6", level)!;
      setQuality("high");
      expect(bare(sheetUrl(sheet))).toBe(`/assets/monsters/krampus_${level}-neon@2x.png`);
      expect(bare(sheetStandInUrl(sheet) ?? "")).toBe(`/assets/monsters/krampus_${level}-neon.png`);
      setQuality("medium");
      expect(bare(sheetUrl(sheet))).toBe(`/assets/monsters/krampus_${level}-neon@1.5x.png`);
      setQuality("low");
      expect(bare(sheetUrl(sheet))).toBe(`/assets/monsters/krampus_${level}-neon.png`);
      expect(sheetStandInUrl(sheet)).toBeNull();
    }
  });

  it("leaves the Classic look untouched", () => {
    at("");
    setClassicLook(true);
    for (const level of LEVELS) {
      const sheet = spriteFor("G6", level)!;
      expect(bare(sheetUrl(sheet))).toBe(`/assets/monsters/krampus_${level}.png`);
      expect(sheet.rows).toBe(24);
    }
  });

  it("keeps exact cell size, anchor, walk/attack/stomp timing, and cycles the 8-frame living idle", () => {
    at("");
    for (const level of LEVELS) {
      const base = KRAMPUS_SPRITES[`G6_${level}`]!;
      const sheet = spriteFor("G6", level)!;
      expect([sheet.frameWidth, sheet.frameHeight, sheet.anchorX, sheet.anchorY, sheet.columns, sheet.rows]).toEqual([
        base.frameWidth,
        base.frameHeight,
        base.anchorX,
        base.anchorY,
        8,
        KRAMPUS_3D_ROWS,
      ]);
      expect(sheet.strikeFrame).toBe(KRAMPUS_STRIKE_FRAME);
      expect(sheet.animations.walk).toEqual(base.animations.walk);
      expect(sheet.animations.attack).toEqual(base.animations.attack);
      expect(sheet.animations.stomp).toEqual(base.animations.stomp);
      expect(sheet.animations.idle).toEqual(KRAMPUS_3D_IDLE);
      // Attack strike on frame 5 (row 10) and stomp slam on frame 6 (row 21)
      expect(attackRow(sheet, 0, 0)).toBe(base.animations.attack!.first + KRAMPUS_STRIKE_FRAME);
      expect(frameRow(sheet, "stomp", 48)).toBe(base.animations.stomp!.first + 6);
      // Idle cycles across all 8 rows (24..31)
      const idleRows = new Set(Array.from({ length: 8 }, (_, i) => frameRow(sheet, "idle", i * KRAMPUS_3D_IDLE.ticksPerFrame)));
      expect([...idleRows].sort((a, b) => a - b)).toEqual([24, 25, 26, 27, 28, 29, 30, 31]);
    }
    // Yard cage walkerPose animates Krampus's idle only when animatedIdle is explicitly enabled and reducedMotion is off
    const stubWalker = { champion: true, moving: false, age: 48 } as Parameters<typeof walkerPose>[0];
    expect(walkerPose(stubWalker, false, false, false)).toEqual({ animation: "idle", tick: 0 });
    expect(walkerPose(stubWalker, false, false, true)).toEqual({ animation: "idle", tick: 48 });
    expect(walkerPose(stubWalker, false, true, true)).toEqual({ animation: "idle", tick: 0 });
  });

  it("has all 6 3D sheets and their Quality copies on disk at exact expected dimensions", () => {
    for (const level of LEVELS) {
      const base = KRAMPUS_SPRITES[`G6_${level}`]!;
      const render = KRAMPUS_3D_SHEETS[base.file]!;
      const copies = sheetCopies(render)!;
      for (const file of [render, copies.medium, copies.low]) {
        expect(existsSync(`${ASSETS}${file}`), file).toBe(true);
      }
      const w1 = base.frameWidth * 8;
      const h1 = base.frameHeight * KRAMPUS_3D_ROWS;
      expect(pngSize(render)).toEqual([w1 * 2, h1 * 2]);
      expect(pngSize(copies.medium)).toEqual([w1 * 1.5, h1 * 1.5]);
      expect(pngSize(copies.low)).toEqual([w1, h1]);
    }
  });
});
