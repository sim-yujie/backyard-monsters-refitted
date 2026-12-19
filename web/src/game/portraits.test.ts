import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setClassicLook } from "./classicLook";
import { FROST_MONSTERS } from "./attack/monsterSkins";
import { CHAMPION_CATALOGUE } from "./yard/championCatalogue";
import {
  CHAMPION_CREATURE_BOX,
  PAINTED_CHAMPION_LEVELS,
  PAINTED_MONSTERS,
  cageZoom,
  championCrop,
  championPortrait,
  monsterPortrait,
  paintedChampionFile,
  showPortrait,
} from "./portraits";

const publicFile = (src: string): string => fileURLToPath(new URL(`../../public${src}`, import.meta.url));
const serverFile = (src: string): string => fileURLToPath(new URL(`../../../server/public${src}`, import.meta.url));

describe("monsterPortrait", () => {
  it("shows the painting, with the server's original behind it", () => {
    expect(monsterPortrait("C1", "card")).toEqual({
      src: "/portraits/C1.webp",
      fallback: "/assets/monsters/C1-portrait.jpg",
    });
    expect(monsterPortrait("IC8", "icon")).toEqual({
      src: "/portraits/IC8-icon.webp",
      fallback: "/assets/monsters/IC8-small.png",
    });
  });

  it("shows the original alone for a monster with no painting", () => {
    expect(monsterPortrait("C18", "icon")).toEqual({ src: "/assets/monsters/C18-small.png", fallback: null });
  });

  it("covers the 26 approved monsters and Gobbard", () => {
    expect(PAINTED_MONSTERS.size).toBe(27);
    expect(PAINTED_MONSTERS.has("IC9")).toBe(true);
    expect(PAINTED_MONSTERS.has("C17")).toBe(true);
    expect(PAINTED_MONSTERS.has("C18")).toBe(false);
    expect(PAINTED_MONSTERS.has("C19")).toBe(true);
  });
});

describe("championPortrait", () => {
  it("shows the painting for the champion's current level", () => {
    expect(championPortrait("G1", 3, "card")).toEqual({
      src: "/portraits/G1-L3.webp",
      fallback: "/assets/monsters/G1_L3-150.png",
    });
    expect(championPortrait("G3", 1, "icon")).toEqual({
      src: "/portraits/G3-L1-icon.webp",
      fallback: "/assets/monsters/G3_L1-small.png",
    });
  });

  it("shows Korath's level 6 painting, with the original behind it", () => {
    expect(championPortrait("G4", 6, "card")).toEqual({
      src: "/portraits/G4-L6.webp",
      fallback: "/assets/monsters/G4_L6-150.png",
    });
    expect(championPortrait("G4", 6, "icon")).toEqual({
      src: "/portraits/G4-L6-icon.webp",
      fallback: "/assets/monsters/G4_L6-small.png",
    });
  });

  it("gives Krallen her one painting at every level", () => {
    for (const level of [1, 3, 5]) {
      expect(championPortrait("G5", level, "card").src).toBe("/portraits/G5.webp");
      expect(championPortrait("G5", level, "icon").src).toBe("/portraits/G5-icon.webp");
    }
    expect(championPortrait("G5", 5, "card").fallback).toBe("/assets/monsters/G5_L6-150.png");
    expect(championPortrait("G5", 1, "icon").fallback).toBe("/assets/monsters/G5_L5-small.png");
  });

  it("reads a level below 1 or not a number as level 1", () => {
    expect(championPortrait("G2", 0, "card").src).toBe("/portraits/G2-L1.webp");
    expect(championPortrait("G2", Number.NaN, "icon").src).toBe("/portraits/G2-L1-icon.webp");
    expect(championPortrait("G2", 2.7, "card").src).toBe("/portraits/G2-L2.webp");
  });

  it("knows no painting for a champion it does not list", () => {
    expect(paintedChampionFile("G9", 1)).toBeNull();
    expect(championPortrait("G9", 1, "card")).toEqual({ src: "/assets/monsters/G9_L1-150.png", fallback: null });
  });
});

describe("with the Classic look on", () => {
  afterEach(() => setClassicLook(false));

  it("shows only the original, for monsters and for champions at every level", () => {
    setClassicLook(true);
    expect(monsterPortrait("C1", "card")).toEqual({ src: "/assets/monsters/C1-portrait.jpg", fallback: null });
    expect(championPortrait("G2", 4, "card")).toEqual({ src: "/assets/monsters/G2_L4-150.png", fallback: null });
    expect(championPortrait("G4", 6, "icon")).toEqual({ src: "/assets/monsters/G4_L6-small.png", fallback: null });
    expect(championPortrait("G5", 2, "card")).toEqual({ src: "/assets/monsters/G5_L6-150.png", fallback: null });
  });
});

describe("the original champion files", () => {
  it("are all on the game server, card and icon, at every level", () => {
    setClassicLook(true);
    const sources = CHAMPION_CATALOGUE.flatMap((entry) =>
      Array.from({ length: entry.levels }, (_, i) =>
        (["card", "icon"] as const).map((size) => championPortrait(entry.id, i + 1, size).src),
      ).flat(),
    );
    setClassicLook(false);
    expect(sources.filter((src) => !existsSync(serverFile(src)))).toEqual([]);
  });
});

