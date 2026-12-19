import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * No `:has()` rule may end in a compound that names nothing (Beta 13, after
 * the chat lag of bug report 113).
 *
 * In a rule like `.a:has(> .b) > :not(.c)` the part after the `:has()` says
 * which elements to restyle when `.a`'s `:has()` might have changed. Chrome
 * keeps that part for all `:has()` rules of the page together, and a
 * compound with no class, id, attribute or tag of its own (`:not(.c)`, `*`)
 * makes it "everything under the element". Then any element put in or taken
 * out under the HUD, or any `hidden` flipped there, restyled the whole HUD:
 * about 390 elements and 22 ms on a 6x slowed phone for one inserted span.
 * Seven such rules did it; with them rewritten it is about 50 elements and
 * 4 ms (numbers in the PR that added this test).
 *
 * Write such a rule with the `:has()` on the element itself
 * (`.a > :not(.c):has(~ .b), .a > .b ~ :not(.c)`), or with a class the code
 * sets (`.overlay__layer--placing`).
 */

const src = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

const sheets = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sheets(path);
    return entry.name.endsWith(".css") ? [path] : [];
  });

/** Splits at `seps` outside brackets and parentheses. */
const splitTop = (text: string, isSep: (text: string, i: number) => number): string[] => {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "(" || c === "[") depth++;
    else if (c === ")" || c === "]") depth--;
    else if (depth === 0) {
      const width = isSep(text, i);
      if (width > 0) {
        out.push(text.slice(start, i));
        start = i + width;
        i += width - 1;
      }
    }
  }
  out.push(text.slice(start));
  return out.map((part) => part.trim()).filter(Boolean);
};

const commas = (text: string): string[] => splitTop(text, (t, i) => (t[i] === "," ? 1 : 0));

/** The compounds of one complex selector, left to right. */
const compounds = (selector: string): string[] =>
  splitTop(selector.replace(/\s*([>+~])\s*/g, " $1 "), (t, i) => (t[i] === " " ? 1 : 0)).filter(
    (part) => !/^[>+~]$/.test(part),
  );

/** The functional pseudo-classes in a compound, as [name, argument]. */
const functions = (compound: string): Array<[string, string]> => {
  const out: Array<[string, string]> = [];
  const pattern = /:([a-z-]+)\(/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(compound))) {
    let depth = 1;
    let j = pattern.lastIndex;
    while (j < compound.length && depth > 0) {
      if (compound[j] === "(") depth++;
      else if (compound[j] === ")") depth--;
      j++;
    }
    out.push([match[1] ?? "", compound.slice(pattern.lastIndex, j - 1)]);
    pattern.lastIndex = j;
  }
  return out;
};

/** Whether a compound names something Chrome can restyle by: a class, id, attribute or tag. */
const namesSomething = (compound: string): boolean => {
  let bare = compound;
  for (const [name, argument] of functions(compound)) {
    bare = bare.replace(`:${name}(${argument})`, "");
    // :is() and :where() name something when each of their choices does.
    if ((name === "is" || name === "where") && commas(argument).every((choice) => namesSomething(lastOf(choice)))) {
      return true;
    }
  }
  bare = bare.replace(/::?[a-z-]+/g, "");
  return /[.#[]/.test(bare) || /^[a-z]/i.test(bare);
};

const lastOf = (selector: string): string => compounds(selector).at(-1) ?? "";

/** The selectors of `css` whose `:has()` is not on the last compound and whose last compound names nothing. */
export const wholeSubtreeHasRules = (css: string): string[] => {
  const bad: string[] = [];
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "");
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "{") {
      const prelude = text.slice(start, i).trim();
      start = i + 1;
      if (prelude.startsWith("@") || !prelude.includes(":has(")) continue;
      for (const selector of commas(prelude)) {
        const parts = compounds(selector);
        const last = parts.length - 1;
        let anchor = -1;
        parts.forEach((part, index) => {
          if (part.includes(":has(")) anchor = index;
        });
        if (anchor >= 0 && anchor < last && !namesSomething(parts[last] ?? "")) bad.push(selector);
      }
    } else if (c === "}" || c === ";") start = i + 1;
  }
  return bad;
};

describe(":has() rules that restyle everything under them", () => {
  it("finds a featureless last compound after a :has()", () => {
    expect(wholeSubtreeHasRules(".a:has(> .b) > :not(.c) { x: y; }")).toEqual([".a:has(> .b) > :not(.c)"]);
    expect(wholeSubtreeHasRules(".a:has(> .b) > * { x: y; }")).toEqual([".a:has(> .b) > *"]);
    expect(wholeSubtreeHasRules("@media (x) { .a .b:has(.c) .d > :not([hidden]) { x: y; } }")).toHaveLength(1);
  });

  it("lets a named last compound, or a :has() on the last compound, pass", () => {
    const fine = [
      ".a:has(> .b) > .c { x: y; }",
      ".a:has(> .b) > :not(.c).d { x: y; }",
      ".a:has(> .b) > button { x: y; }",
      ".a:has(> .b) > [hidden] { x: y; }",
      ".a:has(> .b) > :is(.c, .d) { x: y; }",
      ".a > :not(.c):has(~ .b), .a > .b ~ :not(.c) { x: y; }",
      ":root:has(.x) { x: y; }",
      ".a:not(:has(> .b)) > .c { x: y; }",
    ];
    for (const css of fine) expect(wholeSubtreeHasRules(css), css).toEqual([]);
    expect(wholeSubtreeHasRules(".a:has(> .b) > :is(.c, *) { x: y; }")).toHaveLength(1);
  });

  it("none in the game's stylesheets", () => {
    const found = sheets(src).flatMap((path) =>
      wholeSubtreeHasRules(readFileSync(path, "utf8")).map((selector) => `${relative(src, path)}: ${selector}`),
    );
    expect(found).toEqual([]);
  });
});
