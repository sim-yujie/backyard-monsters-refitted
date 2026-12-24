import { existsSync, readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { setClassicLook } from "@/game/classicLook";
import { buildPicture } from "./buildButtonArt";
import { BUILDABLE_TYPES, BUILD_CATALOGUE, BuildCategory } from "./buildCatalogue";
import { ArtState, buildingName, resolveArt } from "./buildingArt";
import { BUILDING_ART_ROWS, type ArtLevel } from "./buildingArtData";
import { TOWER_TIER_ART } from "./buildingArtTiers";
import { TURRET_AIM } from "./turretAimData";
import { rowOf } from "./buildingCosts";
import { OUTPOST_BUILDABLE_TYPES } from "./buildCatalogue";
import { recycleBlock } from "./recycle";
import { REVAMP_BUILDING_ROWS, OBSERVATORY_CLASSIC_ART, OBSERVATORY_MODERN_ART } from "./revampBuildings";
import { animPolicy } from "./yardAnim";
import { footprintOf } from "./YardGrid";
import type { BaseLoadResponse, BuildingData } from "@/api/types";

const ASSETS = new URL("../../../../server/public/assets/", import.meta.url);
const FOLDER = "buildings/observatory/";

/** Every file a look names. */
const filesOf = (looks: typeof OBSERVATORY_MODERN_ART): string[] =>
  looks.flatMap((look) => [
    look.top[0],
    ...(look.shadow ? [look.shadow[0]] : []),
    ...(look.anim ? [look.anim.strip[0], ...(look.anim.body ? [look.anim.body[0]] : [])] : []),
    ...(look.damaged ? [look.damaged.top[0], ...(look.damaged.shadow ? [look.damaged.shadow[0]] : [])] : []),
    ...(look.destroyed ? [look.destroyed.top[0], ...(look.destroyed.shadow ? [look.destroyed.shadow[0]] : [])] : []),
  ]);

afterEach(() => setClassicLook(false));

describe("the Observatory (150, alliances)", () => {
  it("is one row named Observatory, 100 x 100, one per main yard after Map Room 2", () => {
    expect(REVAMP_BUILDING_ROWS.map((row) => row[0])).toEqual([150, 151, 171]);
    expect(buildingName(150)).toBe("Observatory");
    expect(footprintOf(150)).toEqual([100, 100]);
    const row = rowOf(150);
    expect(row?.[4][0]?.slice(0, 5)).toEqual([4_000_000, 4_000_000, 4_000_000, 0, 36 * 3600]);
    expect(row?.[5][1]).toBe(1);
  });

  it("is in the build menu's Buildings, after the Map Room, on the main yard only", () => {
    const buildings = BUILD_CATALOGUE.find((category) => category.id === BuildCategory.BUILDINGS)?.types ?? [];
    expect(buildings.indexOf(150)).toBe(buildings.indexOf(11) + 1);
    expect(BUILDABLE_TYPES.has(150)).toBe(true);
    expect(OUTPOST_BUILDABLE_TYPES.has(150)).toBe(false);
  });

  it("has every file of both looks and its build pictures on disk", () => {
    for (const file of [...filesOf(OBSERVATORY_MODERN_ART), ...filesOf(OBSERVATORY_CLASSIC_ART)]) {
      expect(existsSync(new URL(FOLDER + file, ASSETS)), file).toBe(true);
    }
    setClassicLook(false);
    const modern = buildPicture(150);
    expect(modern.modern).toBe(true);
    expect(existsSync(new URL(modern.url.replace("/assets/", ""), ASSETS)), modern.url).toBe(true);
    setClassicLook(true);
    const classic = buildPicture(150);
    expect(classic.modern).toBe(false);
    expect(existsSync(new URL(classic.url.replace("/assets/", ""), ASSETS)), classic.url).toBe(true);
  });

  it("draws the 3D look with the Modern look and its own Classic look with the Classic one, idling in both", () => {
    setClassicLook(false);
    const modern = resolveArt(150, 1, ArtState.DEFAULT);
    expect(modern?.top.url).toBe(`/assets/${FOLDER}body.3d1@2x.webp`);
    expect(modern?.anims.map((anim) => anim.url)).toEqual([`/assets/${FOLDER}anim.3d1@2x.webp`]);
    expect(resolveArt(150, 1, ArtState.DAMAGED)?.top.url).toBe(`/assets/${FOLDER}top.3d1.damaged@2x.webp`);
    expect(resolveArt(150, 1, ArtState.DESTROYED)?.top.url).toBe(`/assets/${FOLDER}top.3d1.destroyed@2x.webp`);

    setClassicLook(true);
    const classic = resolveArt(150, 1, ArtState.DEFAULT);
    expect(classic?.top.url).toBe(`/assets/${FOLDER}body.c1@2x.webp`);
    expect(classic?.anims.map((anim) => anim.url)).toEqual([`/assets/${FOLDER}anim.c1@2x.webp`]);
    expect(resolveArt(150, 1, ArtState.DESTROYED)?.top.url).toBe(`/assets/${FOLDER}top.c1.destroyed@2x.webp`);
    // Under construction it shows its level 1 look.
    expect(resolveArt(150, 0, ArtState.DEFAULT)?.top.url).toBe(`/assets/${FOLDER}body.c1@2x.webp`);

    // It stands still on its first frame (owner 10 Nov: "Just make it still").
    const policy = animPolicy(150);
    expect(policy?.ticksPerFrame).toBeNull();
    expect(policy?.randomStart).toBe(false);
    expect(policy?.work).toBeNull();
  });

  it("cannot be recycled", () => {
    const building = { id: 7, t: 150, l: 1, X: 0, Y: 0 } as unknown as BuildingData;
    expect(recycleBlock(building, {} as BaseLoadResponse, 0)?.reason).toBe("observatory");
  });
});

/** A PNG's size in pixels, from its header. */
const pngSize = (url: URL): { width: number; height: number } => {
  const bytes = readFileSync(url);
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
};

describe("the Gold Spurtz Cannon (151, GOLD_SPURTZ_TYPE)", () => {
  const GOLD = "buildings/goldspurtztower/";
  const gold = REVAMP_BUILDING_ROWS.find((row) => row[0] === 151);
  const plain = BUILDING_ART_ROWS.find((row) => row[0] === 136);

  it("is named, and stands where the plain Spurtz Cannon does, in its own folder", () => {
    expect(buildingName(151)).toBe("Gold Spurtz Cannon");
    expect(gold?.[2]).toBe(GOLD);
    const places = (level: ArtLevel | undefined) =>
      level ? [level[1], level[2], level[3], level[4], level[5]].map((image) => (image ? image.slice(1, 3) : null)) : null;
    expect(places(gold?.[3][0])).toEqual(places(plain?.[3][0]));
  });

  it("has every Classic file, its turret strips cut at whole cells, and its button", () => {
    const level = gold?.[3][0];
    const files = [1, 2, 3, 4].map((i) => (level?.[i] as readonly [string] | null)?.[0]);
    expect(files).toEqual(["normal_base.png", "damaged_base.png", "destroyed_base.png", "normal_damaged_shadow.jpg"]);
    for (const file of files) expect(existsSync(new URL(GOLD + file, ASSETS)), file).toBe(true);
    for (const [file, , , width, height, frames] of [...(level?.[7] ?? []), ...(level?.[8] ?? [])]) {
      const size = pngSize(new URL(GOLD + file, ASSETS));
      expect(size, file).toEqual({ width: width * frames, height });
    }
    setClassicLook(true);
    const button = buildPicture(151);
    expect(button.url).toBe("/assets/buildingbuttons/gold_spurtz_cannon_button.jpg");
    expect(existsSync(new URL(button.url.replace("/assets/", ""), ASSETS))).toBe(true);
  });

  it("draws the recoloured Flash art with the Classic look and the 3D one with the Modern look, at every level", () => {
    setClassicLook(true);
    for (const level of [1, 5]) {
      const art = resolveArt(151, level, ArtState.DEFAULT);
      expect(art?.top.url).toBe(`/assets/${GOLD}normal_base.png`);
      expect(art?.anims.map((anim) => anim.url)).toEqual([`/assets/${GOLD}top-normal-anim.v2.png`]);
    }
    expect(resolveArt(151, 3, ArtState.DESTROYED)?.top.url).toBe(`/assets/${GOLD}destroyed_base.png`);

    setClassicLook(false);
    for (const level of [1, 5]) {
      expect(resolveArt(151, level, ArtState.DEFAULT)?.still?.url).toBe(`/assets/${GOLD}top.t1@2x.webp`);
    }
    const tier = TOWER_TIER_ART[151]?.[0];
    expect(tier?.turret?.aim).toBe(TURRET_AIM["151.t1"]);
    for (const file of [tier?.top[0], tier?.turret?.body[0], tier?.turret?.strip[0]]) {
      expect(existsSync(new URL(GOLD + file, ASSETS)), file).toBe(true);
    }
    // Its turret stands still on its first cell, as the other two Spurtz Cannons'.
    expect(animPolicy(151)).toEqual(animPolicy(136));
  });
});
