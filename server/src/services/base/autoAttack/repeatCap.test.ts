import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { allowanceOf, REPEAT_CAP, REPEAT_WINDOW_SECONDS } from "./repeatCap.js";

/** Repeat attack's cap (beta 12): 100 starts in a rolling 23 hours. */

const NOW = 2_000_000_000;
const DAY = REPEAT_WINDOW_SECONDS;

describe("allowanceOf", () => {
  test("no starts: all 100 left, nothing coming back", () => {
    expect(allowanceOf([], NOW)).toEqual({ left: 100, cap: 100, nextBackAt: null });
    expect(REPEAT_CAP).toBe(100);
    expect(DAY).toBe(82_800);
  });

  test("each start counts for 23 hours and comes back one by one, oldest first", () => {
    const starts = [NOW - 3_600, NOW - 60, NOW - 7_200];
    expect(allowanceOf(starts, NOW)).toEqual({ left: 97, cap: 100, nextBackAt: NOW - 7_200 + DAY });
    // Just after the oldest comes back, the next oldest is next.
    expect(allowanceOf(starts, NOW - 7_200 + DAY)).toEqual({ left: 98, cap: 100, nextBackAt: NOW - 3_600 + DAY });
  });

  test("a start 23 hours old is back; 23 hours less a second still counts", () => {
    expect(allowanceOf([NOW - DAY], NOW).left).toBe(100);
    expect(allowanceOf([NOW - DAY - 1], NOW).left).toBe(100);
    expect(allowanceOf([NOW - DAY + 1], NOW).left).toBe(99);
  });

  test("100 or more in the window: none left, never below 0", () => {
    const hundred = Array.from({ length: 100 }, (_, i) => NOW - 50_000 + i);
    expect(allowanceOf(hundred, NOW)).toEqual({ left: 0, cap: 100, nextBackAt: NOW - 50_000 + DAY });
    expect(allowanceOf([...hundred, NOW], NOW).left).toBe(0);
  });
});

describe("attacks played by hand never count", () => {
  // Only Repeat attack writes a start: no other server file writes to the table.
  test("recordRepeatStart is called from runAutoAttack alone, and nothing else names the table", () => {
    const src = fileURLToPath(new URL("../../../", import.meta.url));
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) walk(path);
        else if (name.endsWith(".ts") && !name.endsWith(".test.ts")) files.push(path);
      }
    };
    walk(src);
    const writers = files.filter((path) => readFileSync(path, "utf8").includes("recordRepeatStart(")).map((path) => relative(src, path));
    expect(writers).toEqual(["services/base/autoAttack/autoAttack.ts"]);
    const table = files
      .filter((path) => /repeat_start\b/.test(readFileSync(path, "utf8")))
      .map((path) => relative(src, path))
      .sort();
    expect(table).toEqual(["database/migrations/20261230_CreateRepeatStart.ts", "services/base/autoAttack/repeatCap.ts"]);
  });
});
