import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { inflateSync } from "node:zlib";
import { afterEach, describe, expect, it } from "vitest";
import { setClassicLook } from "@/game/classicLook";
import { buildPicture } from "./buildButtonArt";
import { ArtState, artFolder, resolveArt, restingLayers } from "./buildingArt";
import { BUILDING_ART_ROWS } from "./buildingArtData";
import { BUILDING_3D_ART, INFERNO_BUILDING_3D_ART, INFERNO_PAINTED_BUILDING_ART, tierArtFor } from "./buildingArtTiers";
import { animPolicy, startFrame, WorkKind } from "./yardAnim";

/** The game server's assets, which the 3D pictures are served from. */
const ASSETS = fileURLToPath(new URL("../../../../server/public/assets/", import.meta.url));

/**
 * The 3D yard buildings: the first eight (owner, 31 Oct 2026: "All approved"), then the Flinger, Juicer, Yard Planner,
 * Map Room, General Store, Blocks, Stone Block, Baiter, Catapult and Champion Cage (1 Nov 2026), then the Monster
 * Academy and the Monster Lab, then the Champion Chamber (2 Nov 2026), then the Monster Locker (10 Nov 2026), then the
 * Siege Factory and Siege Works (17 Nov 2026).
 */
const TYPES = [1, 2, 3, 4, 5, 6, 8, 9, 10, 11, 12, 13, 15, 16, 17, 18, 19, 24, 26, 51, 114, 116, 117, 119, 133, 134];
/** The ones whose parts move, as Flash's do; the rest stand still, as Flash's did. */
const MOVING = [1, 2, 3, 4, 6, 8, 9, 13, 19, 26, 116];
/**
 * The ones whose strip is not Flash's cell for cell, each tested on its own: the Siege Factory's (an idle cell before
 * Flash's 35) and the Siege Works' (one strip of its rocker, chain and bellows for Flash's three of the same cells).
 */
const OWN_STRIP = [133, 134];
/** The ones with no damaged or destroyed 3D look yet: the General Store, tinted and then Flash's rubble. */
const NO_RUIN = [12];
/** The ones with a 3D damaged look of their own and Flash's rubble when destroyed: the Siege Factory and Works. */
const FLASH_RUBBLE = [133, 134];
/** The traps (art/traps-3d): whole until they fire, then their destroyed look is the fired trap; never damaged. */
const TRAPS = [24, 117];

/**
 * The looks Flash never had, by type: the Hatchery Control Center's levels 2 and 3 (this project's, beta 9; owner,
 * 24 Nov 2026), drawn from Flash's level 1 picture there. Nothing of Flash's to fit them to, so they are tested on
 * their own below.
 */
const BEYOND_FLASH: Record<number, number[]> = { 16: [2, 3] };

/**
 * The looks whose model reaches past Flash's picture, `[left, top, right, bottom]` in px each edge may differ: the
 * Putty Squisher's first vial stands 8 px further right and its last wheel 12 px higher, the third Hatchery's front
 * foot 9 px lower, the second Academy's shoulder brackets 7 px higher (as approved, 1 Nov 2026). The second Locker's
 * key stands 7 px further in from the left than Flash's (the owner's key angle, 10 Nov 2026). The Siege Works' 3D
 * stays inside Flash's: Flash's picture carries a wide faint rim of stones round its foot, 9 px further left, 19 px
 * further right and 7 px lower than the 3D's leaves, which fade into the lawn (as approved, 17 Nov 2026); the Siege
 * Factory's pale fringe of blades reaches 15 px further right in Flash's picture than in the 3D's.
 */
const WIDER: Record<string, Box> = {
  "3:1": [6, 6, 8, 6],
  "3:10": [6, 12, 6, 6],
  "13:3": [6, 6, 6, 9],
  "8:2": [7, 6, 6, 6],
  "26:2": [6, 7, 6, 6],
  "133:1": [6, 6, 16, 6],
  "134:1": [10, 6, 20, 8],
};

/**
 * A WebP's size in pixels, from its `VP8X` header (every picture with alpha has one), or a plain lossy `VP8 `
 * frame's for one solid all over (the Lab's dome strip, all building).
 */
const webpSize = (file: string): [number, number] => {
  const bytes = readFileSync(file);
  const chunk = bytes.toString("latin1", 12, 16);
  expect(["VP8X", "VP8 "], file).toContain(chunk);
  if (chunk === "VP8 ") return [bytes.readUInt16LE(26) & 0x3fff, bytes.readUInt16LE(28) & 0x3fff];
  return [bytes.readUIntLE(24, 3) + 1, bytes.readUIntLE(27, 3) + 1];
};

/** The Flash row's looks for a type: each look's first level, its strip's cells and its offset. */
const flashLooks = (type: number) => BUILDING_ART_ROWS.find((row) => row[0] === type)?.[3] ?? [];

/** The Flash looks that each start a new picture: the Flinger's level 5 is its level 4 again. */
const flashPictures = (type: number) =>
  flashLooks(type).filter((look, i, all) => i === 0 || look[1]?.[0] !== all[i - 1]?.[1]?.[0]);

/** `[left, top, right, bottom]` in 1x px from the building's origin. */
type Box = [number, number, number, number];

/**
 * A PNG's alpha, `[width, height, alpha]`: 8 or 16 bit RGB(A) or 8 bit palette (the walls'), not interlaced, all
 * Flash's buildings are.
 */
const pngAlpha = (file: string): [number, number, Uint8Array] => {
  const bytes = readFileSync(file);
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  const [depth, colour, , , interlace] = bytes.subarray(24, 29);
  const palette = colour === 3 && depth === 8;
  expect([depth === 8 || depth === 16, colour === 2 || colour === 6 || palette, interlace], file).toEqual([true, true, 0]);
  const idat: Buffer[] = [];
  // A palette's alpha per entry; entries past its end are opaque.
  let trns = new Uint8Array(0);
  for (let at = 8; at < bytes.length; ) {
    const length = bytes.readUInt32BE(at);
    const chunk = bytes.toString("latin1", at + 4, at + 8);
    if (chunk === "IDAT") idat.push(bytes.subarray(at + 8, at + 8 + length));
    if (chunk === "tRNS") trns = bytes.subarray(at + 8, at + 8 + length);
    at += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const pixel = palette ? 1 : ((colour === 6 ? 4 : 3) * (depth ?? 8)) / 8;
  const stride = width * pixel;
  const rows = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let i = 0; i < stride; i++) {
      const a = i >= pixel ? (rows[y * stride + i - pixel] ?? 0) : 0;
      const b = y > 0 ? (rows[(y - 1) * stride + i] ?? 0) : 0;
      const c = y > 0 && i >= pixel ? (rows[(y - 1) * stride + i - pixel] ?? 0) : 0;
      const p = a + b - c;
      const nearest = Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c) ? a : Math.abs(p - b) <= Math.abs(p - c) ? b : c;
      const add = [0, a, b, (a + b) >> 1, nearest][filter ?? 0] ?? 0;
      rows[y * stride + i] = ((raw[y * (stride + 1) + 1 + i] ?? 0) + add) & 255;
    }
  }
  // An RGB picture is opaque all over; a 16 bit alpha's high byte is enough.
  const alpha = new Uint8Array(width * height).fill(255);
  if (colour === 6) for (let i = 0; i < alpha.length; i++) alpha[i] = rows[i * pixel + pixel - (depth === 16 ? 2 : 1)] ?? 0;
  if (palette) for (let i = 0; i < alpha.length; i++) alpha[i] = trns[rows[i] ?? 0] ?? 255;
  return [width, height, alpha];
};

