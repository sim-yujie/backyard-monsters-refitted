import { existsSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { setClassicLook } from "@/game/classicLook";
import { FROSTMAW_TYPES, frostmawArtTier } from "@/game/combat/rules/frostmaw";
import { ArtState, buildingName, maxHealth, resolveArt } from "./buildingArt";
import { tierArtFor, type TierArt } from "./buildingArtTiers";
import { FROSTMAW_ART, FROSTMAW_BUILDING_ROWS } from "./frostmawArt";
import { footprintOf } from "./YardGrid";

/** The Frostmaw defences' art (`frostmawArt.ts`): every file on disk, each level on its tier. */

const ASSETS = new URL("../../../../server/public/assets/", import.meta.url);

const filesOf = (looks: readonly TierArt[]): string[] =>
  looks.flatMap((look) => [
    look.top[0],
    ...(look.shadow ? [look.shadow[0]] : []),
    ...(look.turret ? [look.turret.body[0], look.turret.strip[0]] : []),
    ...(look.fire ? [look.fire.strip[0]] : []),
    ...(look.anim ? [look.anim.strip[0], ...(look.anim.body ? [look.anim.body[0]] : [])] : []),
    ...(look.damaged ? [look.damaged.top[0], ...(look.damaged.shadow ? [look.damaged.shadow[0]] : [])] : []),
    ...(look.destroyed ? [look.destroyed.top[0], ...(look.destroyed.shadow ? [look.destroyed.shadow[0]] : [])] : []),
  ]);

afterEach(() => setClassicLook(false));

describe("the Frostmaw defences' art", () => {
  it("has a row and a look for each of the seven", () => {
    expect(FROSTMAW_BUILDING_ROWS.map((row) => row[0])).toEqual([...FROSTMAW_TYPES]);
    expect(Object.keys(FROSTMAW_ART).map(Number)).toEqual([...FROSTMAW_TYPES]);
    expect(buildingName(162)).toBe("Icicle Lance");
    expect(maxHealth(165, 1)).toBe(27000);
  });

  it("has every file it names on disk", () => {
    for (const row of FROSTMAW_BUILDING_ROWS) {
      for (const file of filesOf(FROSTMAW_ART[row[0]] ?? [])) {
        expect(existsSync(new URL(row[2] + file, ASSETS)), row[2] + file).toBe(true);
      }
    }
  });

  it("draws levels 1-2, 3-4 and 5 on tiers 1, 2 and 3", () => {
    for (const level of [1, 2, 3, 4, 5]) {
      const look = tierArtFor(160, level);
      expect(look?.top[0]).toBe(`top.t${frostmawArtTier(level)}@2x.webp`);
    }
  });

  it("turns the Lance and the Mortar, with a hidden firing film after the turret", () => {
    for (const type of [162, 163]) {
      const art = resolveArt(type, 1, ArtState.DEFAULT);
      expect(art?.anims.length).toBe(2);
      expect(art?.anims[1]?.hidden).toBe(true);
      expect(tierArtFor(type, 1)?.turret?.aim?.headings).toBe(32);
    }
  });

  it("shows the Modern look with the Classic look too, till its paintings come", () => {
    setClassicLook(true);
    expect(tierArtFor(161, 3)?.top[0]).toBe("top.t2@2x.webp");
  });

  it("stands the towers on 70 and the wall and trap on 20", () => {
    expect([160, 161, 162, 163, 164].map((type) => footprintOf(type)[0])).toEqual([70, 70, 70, 70, 70]);
    expect([165, 166].map((type) => footprintOf(type)[0])).toEqual([20, 20]);
  });

  it("draws a Frostmaw yard's own Town Hall and Silo there, not the main yard's (frostYardArt.test.ts)", () => {
    expect(tierArtFor(14, 5, "frost")?.top[0]).toBe("top.frost@2x.webp");
    expect(tierArtFor(6, 5, "frost")?.top[0]).toBe("top.frost@2x.webp");
    expect(tierArtFor(14, 5, "main")?.top[0]).toBe("top.new5@2x.webp");
  });
});
