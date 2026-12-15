// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { el } from "@/ui/dom";
import { glassArtShape, glassCard, glassVersion, paintedBand, templateArt } from "./posterArt";

/**
 * Event cards on glass (owner, 15 Dec 2026): the picture is the whole card,
 * the words and buttons move onto a frosted panel, and a dev flag picks the
 * panel's version while the owner chooses.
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

describe("glassVersion: ?nbglass=a|b|c while the owner picks", () => {
  it("reads the flag, A otherwise", () => {
    expect(glassVersion("?nbglass=b")).toBe("b");
    expect(glassVersion("?skin=auto&nbglass=c")).toBe("c");
    expect(glassVersion("?nbglass=z")).toBe("a");
    expect(glassVersion("")).toBe("a");
  });
});

describe("glassCard", () => {
  it("knows each picture's shape", () => {
    expect(glassArtShape(paintedBand("/p.webp"))).toBe("painted");
    expect(glassArtShape(templateArt({ id: "krallen-1", kind: "krallen" }))).toBe("template");
    expect(glassArtShape(banner())).toBe("banner");
  });

  it("a painted poster or a template fills the card behind; the words go onto the glass", () => {
    const art = paintedBand("/p.webp");
    const body = glassCard(cardWith(art), art, "a");
    expect(body.classList.contains("nb-glass--a")).toBe(true);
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
    const body = glassCard(cardWith(art), art, "c");
    expect(body.dataset["glassArt"]).toBe("banner");
    expect(body.querySelector<HTMLImageElement>(".nb-glass__smear")?.getAttribute("src")).toBe("/events/christmas-2026-banner.png");
    expect(art.classList.contains("nb-glass__window--art")).toBe(true);
    expect(body.lastElementChild?.classList.contains("nb-glass__panel")).toBe(true);
    body.querySelector<HTMLElement>(".nb-glass__bg")!.click();
    expect(opened).toBe(1);
  });
});
