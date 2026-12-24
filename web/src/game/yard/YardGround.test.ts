// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { Assets, Texture, type Graphics } from "pixi.js";
import type { BaseLoadResponse } from "@/api/types";
import { isFrostYard, readYard } from "./yardModel";
import { YardGround } from "./YardGround";
import { setClassicLook } from "@/game/classicLook";

/**
 * One cohesive ground (#197): grass is laid over the whole world and a margin
 * past it, the player's plot and what lies around it alike; only the own
 * yard's plot edge is drawn over it, and a foreign yard has none.
 */

const bounds = readYard({ error: 0, buildingdata: {}, storedata: {} } as unknown as BaseLoadResponse).bounds;

/** The ground's layers, in the order the constructor adds them. */
const layers = (ground: YardGround) => {
  const [surround, plot, clip, outside, boundary] = ground.root.children as Graphics[];
  return { surround: surround!, plot: plot!, clip: clip!, outside: outside!, boundary: boundary! };
};

describe("YardGround", () => {
  it("lays the ground past the whole world, not just the plot, on the own yard", () => {
    const ground = new YardGround();
    ground.layout(bounds, 1, "plot");
    const { clip, surround } = layers(ground);
    for (const layer of [clip, surround]) {
      const box = layer.getLocalBounds();
      expect(box.x).toBeLessThan(0);
      expect(box.y).toBeLessThan(0);
      expect(box.x + box.width).toBeGreaterThan(bounds.width);
      expect(box.y + box.height).toBeGreaterThan(bounds.height);
    }
    // The plot edge is drawn, along the plot diamond.
    const edge = layers(ground).boundary.getLocalBounds();
    expect(edge.width).toBeGreaterThan(0);
    expect(edge.width).toBeLessThan(bounds.width + 10);
    ground.destroy();
  });

  it("at Christmas darkens the snow outside the own plot only (neon, 28 Nov 2026)", () => {
    const load = vi.spyOn(Assets, "load").mockRejectedValue(new Error("offline"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const ground = new YardGround("original");
    ground.layout(bounds, 1, "plot");
    expect(layers(ground).outside.getLocalBounds().width).toBe(0);
    ground.setSeason("christmas");
    expect(layers(ground).outside.getLocalBounds().width).toBeGreaterThan(bounds.width);
    ground.layout(bounds, 1, "open");
    expect(layers(ground).outside.getLocalBounds().width).toBe(0);
    ground.destroy();
    load.mockRestore();
    warn.mockRestore();
  });

  it("draws no edge on a foreign yard's open ground", () => {
    const ground = new YardGround();
    ground.layout(bounds, 1, "open");
    expect(layers(ground).boundary.getLocalBounds().width).toBe(0);
    ground.destroy();
  });

  it("at Halloween fetches the dusky tile set instead of the grass", async () => {
    const load = vi.spyOn(Assets, "load").mockRejectedValue(new Error("offline"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const ground = new YardGround("original");
    ground.layout(bounds, 1, "plot");

    await ground.loadTiles();
    ground.setSeason("halloween");
    await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(14));

    const roots = load.mock.calls.map(([url]) => String(url).replace(/[^/]+$/, ""));
    expect(roots.slice(0, 7).every((root) => root === "/assets/yardbg/grass/")).toBe(true);
    expect(roots.slice(7).every((root) => root === "/assets/yardbg/spooky/")).toBe(true);
    ground.destroy();
    load.mockRestore();
    warn.mockRestore();
  });

  it("lays nothing when the yard was left while its tiles were loading", async () => {
    let arrive!: (texture: Texture) => void;
    const pending = new Promise<Texture>((resolve) => (arrive = resolve));
    const load = vi.spyOn(Assets, "load").mockReturnValue(pending as never);
    const ground = new YardGround();
    ground.layout(bounds, 1, "plot");

    const loading = ground.loadTiles();
    ground.destroy();
    arrive(Texture.WHITE);

    await expect(loading).resolves.toBe(false);
    load.mockRestore();
  });

  /** The URLs the ground asks for, after `act`, with every load failing at once. */
  const fetched = async (ground: YardGround, act: () => void = () => {}): Promise<string[]> => {
    const load = vi.spyOn(Assets, "load").mockRejectedValue(new Error("offline"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    ground.layout(bounds, 1, "plot");
    act();
    await ground.loadTiles();
    const urls = load.mock.calls.map(([url]) => String(url));
    load.mockRestore();
    warn.mockRestore();
    ground.destroy();
    return urls;
  };

  it("lays the player's picked ground, the painted ones at High quality's 2x", async () => {
    expect(await fetched(new YardGround("meadow"))).toEqual([1, 2, 3, 4].map((n) => `/assets/yardbg/meadow/layer${n}@2x.webp`));
    expect(await fetched(new YardGround("sand"))).toHaveLength(4);
    expect((await fetched(new YardGround("sand")))[0]).toBe("/assets/yardbg/sand/2167_isosand1_isosand1.png");
  });

  it("changes ground at once when the player picks another", async () => {
    const ground = new YardGround("meadow");
    const urls = await fetched(ground, () => ground.setGround("snow"));
    expect(urls.at(-1)).toBe("/assets/yardbg/snow/layer4@2x.webp");
  });

  it("dresses only the grass grounds for Halloween; a picked ground and the Inferno's lava stay", async () => {
    const meadow = new YardGround("meadow");
    meadow.setSeason("halloween");
    expect((await fetched(meadow))[0]).toBe("/assets/yardbg/spooky/2174_isograss1_isograss1.png");
    const snow = new YardGround("snow");
    snow.setSeason("halloween");
    expect((await fetched(snow))[0]).toBe("/assets/yardbg/snow/layer1@2x.webp");
    const inferno = new YardGround("snow");
    const lava = vi.spyOn(Assets, "load").mockRejectedValue(new Error("offline"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    inferno.layout(bounds, 1, "plot", "lava");
    await inferno.loadTiles();
    expect(String(lava.mock.calls[0]?.[0])).toMatch(/^\/assets\/yardbg\/lava\//);
    lava.mockRestore();
    warn.mockRestore();
    inferno.destroy();
  });

  it("draws the range ring dark only on a ground that would swallow white", () => {
    const snow = new YardGround("snow");
    snow.layout(bounds, 1, "plot");
    expect(snow.rangeInk()).not.toBeNull();
    snow.layout(bounds, 1, "plot", "lava");
    expect(snow.rangeInk()).toBeNull();
    for (const id of ["meadow", "original", "desert", "autumn", "swamp", "rock", "sand", "crater"] as const) {
      const ground = new YardGround(id);
      ground.layout(bounds, 1, "plot");
      expect(ground.rangeInk()).toBeNull();
      ground.destroy();
    }
    snow.destroy();
  });

  it("snows at Christmas on the grass grounds, each look its own snow; a picked ground and lava stay", async () => {
    try {
      setClassicLook(false);
      for (const id of ["meadow", "original"] as const) {
        const modern = new YardGround(id);
        modern.setSeason("christmas");
        expect(await fetched(modern)).toEqual([1, 2, 3, 4].map((n) => `/assets/yardbg/snow/layer${n}@2x.webp`));
      }
      const desert = new YardGround("desert");
      desert.setSeason("christmas");
      expect((await fetched(desert))[0]).toBe("/assets/yardbg/desert/layer1@2x.webp");

      setClassicLook(true);
      const classic = new YardGround("original");
      classic.setSeason("christmas");
      expect(await fetched(classic)).toEqual([1, 2, 3, 4].map((n) => `/assets/yardbg/snow-classic/layer${n}.webp`));
      expect(classic.rangeInk()).not.toBeNull();
      const rock = new YardGround("rock");
      rock.setSeason("christmas");
      expect((await fetched(rock))[0]).toBe("/assets/yardbg/rock/2180_isorock1_isorock1.png");

      // Off again after the event: the grass comes back.
      const after = new YardGround("original");
      after.setSeason("christmas");
      after.setSeason("normal");
      expect((await fetched(after))[0]).toBe("/assets/yardbg/grass/2174_isograss1_isograss1.png");
    } finally {
      setClassicLook(false);
    }
  });
  it("lays a Frostmaw yard on snow in every season and look; every other yard keeps its ground (owner, 9 Dec 2026)", async () => {
    const load = { error: 0, buildingdata: {}, storedata: {} };
    const frost = readYard({ ...load, frostmaw: true } as unknown as BaseLoadResponse);
    const tribe = readYard({ ...load, wildMonster: true } as unknown as BaseLoadResponse, { wild: true });
    const own = readYard(load as unknown as BaseLoadResponse);
    const inferno = readYard({ ...load, frostmaw: true, type: "inferno" } as unknown as BaseLoadResponse);
    expect(isFrostYard(frost)).toBe(true);
    expect([tribe, own, inferno].map(isFrostYard)).toEqual([false, false, false]);
    try {
      setClassicLook(false);
      for (const id of ["original", "meadow", "desert"] as const) {
        const modern = new YardGround(id);
        expect(await fetched(modern, () => modern.setFrostYard(true))).toEqual(
          [1, 2, 3, 4].map((n) => `/assets/yardbg/snow/layer${n}@2x.webp`),
        );
      }
      const plain = new YardGround("original");
      expect((await fetched(plain, () => plain.setFrostYard(false)))[0]).toBe("/assets/yardbg/grass/2174_isograss1_isograss1.png");
      // Halloween dresses a normal yard's grass, never a Frostmaw yard's snow.
      const spooky = new YardGround("original");
      spooky.setSeason("halloween");
      expect((await fetched(spooky, () => spooky.setFrostYard(true)))[0]).toBe("/assets/yardbg/snow/layer1@2x.webp");
      // The next yard shown is a normal one: its grass comes back.
      const next = new YardGround("original");
      next.setFrostYard(true);
      expect((await fetched(next, () => next.setFrostYard(false)))[0]).toBe("/assets/yardbg/grass/2174_isograss1_isograss1.png");

      setClassicLook(true);
      const classic = new YardGround("original");
      expect(await fetched(classic, () => classic.setFrostYard(true))).toEqual(
        [1, 2, 3, 4].map((n) => `/assets/yardbg/snow-classic/layer${n}.webp`),
      );
      expect(classic.rangeInk()).not.toBeNull();
    } finally {
      setClassicLook(false);
    }
  });

  it("lays the swamp under Brukkarg's event yards in both looks, whatever the season or the pick", async () => {
    const read = (baseid: string) => readYard({ error: 0, baseid, buildingdata: {}, storedata: {} } as unknown as BaseLoadResponse);
    expect(["901", "905", "906", "915", "916", "918"].map((id) => read(id).swamp)).toEqual([true, true, true, true, true, true]);
    expect([read("900").swamp, read("919").swamp, read("12345").swamp]).toEqual([undefined, undefined, undefined]);
    expect(read("904").brukkarg?.twinTesla).toBe(true);
    expect(read("906").brukkarg).toBeUndefined();

    const urls: string[] = [];
    const load = vi.spyOn(Assets, "load").mockImplementation(((url: string) => {
      urls.push(url);
      return Promise.reject(new Error("offline"));
    }) as never);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      for (const classic of [false, true]) {
        setClassicLook(classic);
        for (const season of ["normal", "christmas", "halloween", "thanksgiving"] as const) {
          urls.length = 0;
          const ground = new YardGround("original");
          ground.setSeason(season);
          ground.setSwampYard(true);
          ground.layout(bounds, 1, "open");
          await ground.loadTiles();
          expect(urls).toEqual([1, 2, 3, 4].map((n) => `/assets/yardbg/swamp/layer${n}@2x.webp`));
          expect(ground.seasonSnow).toBe(false);
          // Home again: the player's own ground.
          urls.length = 0;
          ground.setSwampYard(false);
          ground.layout(bounds, 1, "plot");
          await ground.loadTiles();
          expect(urls[0]).not.toContain("swamp");
          ground.destroy();
        }
      }
    } finally {
      setClassicLook(false);
      load.mockRestore();
      warn.mockRestore();
    }
  });
});
