import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { setClassicLook } from "@/game/classicLook";
import { ArtState, resolveArt } from "./buildingArt";
import { INFERNO_CLASSIC_OWN_ART, type TierImage } from "./buildingArtTiers";

/**
 * The Classic look of the Inferno's beta 12 levels (`INFERNO_CLASSIC_OWN_ART`): Flash's Under Hall has one look for
 * levels 3-10 and its Block stops at level 3, so from Under Hall 7 and Block 4 the Classic look shows this project's
 * own pictures in Flash's finish; below those it keeps Flash's own art, and the Modern look is untouched.
 */

const ASSETS = fileURLToPath(
  new URL("../../../../server/public/assets/buildings/", import.meta.url),
);
const UNDER_HALL = 14;
const BLOCK = 17;

const pngSize = (file: string): [number, number] => {
  const data = readFileSync(file);
  return [data.readUInt32BE(16), data.readUInt32BE(20)];
};

afterEach(() => setClassicLook(false));

describe("the Inferno's beta 12 levels in the Classic look", () => {
  it("has the Under Hall's levels 7 to 10 and the Block's 4 and 5, each damaged and destroyed too", () => {
    expect(
      INFERNO_CLASSIC_OWN_ART[UNDER_HALL]?.map((look) => look.from),
    ).toEqual([7, 8, 9, 10]);
    expect(INFERNO_CLASSIC_OWN_ART[BLOCK]?.map((look) => look.from)).toEqual([
      4, 5,
    ]);
  });

  it("names only pictures that are on disk, at Flash's own size (1x PNG)", () => {
    for (const [type, folder] of [
      [UNDER_HALL, "itownhall/"],
      [BLOCK, "iwalls/"],
    ] as const) {
      for (const look of INFERNO_CLASSIC_OWN_ART[type] ?? []) {
        const files = [
          look.top,
          look.shadow,
          look.damaged?.top,
          look.damaged?.shadow,
          look.destroyed?.top,
          look.destroyed?.shadow,
        ];
        for (const image of files) {
          const [file] = image as TierImage;
          expect(existsSync(ASSETS + folder + file), file).toBe(true);
          expect(file.includes("@"), file).toBe(false);
        }
      }
    }
  });

  it("stands each Under Hall picture on Flash's level 3 base, within 4 px (a ruin's rubble within 8)", () => {
    const flashBase = -57 + pngSize(`${ASSETS}itownhall/top.3.v2.png`)[1];
    for (const look of INFERNO_CLASSIC_OWN_ART[UNDER_HALL] ?? []) {
      const bottom = ([file, , y]: TierImage) =>
        y + pngSize(`${ASSETS}itownhall/${file}`)[1];
      expect(
        Math.abs(bottom(look.top) - flashBase),
        `level ${look.from}`,
      ).toBeLessThanOrEqual(4);
      expect(
        Math.abs(bottom(look.damaged?.top as TierImage) - flashBase),
        `level ${look.from}`,
      ).toBeLessThanOrEqual(8);
      expect(
        Math.abs(bottom(look.destroyed?.top as TierImage) - flashBase),
        `level ${look.from}`,
      ).toBeLessThanOrEqual(8);
    }
  });

  it("draws them in an Inferno yard with the Classic look on, and Flash's own art below those levels", () => {
    setClassicLook(true);
    const hall = "/assets/buildings/itownhall/";
    const walls = "/assets/buildings/iwalls/";
    expect(
      resolveArt(UNDER_HALL, 6, ArtState.DEFAULT, "inferno")?.top.url,
    ).toBe(`${hall}top.3.v2.png`);
    for (const level of [7, 8, 9, 10]) {
      expect(
        resolveArt(UNDER_HALL, level, ArtState.DEFAULT, "inferno")?.top.url,
      ).toBe(`${hall}top.k${level}.png`);
      expect(
        resolveArt(UNDER_HALL, level, ArtState.DAMAGED, "inferno")?.top.url,
      ).toBe(`${hall}top.k${level}.damaged.png`);
      expect(
        resolveArt(UNDER_HALL, level, ArtState.DESTROYED, "inferno")?.top.url,
      ).toBe(`${hall}top.k${level}.destroyed.png`);
      expect(
        resolveArt(UNDER_HALL, level, ArtState.DEFAULT, "inferno")?.anims,
      ).toEqual([]);
    }
    expect(resolveArt(BLOCK, 3, ArtState.DEFAULT, "inferno")?.top.url).toBe(
      `${walls}top.3.v2.png`,
    );
    expect(resolveArt(BLOCK, 4, ArtState.DEFAULT, "inferno")?.top.url).toBe(
      `${walls}top.kp4.png`,
    );
    expect(resolveArt(BLOCK, 5, ArtState.DESTROYED, "inferno")?.top.url).toBe(
      `${walls}top.kp5.destroyed.png`,
    );
  });

  it("leaves the main yard's Classic Town Hall and Blocks to Flash", () => {
    setClassicLook(true);
    expect(
      resolveArt(UNDER_HALL, 10, ArtState.DEFAULT, "main")?.top.url,
    ).not.toContain(".k10");
    expect(
      resolveArt(BLOCK, 5, ArtState.DEFAULT, "main")?.top.url,
    ).not.toContain(".kp5");
  });

  it("keeps the Modern look's own pictures for the same levels", () => {
    expect(
      resolveArt(UNDER_HALL, 10, ArtState.DEFAULT, "inferno")?.top.url,
    ).toBe("/assets/buildings/itownhall/body.c10@2x.webp");
    expect(resolveArt(BLOCK, 5, ArtState.DEFAULT, "inferno")?.top.url).toBe(
      "/assets/buildings/iwalls/top.p5@2x.webp",
    );
  });
});
