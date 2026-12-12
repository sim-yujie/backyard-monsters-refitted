import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/*
 * Upright-phone overlaps from the phone audit (beta.3). jsdom lays nothing
 * out, so these pin the rules that keep the pieces apart; the screenshots in
 * launch/phone-audit/fixed-portrait show them working at 390 and 360 px.
 */

const here = dirname(fileURLToPath(import.meta.url));
const css = (path: string): string => readFileSync(resolve(here, path), "utf8").replace(/\r\n/g, "\n");

/** Every `@media (<query>)` block in a file, joined, braces balanced. */
const media = (source: string, query: string): string => {
  const head = `@media (${query}) {`;
  const blocks: string[] = [];
  for (let start = source.indexOf(head); start >= 0; start = source.indexOf(head, start + 1)) {
    let depth = 0;
    for (let i = source.indexOf("{", start); i < source.length; i++) {
      if (source[i] === "{") depth++;
      if (source[i] === "}" && --depth === 0) {
        blocks.push(source.slice(start, i + 1));
        break;
      }
    }
  }
  expect(blocks.length, head).toBeGreaterThan(0);
  return blocks.join("\n");
};

describe("upright phone layout", () => {
  it("puts Map Room 2's Mail, Filter and Key beside the search bar, on screen (#381)", () => {
    const phone = media(css("styles/maproom.css"), "max-width: 620px");
    // One row under the HUD: the tools at the right, the search bar up to them.
    expect(phone).toMatch(/\.mr2-tools-dock \{\s*top: calc\(var\(--hud-height\) \+ var\(--space-2\)\);\s*left: auto;/);
    expect(phone).toMatch(/\.mr2-tools-dock \.mr2-toolrow \{\s*flex-wrap: nowrap;/);
    // Mail, Filter and Key (the border colours' key, 8 Nov 2026), plus "Tilted map" where the map tilts.
    expect(phone).toMatch(/\.mr2-find-dock \{\s*right: calc\(12px \+ 3 \* var\(--control-height\) \+ 3 \* var\(--space-2\)\);/);
    expect(phone).toMatch(
      /\.mr2-tilt-toggle:not\(\[hidden\]\)\):not\(:has\(\.mr2-find--open\)\) > \.mr2-find-dock \{\s*right: calc\(12px \+ 4 \* var\(--control-height\) \+ 4 \* var\(--space-2\)\);/,
    );
    expect(phone).toMatch(/\.mr2-tools-dock \.mr2-tool,[^{]*\{[^}]*width: var\(--control-height\);/);
    // The "Find a place" bar starts after the floating "?".
    expect(phone).toMatch(/> \.guide-help--float:not\(\[hidden\]\)\) > \.mr2-find-dock \{\s*left: 56px;/);
  });

  it("hangs Map Room 2's filter panel under the tool row upright, and opens it upwards sideways (owner, 9 Dec 2026)", () => {
    const source = css("styles/maproom.css");
    expect(source).toMatch(/^\.mr2-tools-dock \.mr2-filter \{[^}]*bottom: calc\(100% \+ var\(--space-2\)\);/m);
    // Upright: the screen's width under the row, never past the screen's foot.
    const upright = media(source, "max-width: 620px");
    expect(upright).toMatch(/\.mr2-tools-dock \.mr2-filter \{[^}]*position: fixed;[^}]*left: 12px;[^}]*max-height: calc\(100dvh/);
    // Sideways: above the row along the bottom edge, as tall as the screen allows.
    expect(media(source, "min-width: 620.02px) and (max-height: 500px")).toMatch(
      /\.mr2-tools-dock \.mr2-filter \{[^}]*max-height: calc\(100dvh - var\(--hud-height\)/,
    );
  });

  it("puts the Friends button away while a panel or sheet is open", () => {
    // Upright and sideways alike (#381).
    const phone = media(css("friends/friends-button.css"), "max-width: 620px), (max-height: 500px");
    for (const opener of [
      "> .panel:not([hidden])",
      "> .map-dock--right > *",
      "> .build-menu:not([hidden])",
      "> .monsters-screen:not([hidden])",
      "> .yard-dock > .yard-menu:not([hidden])",
    ]) {
      expect(phone).toContain(`.overlay__layer:has(${opener}) > .friends-button`);
    }
  });

  it("keeps the yard's level strip, notices and Chat clear of the floating \"?\"", () => {
    const phone = media(css("styles/yard-hud.css"), "max-width: 620px");
    expect(phone).toMatch(/> \.hud--corner > \.hud-status \{[^}]*left: 48px;/);
    expect(phone).toMatch(/> \.yard-notices \{\s*top: max\(calc\(var\(--notice-top-inset\) \+ 122px\), /);
    expect(phone).toContain(".overlay__layer:has(> .build-menu:not([hidden])) > .chat-box");
    // The friend-request count sits on the critter, not on the name.
    expect(phone).toMatch(/\.account-menu__button-count \{\s*right: auto;\s*left: -6px;/);
  });

  it("tightens Workers, Shiny and event coins on a narrow phone so they share their columns", () => {
    const narrow = media(css("styles/yard-hud.css"), "max-width: 420px");
    expect(narrow).toMatch(
      /\.hud__workers-button,[^{]*\.hud__resource--shiny \.hud__resource-button,[^{]*\.hud__coins-button \{[^}]*padding: 0 6px;/,
    );
  });

  it("gives event coins the top row's last quarter on a phone, the critter alone leading it", () => {
    const phone = media(css("styles/yard-hud.css"), "max-width: 620px");
    expect(phone).toMatch(/\.hud__resource--coins \{[^}]*grid-area: 1 \/ 4;/);
    const shown = ".hud--corner:has(.hud__resource--coins:not([hidden]))";
    expect(phone).toContain(`${shown} .account-menu {
    grid-area: 1 / 1 / 2 / 2;`);
    expect(phone).toContain(`${shown} .account-menu__pill-text {
    display: none;`);
    expect(phone).toContain(`${shown} .hud__workers {
    grid-area: 1 / 2;`);
    expect(phone).toContain(`${shown} .hud__resource--shiny {
    grid-area: 1 / 3;`);
    // The four resources keep row two to themselves.
    expect(phone).toContain(".hud__resource:not(.hud__resource--shiny, .hud__resource--coins) {");
  });

  it("sizes the Build tabs to the width so Decorations fits", () => {
    const phone = media(css("styles/build-menu.css"), "max-width: 620px");
    expect(phone).toMatch(/\.build-menu__tabs \.tabs__tab \{[^}]*font-size: min\(var\(--text-sm\), 3\.1vw\);/);
  });

  it("keeps Map Room 1's corner buttons small over the map (K)", () => {
    const phone = media(css("styles/maproom1.css"), "max-width: 620px");
    expect(phone).toMatch(/\.mr1-map__home-label \{\s*display: none;/);
    expect(phone).toMatch(/\.mr1-mini \{[^}]*width: 84px;/);
  });

  it("keeps a tip's Bob small, and drops it to the bottom edge in Map Room 1 (L)", () => {
    const phone = media(css("styles/guide.css"), "max-width: 620px");
    expect(phone).toMatch(/\.guide-bob--tip \{\s*--guide-bob-size: 48px;/);
    expect(phone).toMatch(/:root:has\(\.mr1\) \.guide-bob \{\s*bottom: var\(--space-2\);/);
    // The tip's rule comes after the phone's own Bob size, or that one wins.
    expect(phone.indexOf(".guide-bob--tip {")).toBeGreaterThan(phone.indexOf("--guide-bob-size: 80px;"));
  });

  it("folds the attack's minimap and zoom behind one button on a phone (#381)", () => {
    const source = css("styles/attack.css");
    expect(source).toMatch(/^\.attack-viewtools__fold \{\s*display: none;/m);
    const phone = media(source, "max-width: 620px), (max-height: 500px");
    expect(phone).toMatch(/\.attack-viewtools__fold \{\s*display: grid;/);
    expect(phone).toMatch(/\.attack-viewtools:not\(\.attack-viewtools--open\) > :not\(\.attack-viewtools__fold\) \{\s*display: none;/);
    // On its side the status line gives the button its corner, as upright.
    expect(media(source, "min-width: 620.02px) and (max-height: 500px")).toMatch(/\.attack-status \{\s*display: none;/);
  });

  it("keeps the attack strip to one row with the menu first (#381)", () => {
    const phone = media(css("styles/attack.css"), "max-width: 620px");
    expect(phone).toMatch(/\.attack-strip \{\s*top: 0;\s*gap: var\(--space-1\);/);
    expect(phone).toMatch(/\.attack-menu \{\s*display: flex;\s*order: -1;/);
    expect(phone).toMatch(/\.attack-menu__list \{\s*left: 0;\s*right: auto;/);
    expect(media(css("styles/attack.css"), "max-width: 380px")).toMatch(/\.attack-strip__word \{\s*display: none;/);
  });

  it("shrinks the attack's minimap and zoom (M)", () => {
    const phone = media(css("styles/attack.css"), "max-width: 620px");
    expect(phone).toMatch(/\.attack-viewtools \.yard-minimap \{[^}]*width: 120px !important;/);
    expect(phone).toMatch(/\.attack-viewtools \.yard-zoom__slider,\s*\.attack-viewtools \.yard-zoom__readout \{\s*display: none;/);
  });

  it("keeps the Friends window's way back to '< [wrench] 90' on phones, in the button's ink (tester, 9 Nov)", () => {
    const source = css("friends/friends-button.css");
    const phones = media(source, "max-height: 500px), (max-width: 480px");
    expect(phones).toMatch(/\.friends-window__back > \.friends-window__group-words \{\s*display: none;/);
    expect(source).toMatch(/\.friends-window__back > \.friends-window__group-count \{[^}]*color: inherit;/);
  });
});
