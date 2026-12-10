// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { fitTitle } from "./titleFit";
import { Panel } from "./Panel";

/**
 * A long title steps down rather than being cut on its sign (owner, 10 Dec
 * 2026). jsdom draws nothing, so each title here is given the widths a
 * browser would measure: its words' width at a font size, against its box.
 */

/** A title whose words are `perPx` px wide per px of font, in a box `box` px wide (two lines: twice the room). */
const sized = (box: number, perPx: number, height = 38): HTMLElement => {
  const title = document.createElement("h2");
  title.className = "panel__title";
  const size = (): number => parseFloat(title.style.fontSize || "16");
  const wrapped = (): boolean => title.dataset["titleFit"] === "wrap";
  Object.defineProperty(title, "clientWidth", { get: () => box });
  Object.defineProperty(title, "clientHeight", { get: () => height });
  Object.defineProperty(title, "scrollWidth", {
    configurable: true,
    get: () => (wrapped() ? Math.min(box, size() * perPx) : Math.max(box, size() * perPx)),
  });
  Object.defineProperty(title, "scrollHeight", {
    // Lines of 1.05em, as many as the words need at this size.
    get: () => (wrapped() ? Math.max(height, Math.ceil((size() * perPx) / box) * size() * 1.05) : height),
  });
  document.body.append(title);
  return title;
};

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe("fitTitle", () => {
  it("leaves a title that fits as it is drawn", () => {
    const title = sized(200, 10);
    expect(fitTitle(title)).toBeNull();
    expect(title.dataset["titleFit"]).toBeUndefined();
    expect(title.style.fontSize).toBe("");
  });

  it("takes a title a size smaller on one line when that is enough", () => {
    vi.spyOn(window, "getComputedStyle").mockReturnValue({ fontSize: "16px" } as CSSStyleDeclaration);
    // 16px: 208 px of words in 200; 14px: 182.
    const title = sized(200, 13);
    expect(fitTitle(title)).toBe("small");
    expect(title.style.fontSize).toBe("14px");
  });

  it("puts a longer title on two lines of the smaller size", () => {
    vi.spyOn(window, "getComputedStyle").mockReturnValue({ fontSize: "16px" } as CSSStyleDeclaration);
    // 14px: 336 px of words, two lines of 200.
    const title = sized(200, 24);
    expect(fitTitle(title)).toBe("wrap");
    expect(title.style.fontSize).toBe("14px");
  });

  it("goes smaller still when two lines of the smaller size do not fit", () => {
    vi.spyOn(window, "getComputedStyle").mockReturnValue({ fontSize: "16px" } as CSSStyleDeclaration);
    // 14px: 3 lines (44 px) in a 38 px sign; 12px: 2 lines.
    const title = sized(100, 16);
    expect(fitTitle(title)).toBe("wrap");
    expect(title.style.fontSize).toBe("12px");
  });

  it("goes smaller still when the words take three lines of a sign tall enough to hold them", () => {
    vi.spyOn(window, "getComputedStyle").mockReturnValue({ fontSize: "22px" } as CSSStyleDeclaration);
    // A tall sign: 19px words on three lines fit its box, but only two lines fit its band.
    const title = sized(150, 17, 70);
    const range = document.createRange();
    vi.spyOn(document, "createRange").mockReturnValue(range);
    const lines = (): number => Math.ceil((parseFloat(title.style.fontSize) * 17) / 150);
    Object.defineProperty(range, "getBoundingClientRect", {
      configurable: true,
      value: () => ({ height: parseFloat(title.style.fontSize) * (1.2 + 1.05 * (lines() - 1)) }),
    });
    expect(fitTitle(title)).toBe("wrap");
    // 19px: 323 px of words, three lines; 16px: 272, two.
    expect(title.style.fontSize).toBe("16px");
  });

  it("starts again from the full size each time, so a shorter title goes back", () => {
    vi.spyOn(window, "getComputedStyle").mockReturnValue({ fontSize: "16px" } as CSSStyleDeclaration);
    let perPx = 24;
    const title = sized(200, 1);
    Object.defineProperty(title, "scrollWidth", {
      get: () => {
        const size = parseFloat(title.style.fontSize || "16");
        return title.dataset["titleFit"] === "wrap" ? 200 : Math.max(200, size * perPx);
      },
    });
    expect(fitTitle(title)).toBe("wrap");
    perPx = 10;
    expect(fitTitle(title)).toBeNull();
    expect(title.dataset["titleFit"]).toBeUndefined();
    expect(title.style.fontSize).toBe("");
  });

  it("leaves a title that is not drawn (a hidden window) alone", () => {
    const title = sized(0, 30);
    expect(fitTitle(title)).toBeNull();
    expect(title.dataset["titleFit"]).toBeUndefined();
  });
});

describe("Panel", () => {
  it("fits its title again when the title changes", () => {
    vi.spyOn(window, "getComputedStyle").mockReturnValue({ fontSize: "16px" } as CSSStyleDeclaration);
    const panel = new Panel({ title: "Short" });
    panel.mount(document.body);
    const title = panel.element.querySelector<HTMLElement>(".panel__title");
    if (!title) throw new Error("no title");
    Object.defineProperty(title, "clientWidth", { get: () => 200 });
    Object.defineProperty(title, "scrollWidth", {
      get: () => Math.max(200, (title.textContent ?? "").length * parseFloat(title.style.fontSize || "16") * 0.6),
    });
    // 24 letters: 230 px of words at 16px, more than the 200 px box.
    panel.setTitle("Your worker struck gold!");
    expect(title.dataset["titleFit"]).toBeDefined();
    panel.setTitle("Short");
    expect(title.dataset["titleFit"]).toBeUndefined();
    panel.close();
  });
});
