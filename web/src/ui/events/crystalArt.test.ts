// @vitest-environment jsdom
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CRYSTAL_CHAMPION_TYPES,
  CRYSTAL_GEM_FRAMES,
  CRYSTAL_ICON,
  CRYSTAL_MIST_FRAMES,
  CRYSTAL_SHADES,
  crystalAt2x,
  crystalShade,
} from "@/game/events/crystals";
import { QUALITY_KEY } from "@/game/quality";
import { crystalArt, crystalImage, crystalShadeImage, crystalStill } from "./crystalArt";

/**
 * The champion crystal's pictures and how the windows draw it (owner's pick
 * B "smoky glass", 30 Nov 2026): every file on disk at 128 and 256 px, the
 * moving crystal's layers, and the still picture on Low Quality and with less
 * motion.
 */

const PUBLIC = path.resolve(__dirname, "../../../public");

/** A WebP with alpha's width and height, from its `VP8X` header. */
const webpSize = (file: string): [number, number] => {
  const bytes = readFileSync(file);
  expect(bytes.toString("latin1", 12, 16), file).toBe("VP8X");
  return [bytes.readUIntLE(24, 3) + 1, bytes.readUIntLE(27, 3) + 1];
};

const allPictures = (): string[] => [
  CRYSTAL_ICON,
  ...CRYSTAL_GEM_FRAMES,
  ...CRYSTAL_MIST_FRAMES,
  // The player's own Krampus (7) wears the raid Krampus's (6) colour: one picture.
  ...new Set(Object.values(CRYSTAL_SHADES).map((shade) => shade.picture)),
];

const lessMotion = (on: boolean) =>
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: on && query.includes("reduced-motion"), media: query }));

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.removeItem(QUALITY_KEY);
  document.body.replaceChildren();
});

describe("the crystal's pictures", () => {
  it("ships every picture at 128 px and its @2x copy at 256 px", () => {
    for (const picture of allPictures()) {
      expect(webpSize(path.join(PUBLIC, picture)), picture).toEqual([128, 128]);
      expect(webpSize(path.join(PUBLIC, crystalAt2x(picture))), picture).toEqual([256, 256]);
    }
  });

  it("keeps only these pictures in its folder (the pink sticker crystal is gone)", () => {
    const wanted = allPictures().flatMap((picture) => [picture, crystalAt2x(picture)].map((one) => path.basename(one)));
    expect(readdirSync(path.join(PUBLIC, "events/crystal")).sort()).toEqual(wanted.sort());
    expect(existsSync(path.join(PUBLIC, "events/mm-crystal.webp"))).toBe(false);
  });

  it("gives every crystal champion his own colour, and Krampus his snow blue", () => {
    for (const t of CRYSTAL_CHAMPION_TYPES) expect(crystalShade(t), String(t)).not.toBeNull();
    expect(Object.values(CRYSTAL_SHADES).map((shade) => shade.name)).toEqual(["gorgo", "drull", "fomor", "korath", "krampus", "krampus"]);
    expect(crystalShade(6)?.name).toBe("krampus");
    expect(crystalShade(7)).toBe(crystalShade(6));
    expect(crystalShade(9)).toBeNull();
    for (const shade of Object.values(CRYSTAL_SHADES)) expect(shade.rgb).toMatch(/^\d{1,3} \d{1,3} \d{1,3}$/);
  });
});

describe("crystalArt", () => {
  it("moves: three gem moments over three mist moments, sharp copies for sharp screens", () => {
    lessMotion(false);
    localStorage.setItem(QUALITY_KEY, "high");
    const art = crystalArt("my-crystal");
    expect(art.className).toBe("crystal-art my-crystal");
    expect(art.getAttribute("aria-hidden")).toBe("true");
    expect([...art.querySelectorAll(".crystal-art__mist")].map((one) => one.getAttribute("src"))).toEqual(
      CRYSTAL_MIST_FRAMES.map((one) => one),
    );
    const gems = [...art.querySelectorAll<HTMLImageElement>(".crystal-art__gem")];
    expect(gems.map((one) => one.getAttribute("src"))).toEqual(CRYSTAL_GEM_FRAMES.map((one) => one));
    expect(gems[0]!.srcset).toContain("gem-1@2x.webp 2x");
    // The mist sits behind the gem.
    expect(art.firstElementChild?.className).toBe("crystal-art__mists");
  });

  it("stands still as the one still picture with less motion, on Low Quality, or when asked", () => {
    lessMotion(true);
    expect(crystalStill()).toBe(true);
    const calm = crystalArt("x");
    expect(calm.classList.contains("crystal-art--still")).toBe(true);
    expect([...calm.querySelectorAll("img")].map((one) => one.getAttribute("src"))).toEqual([CRYSTAL_ICON]);

    lessMotion(false);
    localStorage.setItem(QUALITY_KEY, "low");
    expect(crystalStill()).toBe(true);
    const low = crystalArt();
    expect(low.querySelectorAll("img")).toHaveLength(1);
    // Low asks only for the 128 px copy.
    expect(low.querySelector("img")!.srcset).toBe("");

    localStorage.setItem(QUALITY_KEY, "high");
    expect(crystalStill()).toBe(false);
    expect(crystalArt("", { still: true }).querySelectorAll("img")).toHaveLength(1);
  });

  it("draws a still picture and a champion's crystal as plain pictures", () => {
    lessMotion(false);
    localStorage.setItem(QUALITY_KEY, "high");
    const still = crystalImage(CRYSTAL_ICON, "icon");
    expect(still.getAttribute("src")).toBe(CRYSTAL_ICON);
    expect(still.alt).toBe("");
    expect(crystalShadeImage(3)?.getAttribute("src")).toBe("/events/crystal/shade-fomor.webp");
    expect(crystalShadeImage(9)).toBeNull();
  });
});
