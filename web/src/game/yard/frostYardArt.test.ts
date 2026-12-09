import { existsSync, readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { setClassicLook } from "@/game/classicLook";
import { ArtState, artTypes, resolveArt } from "./buildingArt";
import { FROST_YARD_ART, FROST_YARD_CLASSIC_ART, TOWN_HALL_ART, tierArtFor, type TierArt } from "./buildingArtTiers";

/**
 * A Frostmaw yard's own Town Hall (A "Glacier Dome") and Storage Silo (C "Tusk Cage"), owner 9 Dec 2026: every
 * Frostmaw yard of the Frozen Wasteland, the Ice Throne's (343) too, shows them at every level, in both looks and
 * all three states, and no player's own yard ever does.
 */

const ASSETS = new URL("../../../../server/public/assets/buildings/", import.meta.url);
const FOLDER: Record<number, string> = { 6: "storagesilo/", 14: "townhall/" };
const STATES = [ArtState.DEFAULT, ArtState.DAMAGED, ArtState.DESTROYED] as const;
const LEVELS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];

const filesOf = (look: TierArt): string[] => [
  look.top[0],
  ...(look.shadow ? [look.shadow[0]] : []),
  ...(look.damaged ? [look.damaged.top[0], ...(look.damaged.shadow ? [look.damaged.shadow[0]] : [])] : []),
  ...(look.destroyed ? [look.destroyed.top[0], ...(look.destroyed.shadow ? [look.destroyed.shadow[0]] : [])] : []),
];

/** A PNG's size from its `IHDR`, a WebP's from its `VP8X` / `VP8 ` / `VP8L` header. */
const pictureSize = (url: URL): [number, number] => {
  const bytes = readFileSync(url);
  if (bytes.toString("latin1", 1, 4) === "PNG") return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
  const chunk = bytes.toString("latin1", 12, 16);
  if (chunk === "VP8 ") return [bytes.readUInt16LE(26) & 0x3fff, bytes.readUInt16LE(28) & 0x3fff];
  if (chunk === "VP8L") {
    const bits = bytes.readUInt32LE(21);
    return [(bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1];
  }
  return [bytes.readUIntLE(24, 3) + 1, bytes.readUIntLE(27, 3) + 1];
};

/** Every picture `resolveArt` hands the yard for `type` in a `kind` yard, over all levels and states. */
const urlsDrawn = (type: number, kind: "main" | "inferno" | "frost"): string[] =>
  LEVELS.flatMap((level) =>
    STATES.flatMap((state) => {
      const art = resolveArt(type, level, state, kind);
      return art ? [art.top.url, ...(art.shadow ? [art.shadow.url] : []), ...art.anims.map((anim) => anim.url)] : [];
    }),
  );

afterEach(() => setClassicLook(false));

describe("a Frostmaw yard's own Town Hall and Silo", () => {
  it("has the Town Hall and the Silo, one look each for every level, in both looks", () => {
    for (const table of [FROST_YARD_ART, FROST_YARD_CLASSIC_ART]) {
      expect(Object.keys(table).map(Number).sort((a, b) => a - b)).toEqual([6, 14]);
      for (const looks of Object.values(table)) {
        expect(looks.map((look) => look.from)).toEqual([1]);
        expect(looks[0]?.damaged).toBeDefined();
        expect(looks[0]?.destroyed).toBeDefined();
      }
    }
  });

  it("has every file it names on disk, the Modern @2x pictures an even size and the Classic ones 1x like Flash's", () => {
    for (const [table, modern] of [[FROST_YARD_ART, true], [FROST_YARD_CLASSIC_ART, false]] as const) {
      for (const [type, looks] of Object.entries(table)) {
        for (const file of looks.flatMap(filesOf)) {
          const url = new URL(FOLDER[Number(type)] + file, ASSETS);
          expect(existsSync(url), url.pathname).toBe(true);
          expect(file).toContain(".frost");
          if (file.startsWith("top.")) {
            expect(file.endsWith(modern ? "@2x.webp" : ".png"), file).toBe(true);
            if (modern) expect(pictureSize(url).map((side) => side % 2), file).toEqual([0, 0]);
          }
        }
      }
    }
  });

  it("stands each look's picture centred on the building, its bottom on the Town Hall's and Silo's ground line", () => {
    for (const table of [FROST_YARD_ART, FROST_YARD_CLASSIC_ART]) {
      for (const [type, bottom] of [[14, 101], [6, 67]] as const) {
        const look = table[type]![0]!;
        const [file, x, y] = look.top;
        const [w, h] = pictureSize(new URL(FOLDER[type] + file, ASSETS)).map((side) => (file.includes("@2x") ? side / 2 : side));
        expect(Math.abs(x + w! / 2), file).toBeLessThanOrEqual(1);
        expect(Math.abs(y + h! - bottom), file).toBeLessThanOrEqual(1);
      }
    }
  });

  it("draws them in a Frostmaw yard at every level and in every state, Modern and Classic", () => {
    for (const classic of [false, true]) {
      setClassicLook(classic);
      const table = classic ? FROST_YARD_CLASSIC_ART : FROST_YARD_ART;
      for (const type of [6, 14]) {
        const look = table[type]![0]!;
        for (const level of LEVELS) {
          expect(tierArtFor(type, Math.max(1, level), "frost")).toBe(look);
          const folder = `/assets/buildings/${FOLDER[type]}`;
          expect(resolveArt(type, level, ArtState.DEFAULT, "frost")?.top.url).toContain(folder + look.top[0]);
          expect(resolveArt(type, level, ArtState.DAMAGED, "frost")?.top.url).toContain(folder + look.damaged!.top[0]);
          expect(resolveArt(type, level, ArtState.DESTROYED, "frost")?.top.url).toContain(folder + look.destroyed!.top[0]);
          // One still, as the owner chose: no Flash fill strip or turret over it.
          expect(resolveArt(type, level, ArtState.DEFAULT, "frost")?.anims).toEqual([]);
        }
      }
    }
  });

  it("never shows in a player's own yard or an Inferno yard, in either look", () => {
    for (const classic of [false, true]) {
      setClassicLook(classic);
      for (const type of artTypes()) {
        for (const kind of ["main", "inferno"] as const) {
          for (const url of urlsDrawn(type, kind)) expect(url, `${type} ${kind}`).not.toContain(".frost");
        }
      }
    }
  });

  it("leaves the main yard's Town Hall and Silo as they were", () => {
    for (const level of [1, 5, 10]) expect(tierArtFor(14, level, "main")?.top[0]).toBe(TOWN_HALL_ART[level - 1]?.top[0]);
    expect(tierArtFor(6, 5, "main")?.top[0]).toBe("top.3d1@2x.webp");
    setClassicLook(true);
    expect(tierArtFor(14, 5, "main")).toBeNull();
    expect(tierArtFor(6, 5, "main")).toBeNull();
    expect(resolveArt(14, 10, ArtState.DEFAULT, "main")?.top.url).toContain("/townhall/top.10.png");
    expect(resolveArt(6, 1, ArtState.DEFAULT, "main")?.top.url).toContain("/storagesilo/top.3.png");
  });

  it("keeps every other type in a Frostmaw yard as the main yard draws it", () => {
    for (const classic of [false, true]) {
      setClassicLook(classic);
      for (const type of artTypes().filter((t) => t !== 6 && t !== 14)) {
        expect(urlsDrawn(type, "frost"), `${type}`).toEqual(urlsDrawn(type, "main"));
      }
    }
  });
});
