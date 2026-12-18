// The kit's backgrounds (owner, 18 Dec 2026: "use more than 1 sheet for the
// background"): every variant has its wide and tall picture on disk, each the
// size of the first one, and the table in kit.css hands each family its own.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const here = dirname(fileURLToPath(import.meta.url));
const css = readFileSync(join(here, "styles/kit.css"), "utf8");
const pub = join(here, "../../public");
const VARIANTS = ["a", "b", "c", "d", "e"] as const;

/** A webp's width and height from its VP8/VP8L/VP8X header. */
const webpSize = (file: string): [number, number] => {
  const b = readFileSync(file);
  const kind = b.toString("ascii", 12, 16);
  if (kind === "VP8X") return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)];
  if (kind === "VP8L") {
    const bits = b.readUInt32LE(21);
    return [1 + (bits & 0x3fff), 1 + ((bits >> 14) & 0x3fff)];
  }
  return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
};

const urlOf = (name: string): string => {
  const m = new RegExp(`--${name}:\\s*url\\("([^"]+)"\\)`).exec(css);
  if (!m?.[1]) throw new Error(`no --${name} in kit.css`);
  return m[1];
};

describe("kit backgrounds", () => {
  it.each(VARIANTS)("variant %s has a wide and a tall picture the size of the first", (v) => {
    for (const [tall, size] of [
      ["", [1536, 1024]],
      ["-tall", [1024, 1536]],
    ] as const) {
      const file = join(pub, urlOf(`kit-bg-${v}${tall}`));
      expect(existsSync(file), file).toBe(true);
      expect(webpSize(file)).toEqual(size);
    }
  });

  it("each window family wears its own background", () => {
    const family = (cls: string): string | undefined => {
      let last: string | undefined;
      for (const m of css.matchAll(/\.panel:is\(([^)]*)\)\s*\{[^}]*--kit-bg:\s*var\(--kit-bg-([a-e])\)/g)) {
        if (m[1]?.split(",").map((s) => s.trim()).includes(cls)) last = m[2];
      }
      return last;
    };
    expect(family(".building-window")).toBe("a");
    expect(family(".shop-screen")).toBe("b");
    expect(family(".build-menu")).toBe("b");
    expect(family(".mail-screen")).toBe("c");
    expect(family(".friends-screen")).toBe("c");
    expect(family(".goals-panel")).toBe("d");
    expect(family(".ach-screen")).toBe("d");
    expect(family(".attack-army")).toBe("e");
    expect(family(".attack-end")).toBe("e");
    expect(family(".win-alliance")).toBe("c");
    expect(family(".win-settings")).toBe("d");
    expect(family(".win-popup")).toBe("a");
  });
});
