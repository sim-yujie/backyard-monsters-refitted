import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * "New to Map Room 2" layout faults (picture tester, 9 Nov): the kit picker
 * running 1px past a 375px phone's right edge, and the struck price's
 * contrast. (Classic's white words on cream went with the Classic windows,
 * owner 17 Dec 2026.)
 */

const here = dirname(fileURLToPath(import.meta.url));
const css = (name: string): string => readFileSync(resolve(here, name), "utf8").replace(/\r\n/g, "\n");
const skin = css("skin.css");
const takeover = css("takeover.css");
const kits = css("starter-kits.css");

const rule = (sheet: string, selector: string): string => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?:^|\\n)${escaped} \\{([^}]*)\\}`).exec(sheet)?.[1] ?? "";
};

type Rgb = [number, number, number];
const hex = (h: string): Rgb => [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as Rgb;
/** An `rgb(r g b / a%)` layer laid over `under`. */
const over = (under: Rgb, layer: string): Rgb => {
  const m = /rgb\((\d+) (\d+) (\d+) \/ (\d+)%\)/.exec(layer);
  expect(m).not.toBeNull();
  const a = Number(m![4]) / 100;
  return under.map((c, i) => c * (1 - a) + Number(m![i + 1]) * a) as Rgb;
};
const lin = (c: number): number => (c / 255 <= 0.03928 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4);
const lum = ([r, g, b]: Rgb): number => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const contrast = (a: Rgb, b: Rgb): number => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
};

/** The window tokens (one interface, owner 17 Dec 2026: the steel; the Classic cream is gone). */
const steel = rule(skin, ':root[data-skin="scrap"] :is(.panel, .stay-protected, .presence-check, .chat-box--open, .mr1, .maint-banner__card, .weather-lock__card, .maint-card)');
const token = (name: string): string => new RegExp(`--${name}: ([^;]+);`).exec(steel)?.[1] ?? "";

describe("the takeover window's struck usual price", () => {
  it("is muted but readable: at least 4.5:1 on a price tile over the steel", () => {
    expect(rule(takeover, ".takeover-dialog__usual")).toMatch(/color: var\(--colour-text-muted\);/);
    const muted = hex(token("colour-text-muted").replace("#", ""));
    const tile = over(hex(token("skin-fill").replace("#", "")), token("colour-surface-sunken"));
    expect(contrast(muted, tile)).toBeGreaterThanOrEqual(4.5);
  });

  it("is legible in both looks: no text shadow, a thin coloured strike, smaller than the bold cut price", () => {
    const usual = rule(takeover, ".takeover-dialog__usual");
    expect(usual).toMatch(/text-shadow: none;/);
    expect(usual).toMatch(/text-decoration-thickness: 1px;/);
    expect(usual).toMatch(/text-decoration-color: color-mix\(in srgb, var\(--colour-danger\)/);
    expect(usual).toMatch(/font-size: calc\(var\(--text-sm\) \+ 1px\);/);
    const cut = rule(takeover, ".takeover-dialog__cut");
    expect(cut).not.toMatch(/font-size/);
    expect(cut).toMatch(/font-weight: 700;/);
  });

  it("wraps under the cut price on a narrow tile rather than overflowing it", () => {
    expect(rule(takeover, ".takeover-dialog__prices")).toMatch(/flex-wrap: wrap;/);
  });
});

describe("the kit picker on a phone", () => {
  it("is never wider than the screen less the backdrop's 16px on each side", () => {
    expect(rule(css("ui.css"), ".popup-backdrop")).toMatch(/padding: var\(--space-4\);/);
    const picker = rule(kits, ".kit-picker");
    expect(picker).toMatch(/--kit-picker-width: min\([^;]*calc\(100vw - 2 \* var\(--space-4\)\)[^;]*\);/);
    expect(picker).toMatch(/\n {2}width: var\(--kit-picker-width\);/);
    expect(picker).toMatch(/max-width: var\(--kit-picker-width\);/);
  });
});
