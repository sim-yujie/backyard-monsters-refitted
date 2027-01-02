import { describe, expect, it } from "vitest";
import {
  BASE_NUMBERS,
  EMPTY_SET,
  SetSum,
  WORLD_CELLS,
  baseNumber,
  baseOfNumber,
  cellNumber,
  cellOfNumber,
  decodeNumbers,
  encodeNumbers,
  isOwnChange,
  readSightVersion,
  sightVersion,
  versionOfNumbers,
} from "./sightCells";

const decoded = (text: string, limit = WORLD_CELLS): number[] => {
  const out: number[] = [];
  decodeNumbers(text, limit, (n) => out.push(n));
  return out;
};

describe("sets of numbers as text", () => {
  it.each([
    ["nothing", []],
    ["the first cell", [0]],
    ["the last cell", [WORLD_CELLS - 1]],
    ["both ends", [0, WORLD_CELLS - 1]],
    ["runs and single ones", [3, 4, 5, 9, 200, 201, 70_000]],
    ["a run past one byte", Array.from({ length: 800 }, (_, i) => 1_000 + i)],
    ["a long set", Array.from({ length: 30_000 }, (_, i) => i * 7)],
  ])("gives back %s", (_, numbers) => {
    expect(decoded(encodeNumbers(numbers))).toEqual(numbers);
  });

  it("holds the whole world in a few bytes", () => {
    const all = Array.from({ length: WORLD_CELLS }, (_, i) => i);
    const text = encodeNumbers(all);
    expect(text.length).toBeLessThan(12);
    expect(decoded(text)).toHaveLength(WORLD_CELLS);
  });

  it("refuses text that is cut short, out of range, or not base64", () => {
    expect(() => decoded(btoa("\u0005"))).toThrow();
    expect(() => decoded(btoa("\u00ff\u00ff\u00ff\u00ff\u00ff\u00ff"))).toThrow();
    expect(() => decoded(encodeNumbers([WORLD_CELLS]))).toThrow();
    expect(() => decoded("***")).toThrow();
  });

  it("names cells and bases by number, both ways", () => {
    for (const [x, y, reach] of [[0, 0, 0], [799, 799, 11], [12, 700, 4]] as const) {
      expect(cellOfNumber(cellNumber(x, y))).toEqual({ x, y });
      expect(baseOfNumber(baseNumber(x, y, reach))).toEqual({ x, y, reach });
    }
    expect(baseNumber(799, 799, 255)).toBe(BASE_NUMBERS - 1);
  });
});

describe("versions", () => {
  it("depend on what the set holds, not on how it came to", () => {
    const a = new SetSum();
    for (const n of [1, 2, 3, 9]) a.add(n);
    a.remove(9);
    expect(a.version).toBe(versionOfNumbers([3, 1, 2]));
    expect(a.version).not.toBe(versionOfNumbers([3, 1]));
    for (const n of [1, 2, 3]) a.remove(n);
    expect(a.version).toBe(EMPTY_SET);
  });

  it("differ for every single number, and every pair of neighbours", () => {
    const seen = new Set<string>();
    for (let n = 0; n < 50_000; n++) {
      seen.add(versionOfNumbers([n]));
      seen.add(versionOfNumbers([n, n + 1]));
    }
    expect(seen.size).toBe(100_000);
  });

  it("read back from an sv, and nothing else does", () => {
    const versions = { own: versionOfNumbers([5]), att: EMPTY_SET, ally: "-" };
    expect(readSightVersion(sightVersion(versions))).toEqual(versions);
    for (const sv of ["", "1a2b3c4d", "a.b", "a.b.c.d", "a..b", "A.b.c"]) {
      expect(readSightVersion(sv), sv).toBeNull();
    }
  });

  it("tell the player's own change from a mate's", () => {
    expect(isOwnChange("a.b.c", "a.b.d")).toBe(false);
    expect(isOwnChange("a.b.c", "a.b.c")).toBe(false);
    expect(isOwnChange("a.b.c", "x.b.d")).toBe(true);
    expect(isOwnChange("a.b.c", "a.x.c")).toBe(true);
    expect(isOwnChange("a.b.-", "a.b.c")).toBe(true);
    expect(isOwnChange("a.b.c", "a.b.-")).toBe(true);
    expect(isOwnChange("", "a.b.c")).toBe(true);
    expect(isOwnChange("1a2b3c4d", "a.b.c")).toBe(true);
  });
});