describe("the painted files", () => {
  it("are all in web/public/portraits, card and icon", () => {
    const files: string[] = [];
    for (const id of PAINTED_MONSTERS) files.push(`${id}`, `${id}-icon`);
    for (const [id, levels] of Object.entries(PAINTED_CHAMPION_LEVELS)) {
      const names = levels === "all" ? [id] : levels.map((level) => `${id}-L${level}`);
      for (const name of names) files.push(name, `${name}-icon`);
    }
    // 102, plus Krampus (G6, beta 10's frost champion): 6 levels, card and icon;
    // plus Gobbard (IC9, beta 12), card and icon.
    expect(files).toHaveLength(116);
    const missing = files.filter((name) => !existsSync(publicFile(`/portraits/${name}.webp`)));
    expect(missing).toEqual([]);
  });

  it("have a frost copy for every frost tribe monster, in both looks (beta 10)", () => {
    const sources: string[] = [];
    for (const id of FROST_MONSTERS) {
      for (const size of ["card", "icon"] as const) {
        const painted = monsterPortrait(id, size, "frost");
        expect(painted.src).toContain("/portraits/frost/");
        expect(painted.fallback).toContain("/assets/monsters/frost/");
        sources.push(painted.src, painted.fallback ?? "");
      }
    }
    expect(sources.filter((src) => !existsSync(src.includes("/portraits/") ? publicFile(src) : serverFile(src)))).toEqual([]);
    // A monster with no frost look keeps its own.
    expect(monsterPortrait("C2", "card", "frost")).toEqual(monsterPortrait("C2", "card"));
  });
});

describe("championCrop", () => {
  it("has a creature box for every level of the four wild champions, none for Krallen", () => {
    for (const id of ["G1", "G2", "G3", "G4"]) {
      expect(CHAMPION_CREATURE_BOX[id]).toHaveLength(6);
      for (const [left, top, right, bottom] of CHAMPION_CREATURE_BOX[id]!) {
        expect(0 <= left && left < right && right <= 1).toBe(true);
        expect(0 <= top && top < bottom && bottom <= 1).toBe(true);
      }
    }
    expect(championCrop("G5", 3)).toBeNull();
  });

  it("blows a small creature up to fill the box, a big one barely", () => {
    // Fomor at level 1 sits in about a third of the frame.
    const small = championCrop("G3", 1)!;
    expect(small.size).toBeGreaterThan(250);
    expect(small.x).toBeLessThan(0);
    expect(small.y).toBeLessThan(0);
    // Gorgo at level 6 fills the frame: no blow-up past it.
    expect(championCrop("G1", 6)!.size).toBe(100);
  });

  it("clamps the level to 1..6", () => {
    expect(championCrop("G2", 0)).toEqual(championCrop("G2", 1));
    expect(championCrop("G2", 9)).toEqual(championCrop("G2", 6));
  });
});

/** Just enough of an image for `showPortrait`: a `src` and its events. */
const fakeImage = (): HTMLImageElement => Object.assign(new EventTarget(), { src: "" }) as unknown as HTMLImageElement;

describe("showPortrait", () => {
  it("tries the original once when the painting fails, hiding that first failure", () => {
    const image = fakeImage();
    showPortrait(image, { src: "/portraits/C1-icon.webp", fallback: "/assets/monsters/C1-small.png" });
    const later = vi.fn();
    image.addEventListener("error", later);
    expect(image.src).toBe("/portraits/C1-icon.webp");

    image.dispatchEvent(new Event("error"));
    expect(image.src).toBe("/assets/monsters/C1-small.png");
    expect(later).not.toHaveBeenCalled();

    // The original failing too reaches the caller's own handling.
    image.dispatchEvent(new Event("error"));
    expect(image.src).toBe("/assets/monsters/C1-small.png");
    expect(later).toHaveBeenCalledTimes(1);
  });

  it("leaves a picture without a fallback to the caller", () => {
    const image = fakeImage();
    showPortrait(image, { src: "/assets/monsters/C18-small.png", fallback: null });
    const later = vi.fn();
    image.addEventListener("error", later);
    image.dispatchEvent(new Event("error"));
    expect(later).toHaveBeenCalledTimes(1);
  });
});

describe("cageZoom (patch 11.10: a level-1 Krampus was a speck in the cage)", () => {
  it("zooms Krampus, raid and owned, at levels 1-2 only, standing on the bottom edge", () => {
    const one = cageZoom("G7", 1)!;
    expect(one).toEqual(cageZoom("G6", 1));
    expect(one.size).toBe(150);
    // The window stays inside the frame: its bottom is the frame's bottom.
    expect(one.y).toBeCloseTo(-50, 0);
    expect(one.x).toBeCloseTo(-25, 0);
    expect(cageZoom("G7", 2)!.size).toBe(125);
    expect(cageZoom("G7", 3)).toBeNull();
    expect(cageZoom("G7", 6)).toBeNull();
  });

  it("leaves every other champion's whole frame", () => {
    for (const id of ["G1", "G2", "G3", "G4", "G5"]) expect(cageZoom(id, 1)).toBeNull();
  });

  it("still lets him grow: more of the box at level 2 than at 1, and at 3 than at 2", () => {
    const share = (left: number, right: number, zoom: number) => (right - left) * zoom;
    expect(share(0.312, 0.688, 1.5)).toBeLessThan(share(0.256, 0.75, 1.25));
    expect(share(0.256, 0.75, 1.25)).toBeLessThan(share(0.182, 0.824, 1));
  });
});
