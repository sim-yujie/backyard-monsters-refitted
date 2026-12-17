// @vitest-environment jsdom
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { el } from "@/ui/dom";
import { CLASSIC_POSTERS, eventThumb, glassArtShape, glassCard, PAINTED_POSTERS, paintedArt, paintedBand, templateArt } from "./posterArt";

/**
 * Event cards on glass (owner, 15 Dec 2026): the picture is the whole card,
 * the words and buttons move onto a floating Liquid Glass panel.
 */

const banner = (): HTMLElement => {
  const box = el("div", "nb-ev__banner nb-ev__band");
  const image = el("img", "nb-ev__band-img");
  image.src = "/events/christmas-2026-banner.png";
  box.append(image);
  return box;
};

const cardWith = (art: HTMLElement): HTMLElement => {
  const body = el("div", "nb-poster__body nb-ev");
  body.append(art, el("h3", "nb-poster__title", "Christmas"), el("button", "nb-btn", "View"));
  return body;
};

describe("glassCard", () => {
  it("knows each picture's shape", () => {
    expect(glassArtShape(paintedBand("/p.webp"))).toBe("painted");
    expect(glassArtShape(templateArt({ id: "krallen-1", kind: "krallen" }))).toBe("template");
    expect(glassArtShape(banner())).toBe("banner");
  });

  it("a painted poster or a template fills the card behind; the words go onto the glass", () => {
    const art = paintedBand("/p.webp");
    const body = glassCard(cardWith(art), art);
    expect(body.classList.contains("nb-glass")).toBe(true);
    expect(body.dataset["glassArt"]).toBe("painted");
    expect([...body.children].map((child) => child.className.split(" ").find((name) => name.startsWith("nb-glass__")))).toEqual([
      "nb-glass__bg",
      "nb-glass__window",
      "nb-glass__panel",
    ]);
    expect(body.querySelector(".nb-glass__panel")?.textContent).toBe("ChristmasView");
  });

  it("a wide banner shows whole over a blurred copy of itself; tapping the copy opens what the banner opens", () => {
    const art = banner();
    let opened = 0;
    art.addEventListener("click", () => (opened += 1));
    const body = glassCard(cardWith(art), art);
    expect(body.dataset["glassArt"]).toBe("banner");
    expect(body.querySelector<HTMLImageElement>(".nb-glass__smear")?.getAttribute("src")).toBe("/events/christmas-2026-banner.png");
    expect(art.classList.contains("nb-glass__window--art")).toBe(true);
    expect(body.lastElementChild?.classList.contains("nb-glass__panel")).toBe(true);
    body.querySelector<HTMLElement>(".nb-glass__bg")!.click();
    expect(opened).toBe(1);
  });
});

/** The game's Notice Board pictures (tests run from web/). */
const BOARD = join(process.cwd(), "public", "noticeboard");

/** A lossy WebP's width and height, from its `VP8 ` frame header. */
const webpSize = (file: string): [number, number] => {
  const bytes = readFileSync(file);
  expect(bytes.toString("latin1", 12, 16), file).toBe("VP8 ");
  return [bytes.readUInt16LE(26) & 0x3fff, bytes.readUInt16LE(28) & 0x3fff];
};

describe("painted posters (16 Dec 2026: the owner's picks, the Modern painting in both looks)", () => {
  it("every painted poster has a 720x960 picture for each look it has", () => {
    for (const name of PAINTED_POSTERS) {
      for (const look of CLASSIC_POSTERS.has(name) ? ["modern", "classic"] : ["modern"]) {
        const file = join(BOARD, `poster-${name}-${look}.webp`);
        expect(existsSync(file), file).toBe(true);
        expect(webpSize(file), file).toEqual([720, 960]);
      }
    }
  });

  it("the Codex posters show their Modern painting in both looks", () => {
    for (const name of ["christmas", "krallen", "monster-madness", "weekend", "rookie"]) {
      expect(paintedArt(name, false)).toMatch(new RegExp(`noticeboard/poster-${name}-modern\\.webp$`));
      expect(paintedArt(name, true)).toMatch(new RegExp(`noticeboard/poster-${name}-modern\\.webp$`));
    }
    expect(paintedArt("frostmaw", true)).toMatch(/noticeboard\/poster-frostmaw-classic\.webp$/);
    expect(paintedArt("halloween", false)).toBeNull();
    expect(paintedArt(null, true)).toBeNull();
  });
});

describe("eventThumb", () => {
  it("is the middle of the event's painting when it has one", () => {
    const thumb = eventThumb({ id: "krallen-1", kind: "krallen" }, false);
    expect(thumb.classList.contains("nb-ev__band--painted")).toBe(true);
    expect(thumb.classList.contains("nb-ev__band--thumb")).toBe(true);
    expect(thumb.querySelector("img")?.getAttribute("src")).toMatch(/poster-krallen-modern\.webp$/);
  });

  it("is the template's middle picture alone, never a wide banner, for an event with no painting", () => {
    const thumb = eventThumb({ id: "spring-2031", kind: "spring" }, false);
    expect(thumb.classList.contains("nb-ev__band--template")).toBe(true);
    expect(thumb.classList.contains("nb-ev__band--thumb")).toBe(true);
    expect(thumb.querySelectorAll(".nb-ev__band-monster").length).toBe(0);
    expect(thumb.querySelector(".nb-ev__band-middle")).not.toBeNull();
    expect(thumb.querySelector(".nb-ev__band-img")).toBeNull();
  });
});
