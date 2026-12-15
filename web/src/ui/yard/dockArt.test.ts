// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DOCK_ART, DOCK_ART_LOOKS, dockArtPath, isDockArt, paintDisc, paintDockButton } from "./dockArt";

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

describe("the dock's painted buttons (owner, 15 Dec 2026: names stamped into the rim, no signs)", () => {
  it("ships every button in both looks, square, at 3x the phone's disc", () => {
    for (const look of DOCK_ART_LOOKS) {
      for (const name of DOCK_ART) {
        const file = `${process.cwd()}/public${dockArtPath(look, name)}`;
        const [width, height] = webpSize(file);
        expect([width, height], `${look}/${name}`).toEqual([sideFor(name), sideFor(name)]);
      }
    }
  });

  it("holds the 13 the owner named, plus Stop and the other yards' buttons", () => {
    for (const name of ["map", "friends", "build", "more", "collect", "board"])
      expect(isDockArt(name), name).toBe(true);
    // The Monsters button left the dock (owner, 15 Dec 2026): no picture for it.
    expect(isDockArt("monsters")).toBe(false);
    for (const name of ["layout", "goals", "defences", "mail", "alliance", "reports", "daydream"])
      expect(isDockArt(name), name).toBe(true);
    // A friend's yard's Prev and Next have their words on the rim too.
    expect(isDockArt("friend-prev")).toBe(true);
    expect(isDockArt("friend-next")).toBe(true);
    expect(isDockArt("events")).toBe(false);
  });

  it("puts both looks' pictures on the disc and hides the sign, not the word", () => {
    const button = document.createElement("button");
    const disc = document.createElement("span");
    const label = document.createElement("span");
    label.className = "yard-dock__label";
    label.textContent = "Mail";
    button.append(disc, label);
    paintDockButton(button, disc, "mail");
    expect(button.classList.contains("yard-dock__button--painted")).toBe(true);
    expect(disc.classList.contains("yard-dock__disc--painted")).toBe(true);
    expect(disc.style.getPropertyValue("--dock-art-modern")).toBe('url("/ui/dock/modern/mail.webp")');
    expect(disc.style.getPropertyValue("--dock-art-classic")).toBe('url("/ui/dock/classic/mail.webp")');
    // The word is still the button's text: its accessible name.
    expect(button.textContent).toBe("Mail");
    paintDisc(disc, "stop");
    expect(disc.dataset["art"]).toBe("stop");
    expect(disc.style.getPropertyValue("--dock-art-classic")).toBe('url("/ui/dock/classic/stop.webp")');
  });

  it("shows the Classic pictures only under the Classic skin", () => {
    const css = readFileSync(`${process.cwd()}/src/ui/styles/dock-art.css`, "utf8");
    expect(css).toMatch(/:root\[data-skin="flash"\][^{]*yard-dock__disc--painted[^{]*\{\s*background-image: var\(--dock-art-classic\)/);
    expect(css).toMatch(/yard-dock__disc--painted[^{]*\{[^}]*background: var\(--dock-art-modern\)/);
  });
});
