// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DOCK_ART, DOCK_WORDS, dockArtPath, isDockArt, paintDisc, paintDockButton } from "./dockArt";

/** A WebP's width and height from its header (VP8, VP8L or VP8X). */
const webpSize = (file: string): [number, number] => {
  const b = readFileSync(file);
  expect(b.toString("ascii", 0, 4)).toBe("RIFF");
  expect(b.toString("ascii", 8, 12)).toBe("WEBP");
  const kind = b.toString("ascii", 12, 16);
  if (kind === "VP8X") return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)];
  if (kind === "VP8L") {
    const bits = b.readUInt32LE(21);
    return [1 + (bits & 0x3fff), 1 + ((bits >> 14) & 0x3fff)];
  }
  return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
};

/** The phone's CSS sizes the pictures are made for, 3 px per CSS px (dock-art.css, make.py). */
const BIG = new Set(["build", "stop", "attack", "collect"]);
const sideFor = (name: string): number => (BIG.has(name) ? 88 : 72) * 3;

describe("the dock's painted buttons (owner, 15 Dec 2026; straight words, 20 Dec 2026)", () => {
  it("ships every button, square, at 3x the phone's disc, each with one short word", () => {
    for (const name of DOCK_ART) {
      const [width, height] = webpSize(`${process.cwd()}/public${dockArtPath(name)}`);
      expect([width, height], name).toEqual([sideFor(name), sideFor(name)]);
      expect(DOCK_WORDS[name], name).toMatch(/^[A-Z][a-z]{2,8}$/);
    }
  });

  it("holds the 12 left of those the owner named (Mail went with beta 13), plus Stop and the other yards' buttons", () => {
    for (const name of ["map", "friends", "build", "more", "collect", "board"])
      expect(isDockArt(name), name).toBe(true);
    // The Monsters button left the dock (owner, 15 Dec 2026): no picture for it.
    expect(isDockArt("monsters")).toBe(false);
    for (const name of ["layout", "goals", "defences", "alliance", "reports", "daydream"])
      expect(isDockArt(name), name).toBe(true);
    // A friend's yard's Prev and Next have their words on the rim too.
    expect(isDockArt("friend-prev")).toBe(true);
    expect(isDockArt("friend-next")).toBe(true);
    expect(isDockArt("events")).toBe(false);
  });

  it("puts the picture and its word on the disc, the button's own name unchanged", () => {
    const button = document.createElement("button");
    const disc = document.createElement("span");
    const badge = document.createElement("span");
    const label = document.createElement("span");
    label.className = "yard-dock__label";
    label.textContent = "Notice Board";
    disc.append(badge);
    button.append(disc, label);
    paintDockButton(button, disc, "board");
    expect(button.classList.contains("yard-dock__button--painted")).toBe(true);
    expect(disc.classList.contains("yard-dock__disc--painted")).toBe(true);
    expect(disc.style.getPropertyValue("--dock-art")).toBe('url("/ui/dock/plain/board.webp")');
    const word = disc.querySelector<HTMLElement>(".yard-dock__word")!;
    expect(word.textContent).toBe("Board");
    // The plate is for the eye: the hidden text is the button's name, and a badge is over the plate.
    expect(word.getAttribute("aria-hidden")).toBe("true");
    expect(label.textContent).toBe("Notice Board");
    expect(disc.lastElementChild).toBe(badge);
  });

  it("a button that changes what it does changes its one word (Build, Stop)", () => {
    const disc = document.createElement("span");
    paintDisc(disc, "build");
    paintDisc(disc, "stop");
    expect(disc.dataset["art"]).toBe("stop");
    expect([...disc.querySelectorAll(".yard-dock__word")].map((one) => one.textContent)).toEqual(["Stop"]);
    expect(disc.style.getPropertyValue("--dock-art")).toBe('url("/ui/dock/plain/stop.webp")');
  });

  it("shows the words straight at 11 px on a phone and 13 px elsewhere", () => {
    const css = readFileSync(`${process.cwd()}/src/ui/styles/dock-art.css`, "utf8");
    expect(css).not.toMatch(/data-skin="flash"/);
    expect([...css.matchAll(/--dock-word: (\d+)px/g)].map((one) => one[1])).toEqual(["13", "11"]);
    expect(css).toMatch(/yard-dock__disc--painted[^{]*\{[^}]*background: var\(--dock-art\)/);
  });
});
