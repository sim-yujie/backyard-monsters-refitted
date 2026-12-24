import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { Texture, TextureSource } from "pixi.js";
import { describe, expect, it, vi } from "vitest";
import { spriteFor } from "@/game/attack/monsterSprites";
import { GIANT_FILES_HELD, GiantPokeyTextures, giantCell, warmGiantPokey } from "./giantPokey";

const flush = () => new Promise((done) => setTimeout(done));
const sheet = (width: number, height: number) =>
  new Texture({ source: new TextureSource({ width, height, resolution: 16 }) });

describe("the giant Pokey's own pictures", () => {
  it("has a file for every heading in both looks", () => {
    const pokey = spriteFor("C1", 1)!;
    for (const classic of [false, true])
      for (let column = 0; column < pokey.directions; column++) {
        const file = resolve(__dirname, "../../../../server/public", `.${giantCell(classic, column, 0).url}`);
        expect(existsSync(file), file).toBe(true);
      }
  });

  it("draws nothing of its own until the picture is in, then the same cell, sharper", async () => {
    const load = vi.fn(async () => sheet(96, 75));
    const giant = new GiantPokeyTextures(load, vi.fn());
    expect(giant.frame(false, 17, 5)).toBeNull();
    expect(giant.frame(false, 17, 6)).toBeNull();
    await flush();
    const cell = giant.frame(false, 17, 5)!;
    // The ordinary cell's size, so nothing about the giant's size or place changes.
    expect([cell.width, cell.height]).toEqual([36, 29]);
    expect([cell.frame.x, cell.frame.y]).toEqual([24, 25]);
    expect([cell.trim?.x, cell.trim?.y]).toEqual([3, 4]);
    expect(giant.frame(false, 17, 5)).toBe(cell);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("asks for a missing picture once and leaves the ordinary one", async () => {
    const load = vi.fn(async () => Promise.reject(new Error("404")));
    const giant = new GiantPokeyTextures(load, vi.fn());
    giant.frame(true, 17, 0);
    await flush();
    expect(giant.frame(true, 17, 0)).toBeNull();
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("gives its pictures back with the fight, also one still on its way", async () => {
    const unload = vi.fn();
    const giant = new GiantPokeyTextures(async () => sheet(96, 75), unload);
    giant.frame(false, 17, 1);
    await flush();
    giant.frame(false, 18, 1);
    giant.destroy();
    await flush();
    expect(unload.mock.calls.map(([url]) => url)).toEqual([giantCell(false, 17, 0).url, giantCell(false, 18, 0).url]);
  });

  it("holds only the headings shown last, so a spinning giant does not fill a phone", async () => {
    const unload = vi.fn();
    const giant = new GiantPokeyTextures(async () => sheet(96, 75), unload);
    for (let column = 0; column < GIANT_FILES_HELD; column++) giant.frame(false, column, 1);
    await flush();
    const first = giant.frame(false, 0, 1);
    giant.frame(false, 20, 1);
    await flush();
    // Heading 0 was just shown again: heading 1 is the one to go.
    expect(unload.mock.calls.map(([url]) => url)).toEqual([giantCell(false, 1, 0).url]);
    expect(giant.frame(false, 0, 1)).toBe(first);
    expect(giant.frame(false, 1, 1)).toBeNull();
  });

  it("gives back what was fetched ahead and never shown", () => {
    const unload = vi.fn();
    const urls = warmGiantPokey(false, async () => sheet(96, 75));
    new GiantPokeyTextures(async () => sheet(96, 75), unload).destroy();
    expect(unload.mock.calls.map(([url]) => url)).toEqual(urls);
  });

  it("warms the usual headings, and Classic's one file once", () => {
    const load = vi.fn(async () => sheet(96, 75));
    expect(warmGiantPokey(false, load)).toHaveLength(7);
    expect(warmGiantPokey(true, load)).toHaveLength(1);
  });
});
