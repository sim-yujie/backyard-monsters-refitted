import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { printFiles, watcherFiles } from "./frostChain";

const PUBLIC = path.resolve(__dirname, "../../../../server/public");
const local = (url: string): string => path.join(PUBLIC, url.split("?")[0] ?? "");
const json = <T>(url: string): T => JSON.parse(readFileSync(local(url), "utf8")) as T;

interface Watcher {
  frame: [number, number];
  anchor: [number, number];
  frames: number;
  idle: number[];
  walk: number[];
  turn?: number;
  shadow: { file: string };
}

describe("the owner's picked Frostmaw art is shipped (desk 8 Dec 2026)", () => {
  it("watcher A take 4 in both looks; Modern walks 6-8 only, Classic turns on 5 then walks 6-8", () => {
    for (const classic of [true, false]) {
      const files = watcherFiles(classic);
      const art = json<Watcher>(files.json);
      expect(existsSync(local(files.strip)), files.strip).toBe(true);
      expect(existsSync(local(`${files.shadowDir}${art.shadow.file}`))).toBe(true);
      for (const frame of [...art.idle, ...art.walk]) {
        expect(frame).toBeGreaterThanOrEqual(1);
        expect(frame).toBeLessThanOrEqual(art.frames);
      }
    }
    const modern = json<Watcher>(watcherFiles(false).json);
    expect(modern.walk).toEqual([6, 7, 8]);
    expect(modern.turn).toBeUndefined();
    const classic = json<Watcher>(watcherFiles(true).json);
    expect(classic.walk).toEqual([5, 6, 7, 8]);
    expect(classic.turn).toBe(5);
  });

  it("footprints B: Classic 7 marks, Modern 6, every one shipped", () => {
    const counts: Record<string, number> = {};
    for (const classic of [true, false]) {
      const files = printFiles(classic);
      const art = json<{ prints: { file: string }[] }>(files.json);
      expect(existsSync(local(files.trail)), files.trail).toBe(true);
      for (const print of art.prints) expect(existsSync(local(`${files.dir}${print.file}`)), print.file).toBe(true);
      counts[classic ? "classic" : "modern"] = art.prints.length;
    }
    expect(counts).toEqual({ classic: 7, modern: 6 });
  });
});
