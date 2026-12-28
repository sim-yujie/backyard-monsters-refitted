import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/*
 * Map Room 2 bookmarks did not show (1 Dec 2026): the Find panel's body is a
 * flex column with a height cap (`.map-panel .panel__body`), and the bookmark
 * list is a scroll box inside it, which a flex column may shrink to nothing.
 * With a player's outpost buttons above it, the list was 0 px tall. jsdom
 * lays nothing out, so this reads the CSS as text.
 */

const here = dirname(fileURLToPath(import.meta.url));
const css = readFileSync(resolve(here, "../styles/maproom.css"), "utf8")
  .replace(/\r\n/g, "\n")
  .replace(/\/\*[\s\S]*?\*\//g, "");

/** The declarations of the first top-level rule whose selector is exactly `selector`. */
const rule = (selector: string): string => {
  const at = css.indexOf(`\n${selector} {`);
  expect(at, selector).toBeGreaterThanOrEqual(0);
  return css.slice(css.indexOf("{", at) + 1, css.indexOf("}", at));
};

describe("The Find panel's bookmark list", () => {
  it("sits in a flex column, so it needs its own height", () => {
    expect(rule(".map-panel .panel__body")).toMatch(/display: flex;/);
  });

  it("keeps its height instead of being squeezed to nothing", () => {
    const list = rule(".bookmark-list");
    expect(list).toMatch(/overflow-y: auto;/);
    expect(list).toMatch(/flex-shrink: 0;/);
  });
});

/* Report 136: on a PC or tablet the whole panel, its title too, fits between the top bar and the
   chat's bar, and only its body scrolls. */
describe("The Find panel on a PC or tablet", () => {
  const from = css.indexOf("--find-chat-lift");
  const block = css.slice(css.lastIndexOf("@media", from), css.indexOf("\n}\n", from));

  it("is lifted over the chat's bar and gives up that height", () => {
    expect(from).toBeGreaterThan(0);
    expect(block).toMatch(/^@media \(min-width: 621px\) and \(min-height: 501px\)/);
    expect(block).toMatch(/\.mr2-find__sheet \{\s*margin-bottom: var\(--find-chat-lift, 0px\);/);
    expect(block).toMatch(/max-height: calc\(100dvh - var\(--hud-height\)[^;]*var\(--skin-title-lift, 0px\)[^;]*var\(--find-chat-lift, 0px\)\);/);
  });

  it("scrolls inside its body", () => {
    expect(block).toMatch(/\.mr2-find__sheet \.panel__body \{\s*flex: 1 1 auto;\s*min-height: 0;\s*max-height: none;/);
  });
});