/** What a Flash picture (or a strip's first cell) at `x`, `y` draws: its pixels over 2/255 alpha. */
const drawn = (file: string, x: number, y: number, cellWidth?: number, cellHeight?: number): Box => {
  const [width, height, alpha] = pngAlpha(file);
  const [w, h] = [cellWidth ?? width, cellHeight ?? height];
  const box: Box = [Infinity, Infinity, -Infinity, -Infinity];
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      if ((alpha[j * width + i] ?? 0) <= 2) continue;
      box[0] = Math.min(box[0], i);
      box[1] = Math.min(box[1], j);
      box[2] = Math.max(box[2], i + 1);
      box[3] = Math.max(box[3], j + 1);
    }
  }
  return [x + box[0], y + box[1], x + box[2], y + box[3]];
};

const union = (boxes: Box[]): Box => [
  Math.min(...boxes.map((box) => box[0])),
  Math.min(...boxes.map((box) => box[1])),
  Math.max(...boxes.map((box) => box[2])),
  Math.max(...boxes.map((box) => box[3])),
];

afterEach(() => setClassicLook(false));

describe("the 3D yard buildings", () => {
  it("are the approved ones, one look for each of Flash's pictures", () => {
    // The Observatory (150) is this project's own, with no Flash picture: `revampBuildings.test.ts`.
    expect(Object.keys(BUILDING_3D_ART).map(Number).filter((type) => type !== 150)).toEqual(TYPES);
    for (const type of TYPES) {
      expect(BUILDING_3D_ART[type]?.map((look) => look.from), `type ${type}`).toEqual(
        [...flashPictures(type).map((look) => look[0]), ...(BEYOND_FLASH[type] ?? [])],
      );
    }
  });

  it("show with the Modern look at every level, the right look for each", () => {
    for (const type of TYPES) {
      const looks = BUILDING_3D_ART[type] ?? [];
      for (let level = 0; level <= 10; level++) {
        const want = [...looks].reverse().find((look) => look.from <= Math.max(level, 1)) ?? looks[0];
        const art = resolveArt(type, level, ArtState.DEFAULT);
        expect(art?.level, `type ${type} level ${level}`).toBe(want?.from);
        expect(art?.still?.url ?? art?.top.url).toBe(`/assets/${artFolder(type) ?? ""}${want?.top[0] ?? ""}`);
      }
    }
  });

  it("give the Flash buildings back with the Classic look", () => {
    setClassicLook(true);
    for (const type of TYPES) {
      expect(tierArtFor(type, 5)).toBeNull();
      expect(resolveArt(type, 5, ArtState.DEFAULT)?.top.url).not.toContain("3d");
    }
    expect(resolveArt(1, 6, ArtState.DEFAULT)?.top.url).toBe("/assets/buildings/twigsnapper.v2/top.6.png");
  });

  it("move as Flash's do: the same strips and cells, the moving parts over a body without them", () => {
    for (const type of MOVING) {
      for (const look of BUILDING_3D_ART[type] ?? []) {
        const flash = flashLooks(type).find((one) => one[0] === look.from);
        const art = resolveArt(type, look.from, ArtState.DEFAULT);
        // As many strips as Flash's (the Lab's three: its brew and its two side doors), each with Flash's cells.
        expect(art?.anims.map((anim) => anim.frames), `type ${type} look ${look.from}`).toEqual(
          (flash?.[7] ?? []).map((strip) => strip[5]),
        );
        // The body under the cells, the whole building at rest for the icons.
        expect(art?.top.url).toContain("/body.3d");
        expect(art?.still?.url).toContain("/top.3d");
        expect(art?.topIsAnim).toBe(false);
        expect(restingLayers(art!).map((layer) => layer.url)).toEqual([
          art?.top.url,
          ...(art?.anims ?? []).map((anim) => anim.url),
        ]);
      }
    }
    for (const type of TYPES.filter((one) => !MOVING.includes(one) && !OWN_STRIP.includes(one))) {
      const art = resolveArt(type, 1, ArtState.DEFAULT);
      expect(art?.anims, `type ${type}`).toEqual([]);
      expect(art?.still).toBeUndefined();
      expect(art?.top.url).toContain("/top.3d1@2x.webp");
    }
  });

  it("ship every picture, strip and shadow they name, each strip as big as its cells", () => {
    const missing: string[] = [];
    const sets = [
      ...TYPES.map((type) => [type, BUILDING_3D_ART[type] ?? [], "main"] as const),
      [17, INFERNO_BUILDING_3D_ART[17] ?? [], "inferno"] as const,
      [16, INFERNO_BUILDING_3D_ART[16] ?? [], "inferno"] as const,
      [1, INFERNO_BUILDING_3D_ART[1] ?? [], "inferno"] as const,
      [2, INFERNO_BUILDING_3D_ART[2] ?? [], "inferno"] as const,
      [3, INFERNO_BUILDING_3D_ART[3] ?? [], "inferno"] as const,
      [4, INFERNO_BUILDING_3D_ART[4] ?? [], "inferno"] as const,
      [8, INFERNO_BUILDING_3D_ART[8] ?? [], "inferno"] as const,
      [13, INFERNO_BUILDING_3D_ART[13] ?? [], "inferno"] as const,
      [26, INFERNO_BUILDING_3D_ART[26] ?? [], "inferno"] as const,
    ];
    for (const [type, looks, kind] of sets) {
      const folder = `${ASSETS}${artFolder(type, kind) ?? ""}`;
      for (const look of looks) {
        const files = [
          look.top[0],
          look.shadow?.[0],
          look.anim?.strip[0],
          look.anim?.body?.[0],
          ...[look.damaged, look.destroyed].flatMap((ruin) => [ruin?.top[0], ruin?.shadow?.[0]]),
        ];
        for (const file of files) if (file && !existsSync(folder + file)) missing.push(`${type}: ${file}`);
        for (const strip of look.anim?.more ?? []) if (!existsSync(folder + strip[0])) missing.push(`${type}: ${strip[0]}`);
        if (!look.anim || !existsSync(folder + look.anim.strip[0])) continue;
        const [file, , , width, height, cells] = look.anim.strip;
        const columns = look.anim.columns ?? cells;
        expect(webpSize(folder + file), file).toEqual([2 * width * columns, 2 * height * Math.ceil(cells / columns)]);
        for (const [more, , , moreWidth, moreHeight, moreCells] of look.anim.more ?? []) {
          if (existsSync(folder + more)) expect(webpSize(folder + more), more).toEqual([2 * moreWidth * moreCells, 2 * moreHeight]);
        }
      }
    }
    expect(missing).toEqual([]);
  });

  it("stand where Flash's do: what each draws at rest within a few pixels of Flash's", () => {
    const off: string[] = [];
    for (const type of TYPES) {
      const flashFolder = `${ASSETS}${BUILDING_ART_ROWS.find((row) => row[0] === type)?.[2] ?? ""}`;
      for (const look of BUILDING_3D_ART[type] ?? []) {
        if (BEYOND_FLASH[type]?.includes(look.from)) continue;
        const flash = flashLooks(type).find((one) => one[0] === look.from);
        // Flash's building at rest is its top and its strips' first cells (the Hatchery's roof is all strip).
        const boxes: Box[] = [];
        const top = flash?.[1];
        if (top) boxes.push(drawn(flashFolder + top[0], top[1], top[2], top[3], top[4]));
        for (const [file, x, y, width, height] of flash?.[7] ?? []) {
          boxes.push(drawn(flashFolder + file, x, y, width, height));
        }
        const want = union(boxes);
        // The 3D top is cut to what it draws, to the whole 1x px, so its file's box is its building.
        const [file, x, y] = look.top;
        const [width, height] = webpSize(`${ASSETS}${artFolder(type) ?? ""}${file}`);
        const got: Box = [x, y, x + width / 2, y + height / 2];
        const name = `type ${type} look ${look.from}`;
        // Fitted to Flash's outline: every edge within a few pixels, but for the few where the model itself is
        // bigger than Flash's picture (its foot and body still where Flash's are).
        const slack = WIDER[`${type}:${look.from}`] ?? [6, 6, 6, 6];
        if ([0, 1, 2, 3].some((side) => Math.abs((got[side] ?? 0) - (want[side] ?? 0)) > (slack[side] ?? 6))) {
          off.push(`${name}: 3D ${got.join(",")} vs Flash ${want.join(",")}`);
        }
        expect(look.lift, name).toBe(0);
      }
    }
    expect(off).toEqual([]);
  });

  it("show their own 3D damaged and destroyed looks, standing still", () => {
    for (const type of TYPES.filter((one) => !NO_RUIN.includes(one) && !TRAPS.includes(one) && !FLASH_RUBBLE.includes(one))) {
      const folder = `/assets/${artFolder(type) ?? ""}`;
      for (const look of BUILDING_3D_ART[type] ?? []) {
        const name = `type ${type} look ${look.from}`;
        expect(look.damaged, name).toBeDefined();
        expect(look.destroyed, name).toBeDefined();
        for (const [state, ruin] of [[ArtState.DAMAGED, look.damaged], [ArtState.DESTROYED, look.destroyed]] as const) {
          const art = resolveArt(type, look.from, state);
          expect(art?.top.url, name).toBe(`${folder}${ruin?.top[0] ?? ""}`);
          expect(art?.shadow?.url ?? null, name).toBe(ruin?.shadow ? `${folder}${ruin.shadow[0]}` : null);
          expect(art?.anims).toEqual([]);
          expect(art?.still).toBeUndefined();
        }
      }
    }
    // Like Flash's, one rubble pile for all of a building's looks: the Goo Factory's from its third.
    expect(resolveArt(4, 10, ArtState.DESTROYED)?.top.url).toBe("/assets/buildings/goofactory.v2/top.3d3.destroyed@2x.webp");
    // The Classic look keeps Flash's.
    setClassicLook(true);
    expect(resolveArt(4, 10, ArtState.DESTROYED)?.top.url).toBe("/assets/buildings/goofactory.v2/top.destroyed.png");
  });

  it("give the Control Center's levels 2 and 3 their own looks, whole, damaged and wrecked, outposts too; Classic Flash's", () => {
    const folder = "/assets/buildings/hatcherycontrolcenter/";
    for (const kind of ["main", "outpost"] as const) {
      for (const [level, n] of [[1, 1], [2, 2], [3, 3], [4, 3]] as const) {
        const name = `${kind} level ${level}`;
        expect(resolveArt(16, level, ArtState.DEFAULT, kind)?.top.url, name).toBe(`${folder}top.3d${n}@2x.webp`);
        expect(resolveArt(16, level, ArtState.DEFAULT, kind)?.shadow?.url, name).toBe(`${folder}shadow.3d${n}.jpg`);
        expect(resolveArt(16, level, ArtState.DAMAGED, kind)?.top.url, name).toBe(`${folder}top.3d${n}.damaged@2x.webp`);
        expect(resolveArt(16, level, ArtState.DESTROYED, kind)?.top.url, name).toBe(`${folder}top.3d${n}.destroyed@2x.webp`);
        expect(resolveArt(16, level, ArtState.DESTROYED, kind)?.shadow?.url, name).toBe(`${folder}shadow.3d${n}.destroyed.jpg`);
      }
    }
    // Each is cut to what it draws and stands on the same foot as level 1: taller, never off to one side.
    const feet = (BUILDING_3D_ART[16] ?? []).map((look) => {
      const [file, x, y] = look.top;
      const [width, height] = webpSize(`${ASSETS}buildings/hatcherycontrolcenter/${file}`);
      return [x + width / 4, y + height / 2];
    });
    for (const [middle, foot] of feet) {
      expect(Math.abs((middle ?? 0) - (feet[0]?.[0] ?? 0))).toBeLessThanOrEqual(4);
      expect(Math.abs((foot ?? 0) - (feet[0]?.[1] ?? 0))).toBeLessThanOrEqual(4);
    }
    setClassicLook(true);
    for (const level of [1, 2, 3]) {
      expect(resolveArt(16, level, ArtState.DEFAULT)?.top.url).toBe(`${folder}top.1.png`);
      expect(resolveArt(16, level, ArtState.DAMAGED)?.top.url).toBe(`${folder}top.1.damaged.png`);
      expect(resolveArt(16, level, ArtState.DESTROYED)?.top.url).toBe(`${folder}top.1.destroyed.png`);
    }
  });

  it("show the traps fired in 3D once they go off, and Flash's traps with the Classic look", () => {
    for (const type of TRAPS) {
      const folder = `/assets/${artFolder(type) ?? ""}`;
      const [look] = BUILDING_3D_ART[type] ?? [];
      expect(look?.damaged, `type ${type}`).toBeUndefined();
      expect(resolveArt(type, 1, ArtState.DEFAULT)?.top.url).toBe(`${folder}top.3d1@2x.webp`);
      expect(resolveArt(type, 1, ArtState.DESTROYED)?.top.url).toBe(`${folder}top.3d1.destroyed@2x.webp`);
    }
    // the fired Heavy Trap's shut jaws cast a shadow; the fired Booby Trap is only flat spikes on a scorch, so none
    expect(resolveArt(117, 1, ArtState.DESTROYED)?.shadow?.url).toBe("/assets/buildings/heavytrap/shadow.3d1.destroyed.jpg");
    expect(resolveArt(24, 1, ArtState.DESTROYED)?.shadow ?? null).toBeNull();
    setClassicLook(true);
    expect(resolveArt(24, 1, ArtState.DESTROYED)?.top.url).toBe("/assets/buildings/boobytrap/top.1.destroyed.png");
    expect(resolveArt(117, 1, ArtState.DEFAULT)?.top.url).toBe("/assets/buildings/heavytrap/top.1.png");
  });

  it("without 3D ruins (the General Store) keep the picture when damaged and fall to the Flash rubble", () => {
    for (const type of NO_RUIN) {
      const healthy = resolveArt(type, 1, ArtState.DEFAULT);
      expect(resolveArt(type, 1, ArtState.DAMAGED)?.top.url).toBe(healthy?.top.url);
      const ruin = resolveArt(type, 1, ArtState.DESTROYED);
      expect(ruin?.top.url).toBe(`/assets/${artFolder(type) ?? ""}${flashLooks(type)[0]?.[3]?.[0] ?? ""}`);
    }
  });

  it("give the Siege Factory its one 3D look, an idle cell with no smoke, then Flash's 35 cells while it builds", () => {
    const folder = "/assets/buildings/siegefactory/";
    expect((BUILDING_3D_ART[133] ?? []).map((look) => look.from)).toEqual([1]);
    expect(flashLooks(133)[0]?.[7]?.map((strip) => strip[5])).toEqual([35]);
    for (const level of [1, 2]) {
      const art = resolveArt(133, level, ArtState.DEFAULT);
      const name = `level ${level}`;
      // The body (standing in its haze) under one strip: its idle cell first (`rest`), then the 35-cell loop.
      expect(art?.topIsAnim, name).toBe(false);
      expect(art?.top.url, name).toBe(`${folder}body.3d1@2x.webp`);
      expect(art?.still?.url, name).toBe(`${folder}top.3d1@2x.webp`);
      expect(art?.shadow?.url, name).toBe(`${folder}shadow.3d1.jpg`);
      expect(art?.anims.map(({ url, frames, columns, rest }) => ({ url, frames, columns, rest })), name).toEqual([
        { url: `${folder}anim.3d1@2x.webp`, frames: 36, columns: 16, rest: 1 },
      ]);
      // Its own damaged still; Flash's rubble, and its shadow, when destroyed.
      const damaged = resolveArt(133, level, ArtState.DAMAGED);
      expect(damaged?.top.url, name).toBe(`${folder}top.3d1.damaged@2x.webp`);
      expect(damaged?.shadow?.url, name).toBe(`${folder}shadow.3d1.damaged.jpg`);
      expect(damaged?.anims, name).toEqual([]);
      const destroyed = resolveArt(133, level, ArtState.DESTROYED);
      expect(destroyed?.top.url, name).toBe(`${folder}top.1.destroyed.png`);
      expect(destroyed?.shadow?.url, name).toBe(`${folder}shadow.1.jpg`);
    }
    // The Classic look keeps Flash's pictures and its strip, with no idle cell.
    setClassicLook(true);
    const classic = resolveArt(133, 1, ArtState.DEFAULT);
    expect(classic?.top.url).toBe(`${folder}top.1.v3.png`);
    expect(classic?.anims.map((anim) => [anim.frames, anim.rest])).toEqual([[35, undefined]]);
  });

  it("give the Siege Works its one 3D look, its rocker, chain and bellows in one strip of Flash's 60 cells", () => {
    const folder = "/assets/buildings/siegelab/";
    expect((BUILDING_3D_ART[134] ?? []).map((look) => look.from)).toEqual([1]);
    for (const level of [1, 5, 10]) {
      const art = resolveArt(134, level, ArtState.DEFAULT);
      const name = `level ${level}`;
      // The body under one strip of moving parts: Flash's three 60-cell strips (`anim1` to `anim3`) as one.
      expect(flashLooks(134)[0]?.[7]?.map((strip) => strip[5])).toEqual([60, 60, 60]);
      expect(art?.topIsAnim, name).toBe(false);
      expect(art?.top.url, name).toBe(`${folder}body.3d1@2x.webp`);
      expect(art?.still?.url, name).toBe(`${folder}top.3d1@2x.webp`);
      expect(art?.shadow?.url, name).toBe(`${folder}shadow.3d1.jpg`);
      expect(art?.anims.map(({ url, frames, columns }) => ({ url, frames, columns })), name).toEqual([
        { url: `${folder}anim.3d1@2x.webp`, frames: 60, columns: 21 },
      ]);
      // Its own damaged still; Flash's rubble, and its shadow, when destroyed.
      const damaged = resolveArt(134, level, ArtState.DAMAGED);
      expect(damaged?.top.url, name).toBe(`${folder}top.3d1.damaged@2x.webp`);
      expect(damaged?.shadow?.url, name).toBe(`${folder}shadow.3d1.damaged.jpg`);
      expect(damaged?.anims, name).toEqual([]);
      const destroyed = resolveArt(134, level, ArtState.DESTROYED);
      expect(destroyed?.top.url, name).toBe(`${folder}top.1.destroyed.png`);
      expect(destroyed?.shadow?.url, name).toBe(`${folder}shadow.1.jpg`);
    }
    // The Classic look keeps Flash's pictures and its three strips.
    setClassicLook(true);
    expect(resolveArt(134, 1, ArtState.DEFAULT)?.top.url).toBe(`${folder}top.1.v6.png`);
    expect(resolveArt(134, 1, ArtState.DEFAULT)?.anims.map((anim) => anim.frames)).toEqual([60, 60, 60]);
    expect(resolveArt(134, 1, ArtState.DAMAGED)?.top.url).toBe(`${folder}top.1.damaged.v4.png`);
  });

  it("give the Inferno's Blocks their own 3D looks in an Inferno yard, from the Inferno's folder", () => {
    const looks = INFERNO_BUILDING_3D_ART[17] ?? [];
    expect(looks.map((look) => look.from)).toEqual([1, 2, 3, 4, 5]);
    for (const level of [1, 2, 3, 4, 5]) {
      const look = [...looks].reverse().find((one) => one.from <= level);
      const art = resolveArt(17, level, ArtState.DEFAULT, "inferno");
      expect(art?.top.url, `level ${level}`).toBe(`/assets/buildings/iwalls/${look?.top[0] ?? ""}`);
      expect(resolveArt(17, level, ArtState.DESTROYED, "inferno")?.top.url).toBe(
        `/assets/buildings/iwalls/${look?.destroyed?.top[0] ?? ""}`,
      );
    }
    // The first casts no shadow.
    expect(resolveArt(17, 1, ArtState.DEFAULT, "inferno")?.shadow).toBeNull();
    setClassicLook(true);
    expect(resolveArt(17, 1, ArtState.DEFAULT, "inferno")?.top.url).toBe("/assets/buildings/iwalls/top.1.v2.png");
  });

  it("give the Inferno's Incubator Control Centre look C, its idle loop then its working loop in one strip", () => {
    const art = resolveArt(16, 1, ArtState.DEFAULT, "inferno");
    expect(art?.name).toBe("Incubator Control Centre");
    const folder = "/assets/buildings/hatcherycontrolcenter/";
    // Every cell is the whole building: the top is cell 0, the still the icons' picture.
    expect(art?.topIsAnim).toBe(true);
    expect(art?.top.url).toBe(`${folder}anim.i3d1@2x.webp`);
    expect(art?.still?.url).toBe(`${folder}top.i3d1@2x.webp`);
    expect(art?.shadow?.url).toBe(`${folder}shadow.i3d1.jpg`);
    expect(art?.anims.map(({ frames, columns, rest }) => ({ frames, columns, rest }))).toEqual([
      { frames: 96, columns: 15, rest: 32 },
    ]);
    // No 3D ruins of its own yet: the whole look when damaged, Flash's HCC rubble when destroyed.
    expect(resolveArt(16, 1, ArtState.DAMAGED, "inferno")?.top.url).toBe(`${folder}anim.i3d1@2x.webp`);
    expect(resolveArt(16, 1, ArtState.DESTROYED, "inferno")?.top.url).toBe(`${folder}top.1.destroyed.png`);
    // The main yard's HCC keeps its own 3D look; the Classic look is Flash's HCC in both.
    expect(resolveArt(16, 1, ArtState.DEFAULT, "main")?.top.url).toBe(`${folder}top.3d1@2x.webp`);
    setClassicLook(true);
    expect(resolveArt(16, 1, ArtState.DEFAULT, "inferno")?.top.url).toBe(`${folder}top.1.png`);
    expect(resolveArt(16, 1, ArtState.DEFAULT, "inferno")?.anims).toEqual([]);
  });

  it("give the Inferno's Strongbox its one 3D look, whole cells that run only while it unlocks, on Flash's spot", () => {
    const folder = "/assets/buildings/imonsterlab/";
    expect((INFERNO_BUILDING_3D_ART[8] ?? []).map((look) => look.from)).toEqual([1]);
    for (const level of [1, 2, 3, 4]) {
      const art = resolveArt(8, level, ArtState.DEFAULT, "inferno");
      const name = `level ${level}`;
      expect(art?.name, name).toBe("Strongbox");
      // Every cell is the whole building: the top is cell 0 (what it holds at rest), the still the icons' picture.
      expect(art?.topIsAnim, name).toBe(true);
      expect(art?.top.url, name).toBe(`${folder}anim.3d1@2x.webp`);
      expect(art?.top.frame, name).toEqual({ width: 115, height: 127 });
      expect(art?.still?.url, name).toBe(`${folder}top.3d1@2x.webp`);
      expect(art?.shadow?.url, name).toBe(`${folder}shadow.3d1.jpg`);
      // At rest it holds cell 0 (`home`): it starts there and goes back there when the unlock ends.
      expect(art?.anims.map(({ url, frames, columns, rest, home }) => ({ url, frames, columns, rest, home })), name).toEqual([
        { url: `${folder}anim.3d1@2x.webp`, frames: 30, columns: 17, rest: undefined, home: true },
      ]);
      // Flash has no damaged or destroyed picture for it: the whole look when damaged (the yard tints it), and
      // the 3D still when destroyed, never Flash's painting.
      expect(resolveArt(8, level, ArtState.DAMAGED, "inferno")?.top.url, name).toBe(`${folder}anim.3d1@2x.webp`);
      const destroyed = resolveArt(8, level, ArtState.DESTROYED, "inferno");
      expect(destroyed?.top.url, name).toBe(`${folder}top.3d1@2x.webp`);
      expect(destroyed?.shadow?.url, name).toBe(`${folder}shadow.3d1.jpg`);
      expect(destroyed?.anims, name).toEqual([]);
    }
    // It stands where Flash's does: Flash's at rest is its top (the cage) and cell 0 of its strip (the lock).
    const flashFolder = `${ASSETS}buildings/imonsterlab/`;
    const want = union([drawn(`${flashFolder}top.1.v2.png`, -56, 8), drawn(`${flashFolder}anim.1.v2.png`, -42, -41, 86, 88)]);
    const [file, x, y] = INFERNO_BUILDING_3D_ART[8]?.[0]?.top ?? ["", 0, 0];
    const [width, height] = webpSize(`${flashFolder}${file}`);
    const got: Box = [x, y, x + width / 2, y + height / 2];
    for (const side of [0, 1, 2, 3]) expect(Math.abs((got[side] ?? 0) - (want[side] ?? 0)), `side ${side}`).toBeLessThanOrEqual(2);
    // The main yard's Monster Locker keeps its own 3D look; the Classic look is Flash's Strongbox.
    expect(resolveArt(8, 1, ArtState.DEFAULT, "main")?.top.url).toContain("/assets/buildings/monsterlocker/");
    setClassicLook(true);
    expect(resolveArt(8, 1, ArtState.DEFAULT, "inferno")?.top.url).toBe(`${folder}top.1.v2.png`);
    expect(resolveArt(8, 1, ArtState.DEFAULT, "inferno")?.anims.map(({ url, frames }) => ({ url, frames }))).toEqual([
      // Repacked into a grid of 8 a row, as Flash's one row is 5504 px wide (`GRID_REPACKS`).
      { url: `${folder}anim.1.v2.g8.webp`, frames: 31 },
    ]);
  });

  it("give the Inferno's Academy Flash's two looks in 3D, its drill, cogs and pillars over a still body", () => {
    const folder = "/assets/buildings/iacademy/";
    expect((INFERNO_BUILDING_3D_ART[26] ?? []).map((look) => look.from)).toEqual([1, 2]);
    expect(26 in INFERNO_PAINTED_BUILDING_ART).toBe(false);
    for (const [level, tag, frames, columns] of [[1, "3d1", 44, 32], [2, "3d2", 47, 23], [4, "3d2", 47, 23]] as const) {
      const art = resolveArt(26, level, ArtState.DEFAULT, "inferno");
      const name = `level ${level}`;
      // The body under one strip of moving parts, in the cell counts of Flash's own (commented-out) strips.
      expect(art?.topIsAnim, name).toBe(false);
      expect(art?.top.url, name).toBe(`${folder}body.${tag}@2x.webp`);
      expect(art?.still?.url, name).toBe(`${folder}top.${tag}@2x.webp`);
      expect(art?.shadow?.url, name).toBe(`${folder}shadow.${tag}.jpg`);
      expect(art?.anims.map(({ url, frames: n, columns: c }) => ({ url, frames: n, columns: c })), name).toEqual([
        { url: `${folder}anim.${tag}@2x.webp`, frames, columns },
      ]);
      // Its own damaged still; the painted rubble when destroyed.
      expect(resolveArt(26, level, ArtState.DAMAGED, "inferno")?.top.url, name).toBe(`${folder}top.${tag}.damaged@2x.webp`);
      expect(resolveArt(26, level, ArtState.DESTROYED, "inferno")?.top.url, name).toBe(
        `${folder}top.c${tag.slice(2)}.destroyed@2x.webp`,
      );
    }
    // The Classic look keeps Flash's pictures; the main yard's Academy keeps its own 3D.
    setClassicLook(true);
    expect(resolveArt(26, 1, ArtState.DEFAULT, "inferno")?.top.url).toBe(`${folder}top.1.png`);
    setClassicLook(false);
    expect(resolveArt(26, 1, ArtState.DEFAULT, "main")?.top.url).toContain("/assets/buildings/academy/");
  });

  it("give the Inferno's Incubator its one 3D look, its brood, hose and smoke over a still body in Flash's 50 cells", () => {
    const folder = "/assets/buildings/ihatchery/";
    expect((INFERNO_BUILDING_3D_ART[13] ?? []).map((look) => look.from)).toEqual([1]);
    for (const level of [1, 2, 3]) {
      const art = resolveArt(13, level, ArtState.DEFAULT, "inferno");
      const name = `level ${level}`;
      expect(art?.name, name).toBe("Incubator");
      // The body under one strip of moving parts; the still (body and cell 0, no smoke) for the icons.
      expect(art?.topIsAnim, name).toBe(false);
      expect(art?.top.url, name).toBe(`${folder}body.3d1@2x.webp`);
      expect(art?.still?.url, name).toBe(`${folder}top.3d1@2x.webp`);
      expect(art?.shadow?.url, name).toBe(`${folder}shadow.3d1.jpg`);
      expect(art?.anims.map(({ url, frames, columns }) => ({ url, frames, columns })), name).toEqual([
        { url: `${folder}anim.3d1@2x.webp`, frames: 50, columns: 24 },
      ]);
      // Its own damaged still, standing still; destroyed is Flash's rubble, as every other 3D building's.
      const damaged = resolveArt(13, level, ArtState.DAMAGED, "inferno");
      expect(damaged?.top.url, name).toBe(`${folder}top.3d1.damaged@2x.webp`);
      expect(damaged?.shadow?.url, name).toBe(`${folder}shadow.3d1.damaged.jpg`);
      expect(damaged?.anims, name).toEqual([]);
      const destroyed = resolveArt(13, level, ArtState.DESTROYED, "inferno");
      expect(destroyed?.top.url, name).toBe(`${folder}top.1.destroyed.v2.png`);
      expect(destroyed?.anims, name).toEqual([]);
    }
    // It runs as Flash's hatchery: only while a monster hatches, from cell 0, and back to cell 0 (the approved
    // still, no smoke) when it stops.
    expect(animPolicy(13)?.work).toBe(WorkKind.HATCH);
    expect(animPolicy(13)?.restOnIdle).toBe(true);
    expect(startFrame(animPolicy(13)!, 50, 1234)).toBe(0);
    // It stands where Flash's does: Flash's at rest is its top and the first cells of its two strips.
    const flashFolder = `${ASSETS}buildings/ihatchery/`;
    const want = union([
      drawn(`${flashFolder}top.1.v2.png`, -55, -28),
      drawn(`${flashFolder}anim.1.v2.png`, -48, -45, 33, 78),
      drawn(`${flashFolder}anim.2.v2.png`, 4, 13.5, 27, 31),
    ]);
    const [file, x, y] = INFERNO_BUILDING_3D_ART[13]?.[0]?.top ?? ["", 0, 0];
    const [width, height] = webpSize(`${flashFolder}${file}`);
    const got: Box = [x, y, x + width / 2, y + height / 2];
    for (const side of [0, 1, 2, 3]) expect(Math.abs((got[side] ?? 0) - (want[side] ?? 0)), `side ${side}`).toBeLessThanOrEqual(6);
    // The main yard's Hatchery keeps its own 3D look; the Classic look is Flash's Incubator and its two strips.
    expect(resolveArt(13, 1, ArtState.DEFAULT, "main")?.top.url).toContain("/assets/buildings/hatchery/");
    setClassicLook(true);
    expect(resolveArt(13, 1, ArtState.DEFAULT, "inferno")?.top.url).toBe(`${folder}top.1.v2.png`);
    expect(resolveArt(13, 1, ArtState.DEFAULT, "inferno")?.anims.map(({ url, frames }) => ({ url, frames }))).toEqual([
      { url: `${folder}anim.1.v2.png`, frames: 50 },
      { url: `${folder}anim.2.v2.png`, frames: 50 },
    ]);
  });

  it("give the Inferno's Bone Cruncher its three 3D tiers, from levels 3 and 7, its bones crunching in 36 cells", () => {
    const folder = "/assets/buildings/iboneharvester/";
    const looks = INFERNO_BUILDING_3D_ART[1] ?? [];
    expect(looks.map((look) => look.from)).toEqual([1, 3, 7]);
    for (const level of [1, 2, 3, 6, 7, 10]) {
      const look = [...looks].reverse().find((one) => one.from <= level);
      const art = resolveArt(1, level, ArtState.DEFAULT, "inferno");
      const name = `level ${level}`;
      expect(art?.name, name).toBe("Bone Cruncher");
      // The moving parts go over a body without them; the top is the still for the icons.
      expect(art?.top.url, name).toBe(`${folder}${look?.anim?.body?.[0] ?? ""}`);
      expect(art?.still?.url, name).toBe(`${folder}${look?.top[0] ?? ""}`);
      expect(art?.shadow?.url, name).toBe(`${folder}${look?.shadow?.[0] ?? ""}`);
      expect(art?.anims.map(({ url, frames }) => ({ url, frames })), name).toEqual([
        { url: `${folder}${look?.anim?.strip[0] ?? ""}`, frames: 36 },
      ]);
    }
    // No 3D ruins of its own yet: the whole look when damaged, Flash's rubble when destroyed.
    expect(resolveArt(1, 1, ArtState.DAMAGED, "inferno")?.top.url).toBe(`${folder}body.3d1@2x.webp`);
    expect(resolveArt(1, 1, ArtState.DESTROYED, "inferno")?.top.url).toBe(`${folder}top.1.destroyed.v2.png`);
    // The main yard's Twig Snapper keeps its own 3D look; the Classic look is Flash's Bone Cruncher.
    expect(resolveArt(1, 7, ArtState.DEFAULT, "main")?.top.url).toBe("/assets/buildings/twigsnapper.v2/body.3d6@2x.webp");
    setClassicLook(true);
    expect(resolveArt(1, 1, ArtState.DEFAULT, "inferno")?.top.url).toBe(`${folder}top.1.v2.png`);
    expect(resolveArt(1, 7, ArtState.DEFAULT, "inferno")?.top.url).toBe(`${folder}top.2.png`);
  });

  it("give the Inferno's Coal Extractor its three 3D tiers, from levels 3 and 7, in Flash's 47 and 45 cells", () => {
    const folder = "/assets/buildings/icoalproducer/";
    const looks = INFERNO_BUILDING_3D_ART[2] ?? [];
    expect(looks.map((look) => look.from)).toEqual([1, 3, 7]);
    for (const level of [1, 2, 3, 6, 7, 10]) {
      const look = [...looks].reverse().find((one) => one.from <= level);
      const art = resolveArt(2, level, ArtState.DEFAULT, "inferno");
      const name = `level ${level}`;
      expect(art?.top.url, name).toBe(`${folder}${look?.anim?.body?.[0] ?? ""}`);
      expect(art?.still?.url, name).toBe(`${folder}${look?.top[0] ?? ""}`);
      expect(art?.shadow?.url, name).toBe(`${folder}${look?.shadow?.[0] ?? ""}`);
      expect(art?.anims.map(({ url, frames }) => ({ url, frames })), name).toEqual([
        { url: `${folder}${look?.anim?.strip[0] ?? ""}`, frames: level < 3 ? 47 : 45 },
      ]);
    }
    // Each tier has its own 3D damaged still; destroyed is Flash's rubble, as every other 3D building's.
    for (const [level, tier] of [[1, 1], [2, 1], [3, 3], [6, 3], [7, 7], [10, 7]] as const) {
      const damaged = resolveArt(2, level, ArtState.DAMAGED, "inferno");
      expect(damaged?.top.url, `level ${level}`).toBe(`${folder}top.3d${tier}.damaged@2x.webp`);
      expect(damaged?.shadow?.url, `level ${level}`).toBe(`${folder}shadow.3d${tier}.damaged.jpg`);
      const destroyed = resolveArt(2, level, ArtState.DESTROYED, "inferno");
      expect(destroyed?.top.url, `level ${level}`).toBe(`${folder}${level < 3 ? "top.1.destroyed.v2.png" : "top.2.destroyed.png"}`);
    }
    // The main yard's Pebble Shiner keeps its own 3D look; the Classic look is Flash's Coal Extractor.
    expect(resolveArt(2, 7, ArtState.DEFAULT, "main")?.top.url).toBe("/assets/buildings/pebbleshiner.v2/body.3d6@2x.webp");
    setClassicLook(true);
    expect(resolveArt(2, 1, ArtState.DEFAULT, "inferno")?.top.url).toBe(`${folder}top.1.v2.png`);
    expect(resolveArt(2, 7, ArtState.DEFAULT, "inferno")?.top.url).toBe(`${folder}top.2.png`);
  });

  it("give the Inferno's Sulfur Swirler its three 3D tiers, from levels 3 and 7, in Flash's 51 and 45 cells", () => {
    const folder = "/assets/buildings/isulpherproducer/";
    const looks = INFERNO_BUILDING_3D_ART[3] ?? [];
    expect(looks.map((look) => look.from)).toEqual([1, 3, 7]);
    for (const level of [1, 2, 3, 6, 7, 10]) {
      const look = [...looks].reverse().find((one) => one.from <= level);
      const art = resolveArt(3, level, ArtState.DEFAULT, "inferno");
      const name = `level ${level}`;
      expect(art?.name, name).toBe("Sulfur Swirler");
      expect(art?.top.url, name).toBe(`${folder}${look?.anim?.body?.[0] ?? ""}`);
      expect(art?.still?.url, name).toBe(`${folder}${look?.top[0] ?? ""}`);
      expect(art?.shadow?.url, name).toBe(`${folder}${look?.shadow?.[0] ?? ""}`);
      expect(art?.anims.map(({ url, frames }) => ({ url, frames })), name).toEqual([
        { url: `${folder}${look?.anim?.strip[0] ?? ""}`, frames: level < 3 ? 51 : 45 },
      ]);
    }
    // Each tier has its own 3D damaged still; destroyed is Flash's rubble, as every other 3D building's.
    for (const [level, tier] of [[1, 1], [2, 1], [3, 3], [6, 3], [7, 7], [10, 7]] as const) {
      const damaged = resolveArt(3, level, ArtState.DAMAGED, "inferno");
      expect(damaged?.top.url, `level ${level}`).toBe(`${folder}top.3d${tier}.damaged@2x.webp`);
      expect(damaged?.anims, `level ${level}`).toEqual([]);
      expect(damaged?.shadow?.url, `level ${level}`).toBe(`${folder}shadow.3d${tier}.damaged.jpg`);
      const destroyed = resolveArt(3, level, ArtState.DESTROYED, "inferno");
      expect(destroyed?.top.url, `level ${level}`).toBe(`${folder}${level < 3 ? "top.1.destroyed.v2.png" : "top.2.destroyed.png"}`);
    }
    // The main yard's Putty Squisher keeps its own 3D look; the Classic look is Flash's Sulfur Swirler.
    expect(resolveArt(3, 7, ArtState.DEFAULT, "main")?.top.url).toBe("/assets/buildings/puttysquisher.v2/body.3d6@2x.webp");
    setClassicLook(true);
    expect(resolveArt(3, 1, ArtState.DEFAULT, "inferno")?.top.url).toBe(`${folder}top.1.v2.png`);
    expect(resolveArt(3, 7, ArtState.DEFAULT, "inferno")?.top.url).toBe(`${folder}top.2.png`);
  });

  it("give the Inferno's Magma Pump its three 3D tiers, from levels 3 and 7, in Flash's 49 cells", () => {
    const folder = "/assets/buildings/imagmaproducer/";
    const looks = INFERNO_BUILDING_3D_ART[4] ?? [];
    expect(looks.map((look) => look.from)).toEqual([1, 3, 7]);
    for (const level of [1, 2, 3, 6, 7, 10]) {
      const look = [...looks].reverse().find((one) => one.from <= level);
      const art = resolveArt(4, level, ArtState.DEFAULT, "inferno");
      const name = `level ${level}`;
      expect(art?.name, name).toBe("Magma Pump");
      expect(art?.top.url, name).toBe(`${folder}${look?.anim?.body?.[0] ?? ""}`);
      expect(art?.still?.url, name).toBe(`${folder}${look?.top[0] ?? ""}`);
      expect(art?.shadow?.url, name).toBe(`${folder}${look?.shadow?.[0] ?? ""}`);
      expect(art?.anims.map(({ url, frames }) => ({ url, frames })), name).toEqual([
        { url: `${folder}${look?.anim?.strip[0] ?? ""}`, frames: 49 },
      ]);
    }
    // Each tier has its own 3D damaged still; destroyed is Flash's rubble, as every other 3D building's.
    for (const [level, tier] of [[1, 1], [2, 1], [3, 3], [6, 3], [7, 7], [10, 7]] as const) {
      const damaged = resolveArt(4, level, ArtState.DAMAGED, "inferno");
      expect(damaged?.top.url, `level ${level}`).toBe(`${folder}top.3d${tier}.damaged@2x.webp`);
      expect(damaged?.anims, `level ${level}`).toEqual([]);
      expect(damaged?.shadow?.url, `level ${level}`).toBe(`${folder}shadow.3d${tier}.damaged.jpg`);
      const destroyed = resolveArt(4, level, ArtState.DESTROYED, "inferno");
      expect(destroyed?.top.url, `level ${level}`).toBe(`${folder}top.1.destroyed.v2.png`);
    }
    // The main yard's Goo Factory keeps its own 3D look; the Classic look is Flash's Magma Pump.
    expect(resolveArt(4, 7, ArtState.DEFAULT, "main")?.top.url).toContain("/assets/buildings/goofactory");
    setClassicLook(true);
    expect(resolveArt(4, 1, ArtState.DEFAULT, "inferno")?.top.url).toBe(`${folder}top.1.v2.png`);
    expect(resolveArt(4, 7, ArtState.DEFAULT, "inferno")?.top.url).toBe(`${folder}top.1.v2.png`);
  });

  it("give the Inferno's General Store look E in 3D, its lava glowing in 32 cells over a still body, with its own ruins", () => {
    const STORE = 12;
    const root = "/assets/buildings/generalstore/";
    const folder = `${ASSETS}buildings/generalstore/`;
    expect((INFERNO_BUILDING_3D_ART[STORE] ?? []).map((look) => look.from)).toEqual([1]);
    expect(STORE in INFERNO_PAINTED_BUILDING_ART).toBe(false);
    const [look] = INFERNO_BUILDING_3D_ART[STORE] ?? [];
    const art = resolveArt(STORE, 1, ArtState.DEFAULT, "inferno");
    expect(art?.name).toBe("General Store");
    // The body under one strip of its glowing places; the still for the icons.
    expect(art?.topIsAnim).toBe(false);
    expect(art?.top.url).toBe(`${root}body.i3d1@2x.webp`);
    expect(art?.still?.url).toBe(`${root}top.i3d1@2x.webp`);
    expect(art?.shadow?.url).toBe(`${root}shadow.i3d1.jpg`);
    expect(art?.anims.map(({ url, frames, columns }) => ({ url, frames, columns }))).toEqual([
      { url: `${root}anim.i3d1@2x.webp`, frames: 32, columns: 31 },
    ]);
    // Every file on disk; the strip as big as its cells, each an even number of game px (so it has a @1.5x copy).
    const [strip, , , cellWidth, cellHeight, cells] = look?.anim?.strip ?? ["", 0, 0, 0, 0, 0];
    const rows = Math.ceil(cells / (look?.anim?.columns ?? cells));
    expect(webpSize(folder + strip)).toEqual([cellWidth * 2 * (look?.anim?.columns ?? cells), cellHeight * 2 * rows]);
    expect([cellWidth % 2, cellHeight % 2]).toEqual([0, 0]);
    for (const file of [look?.top[0], look?.shadow?.[0], look?.anim?.body?.[0], look?.damaged?.top[0],
      look?.damaged?.shadow?.[0], look?.destroyed?.top[0], look?.destroyed?.shadow?.[0]]) {
      expect(existsSync(folder + (file ?? "")), file).toBe(true);
    }
    // Its glow never stops, each store from a cell of its own; the surface's store has no strip to run.
    expect(animPolicy(STORE)?.ticksPerFrame).toBe(4);
    expect(animPolicy(STORE)?.work).toBeNull();
    expect(resolveArt(STORE, 1, ArtState.DEFAULT)?.anims).toEqual([]);
    // Its own damaged and destroyed looks, standing still.
    const damaged = resolveArt(STORE, 1, ArtState.DAMAGED, "inferno");
    expect(damaged?.top.url).toBe(`${root}top.i3d1.damaged@2x.webp`);
    expect(damaged?.shadow?.url).toBe(`${root}shadow.i3d1.damaged.jpg`);
    expect(damaged?.anims).toEqual([]);
    const destroyed = resolveArt(STORE, 1, ArtState.DESTROYED, "inferno");
    expect(destroyed?.top.url).toBe(`${root}top.i3d1.destroyed@2x.webp`);
    expect(destroyed?.shadow?.url).toBe(`${root}shadow.i3d1.destroyed.jpg`);
    expect(destroyed?.anims).toEqual([]);
    // It is the surface store's own model: it stands where the surface's Modern store does, its die's foot within
    // 4 px (its rubble lies a little lower) and centred within 4 px.
    const surface = tierArtFor(STORE, 1, "main")?.top ?? ["", 0, 0];
    expect(surface[0]).toBe("top.3d1@2x.webp");
    const top = look?.top ?? ["", 0, 0];
    const bottom = (one: readonly [string, number, number]): number => one[2] + webpSize(folder + one[0])[1] / 2;
    const centre = (one: readonly [string, number, number]): number => one[1] + webpSize(folder + one[0])[0] / 4;
    expect(Math.abs(bottom(top) - bottom(surface))).toBeLessThanOrEqual(4);
    expect(Math.abs(centre(top) - centre(surface))).toBeLessThanOrEqual(4);
    // The surface keeps its own 3D store and Flash's rubble; the Classic look is Flash's store in the Inferno too.
    expect(resolveArt(STORE, 1, ArtState.DEFAULT)?.top.url).toBe(`${root}top.3d1@2x.webp`);
    expect(resolveArt(STORE, 1, ArtState.DESTROYED)?.top.url).not.toContain("i3d");
    setClassicLook(true);
    expect(tierArtFor(STORE, 1, "inferno")).toBeNull();
    expect(resolveArt(STORE, 1, ArtState.DEFAULT, "inferno")?.top.url).toBe(`${root}top.1.png`);
    expect(resolveArt(STORE, 1, ArtState.DEFAULT, "inferno")?.anims).toEqual([]);
  });

  it("give the Inferno's General Store a build-menu picture of its own with the Modern look, Flash's flames with Classic", () => {
    const modern = buildPicture(12, "inferno", false);
    expect(modern.modern).toBe(true);
    expect(modern.url).toMatch(/\/buildingbuttons\/modern\/12\.inferno\.[0-9a-f]{8}\.webp$/);
    expect(existsSync(`${ASSETS}buildingbuttons/modern/${modern.url.split("/").at(-1)}`)).toBe(true);
    expect(buildPicture(12, "inferno", true)).toEqual({ url: "/assets/buildingbuttons/general_store.v2.jpg", modern: false });
    expect(existsSync(`${ASSETS}buildingbuttons/general_store.v2.jpg`)).toBe(true);
    expect(buildPicture(12, "main", true)).toEqual({ url: "/assets/buildingbuttons/12.jpg", modern: false });
  });

  it("give the Inferno's Monster Lab look E in 3D, three levels on one footprint, its brew moving in 24 cells over a still body", () => {
    const LAB = 116;
    const root = "/assets/buildings/monsterlab/";
    const folder = `${ASSETS}buildings/monsterlab/`;
    const looks = INFERNO_BUILDING_3D_ART[LAB] ?? [];
    expect(looks.map((look) => look.from)).toEqual([1, 2, 3]);
    expect(LAB in INFERNO_PAINTED_BUILDING_ART).toBe(false);
    const surface = tierArtFor(LAB, 1, "main")?.top ?? ["", 0, 0];
    expect(surface[0]).toBe("top.3d1@2x.webp");
    const bottom = (one: readonly [string, number, number]): number => one[2] + webpSize(folder + one[0])[1] / 2;
    const centre = (one: readonly [string, number, number]): number => one[1] + webpSize(folder + one[0])[0] / 4;
    for (const [i, look] of looks.entries()) {
      const level = i + 1;
      const art = resolveArt(LAB, level, ArtState.DEFAULT, "inferno");
      expect(art?.name).toBe("Infernal Lab");
      // The body under one strip of its moving parts; the still for the icons.
      expect(art?.topIsAnim).toBe(false);
      expect(art?.top.url).toBe(`${root}body.i3d${level}@2x.webp`);
      expect(art?.still?.url).toBe(`${root}top.i3d${level}@2x.webp`);
      expect(art?.shadow?.url).toBe(`${root}shadow.i3d${level}.jpg`);
      expect(art?.anims.map(({ url, frames, columns, home }) => ({ url, frames, columns, home }))).toEqual([
        { url: `${root}anim.i3d${level}@2x.webp`, frames: 24, columns: 15, home: true },
      ]);
      // Every file on disk; the strip as big as its cells, each an even number of game px (so it has a @1.5x copy).
      const [strip, , , cellWidth, cellHeight, cells] = look.anim?.strip ?? ["", 0, 0, 0, 0, 0];
      const rows = Math.ceil(cells / (look.anim?.columns ?? cells));
      expect(webpSize(folder + strip)).toEqual([cellWidth * 2 * (look.anim?.columns ?? cells), cellHeight * 2 * rows]);
      expect([cellWidth % 2, cellHeight % 2]).toEqual([0, 0]);
      for (const file of [look.top[0], look.shadow?.[0], look.anim?.body?.[0], look.damaged?.top[0],
        look.damaged?.shadow?.[0], look.destroyed?.top[0], look.destroyed?.shadow?.[0]]) {
        expect(existsSync(folder + (file ?? "")), file).toBe(true);
      }
      // It stands where the surface's Modern Lab does, every level on the same feet: foot within 4 px, centred
      // within 4 px.
      expect(Math.abs(bottom(look.top) - bottom(surface))).toBeLessThanOrEqual(4);
      expect(Math.abs(centre(look.top) - centre(surface))).toBeLessThanOrEqual(4);
      // Its own damaged look per level, and one ruin for all three, standing still.
      const damaged = resolveArt(LAB, level, ArtState.DAMAGED, "inferno");
      expect(damaged?.top.url).toBe(`${root}top.i3d${level}.damaged@2x.webp`);
      expect(damaged?.shadow?.url).toBe(`${root}shadow.i3d${level}.damaged.jpg`);
      expect(damaged?.anims).toEqual([]);
      const destroyed = resolveArt(LAB, level, ArtState.DESTROYED, "inferno");
      expect(destroyed?.top.url).toBe(`${root}top.i3d1.destroyed@2x.webp`);
      expect(destroyed?.shadow?.url).toBe(`${root}shadow.i3d1.destroyed.jpg`);
      expect(destroyed?.anims).toEqual([]);
    }
    // Levels 2 and 3 are level 1 plus parts on the same feet (level 3's lava channel and grate reach 2 px past them).
    expect(bottom(looks[1]!.top)).toBe(bottom(looks[0]!.top));
    expect(bottom(looks[2]!.top) - bottom(looks[0]!.top)).toBeGreaterThanOrEqual(0);
    expect(bottom(looks[2]!.top) - bottom(looks[0]!.top)).toBeLessThanOrEqual(4);
    // It moves only while it researches, as the surface Lab; from cell 0, and back to it when idle (`home`).
    expect(animPolicy(LAB)?.work).toBe(WorkKind.RESEARCH);
    // The surface keeps its own 3D Lab and its strips; the Classic look is Flash's Lab in the Inferno too.
    expect(resolveArt(LAB, 1, ArtState.DEFAULT)?.top.url).toBe(`${root}body.3d1@2x.webp`);
    expect(resolveArt(LAB, 3, ArtState.DESTROYED)?.top.url).not.toContain("i3d");
    setClassicLook(true);
    expect(tierArtFor(LAB, 1, "inferno")).toBeNull();
    const classic = resolveArt(LAB, 1, ArtState.DEFAULT, "inferno");
    expect(classic?.top.url).toBe(resolveArt(LAB, 1, ArtState.DEFAULT)?.top.url);
    expect(classic?.top.url).not.toContain("3d");
  });

  it("give the Inferno's Monster Lab a build-menu picture of its own with the Modern look", () => {
    const modern = buildPicture(116, "inferno", false);
    expect(modern.modern).toBe(true);
    expect(modern.url).toMatch(/\/buildingbuttons\/modern\/116\.inferno\.[0-9a-f]{8}\.webp$/);
    expect(existsSync(`${ASSETS}buildingbuttons/modern/${modern.url.split("/").at(-1)}`)).toBe(true);
    expect(buildPicture(116, "main", false).url).not.toBe(modern.url);
  });

  it("never show in an Inferno yard: the Inferno's own art there, even where it shares Flash's folder", () => {
    // (A type with an Inferno look of its own, 3D or painted, shows that one: the Resource Pod, 6, is painted.)
    for (const type of TYPES.filter((one) => !(one in INFERNO_BUILDING_3D_ART) && !(one in INFERNO_PAINTED_BUILDING_ART))) {
      for (const level of [1, 3, 6, 10]) {
        expect(tierArtFor(type, level, "inferno"), `type ${type} level ${level}`).toBeNull();
        const art = resolveArt(type, level, ArtState.DEFAULT, "inferno");
        if (!art) continue;
        expect(art.top.url, `type ${type} level ${level}`).not.toContain("3d");
        expect(art.still?.url ?? "", `type ${type} level ${level}`).not.toContain("3d");
      }
    }
    // The Compound is the Monster Housing's folder: Flash's housing picture there.
    expect(resolveArt(15, 1, ArtState.DEFAULT, "inferno")?.top.url).toBe(
      `/assets/${artFolder(15) ?? ""}${flashLooks(15)[0]?.[1]?.[0] ?? ""}`,
    );
    // Outposts are overworld yards: the 3D look there too.
    expect(resolveArt(15, 1, ArtState.DEFAULT, "outpost")?.top.url).toContain("/top.3d1@2x.webp");
  });
});
