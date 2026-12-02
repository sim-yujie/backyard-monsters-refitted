import { Container, Texture } from "pixi.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { KRAMPUS_SHARD_HIT_TICKS } from "@/game/combat/rules/champions";
import { iceShardLook } from "../iceShard/iceShardFx";
import atlas from "./spikesAtlas.json";
import {
  KrampusSpikesFx,
  RIDGE_HIT_MS,
  RIDGE_HIT_TICKS,
  RIDGE_LASTS_MS,
  RIDGE_STEPS,
  CUT_MS,
  fanAzimuth,
  ridgePieces,
  ridgeSheetUrl,
  type RidgePiece,
  type TrackPoint,
} from "./spikesFx";

const LEVELS = [4, 5, 6];
/** Krampus at the left; Fomor up and to the right, its ground point ~185 px from his feet, hovering ~110 px up. */
const feet = { x: 100, y: 300 };
const head = { x: 100, y: 240 };
const ground = { x: 250, y: 190 };
const air = { x: 250, y: 80 };
const still: TrackPoint[] = [{ ms: 0, ground, air }];
const at = (ageMs: number, level = 6, track = still, low = false, from = feet): RidgePiece[] =>
  ridgePieces({ level, head: { x: from.x, y: from.y - 60 }, feet: from, track, ageMs, seed: 3, low });
const step = (pieces: RidgePiece[], n: number): RidgePiece[] => pieces.filter((p) => p.step === n);
const mid = (window: readonly [number, number]): number => (window[0] + window[1]) / 2;
/** A piece's drawn height in game px (its cell's height times its scale). */
const drawnTall = (p: RidgePiece): number => {
  const cell = (atlas as unknown as { cells: Record<string, number[]> }).cells[p.cell]!;
  return cell[3]! * Math.abs(p.scaleY);
};

describe("Krampus's ice spikes (owner's pick A, ground line)", () => {
  it("lands 40 ticks (0.5 s) after the swing and is gone before his next shard 1.4 s later", () => {
    expect(RIDGE_HIT_TICKS).toBe(KRAMPUS_SHARD_HIT_TICKS);
    expect(RIDGE_HIT_MS).toBe(500);
    // the flyer's number pops as the cluster closes
    for (const level of LEVELS) expect(iceShardLook(level).lands).toBe(RIDGE_HIT_TICKS);
    expect(RIDGE_LASTS_MS).toBeLessThan(1400);
    for (const level of LEVELS) {
      expect(at(RIDGE_LASTS_MS + 1, level)).toEqual([]);
      expect(at(1399, level)).toEqual([]);
      expect(at(RIDGE_LASTS_MS - 1, level).every((p) => p.alpha < 0.15), `L${level} fades out`).toBe(true);
    }
  });

  it("has every cell it draws in its atlas", () => {
    const cells = (atlas as unknown as { cells: Record<string, unknown> }).cells;
    const seen = new Set<string>();
    for (const level of LEVELS) {
      for (let t = 0; t <= RIDGE_LASTS_MS; t += 10) for (const p of at(t, level)) seen.add(p.cell);
      for (let a = 0; a < 8; a += 1) {
        const far = { x: ground.x + Math.cos(a) * 185, y: ground.y + Math.sin(a) * 92 };
        for (let t = 0; t <= RIDGE_LASTS_MS; t += 25) for (const p of at(t, level, still, false, far)) seen.add(p.cell);
      }
    }
    expect(seen.size).toBeGreaterThan(40);
    for (const cell of seen) expect(cells[cell], cell).toBeDefined();
  });

  it("shows each of the eight steps in its own window, in order", () => {
    // 1. charge up, alone
    expect(new Set(at(mid(RIDGE_STEPS.charge) - 40).map((p) => p.step))).toEqual(new Set([1]));
    // 2. spikes popping out of the ground along the line, dozens by the end of the line
    expect(step(at(mid(RIDGE_STEPS.spikes)), 2).length).toBeGreaterThanOrEqual(10);
    expect(step(at(RIDGE_STEPS.spikes[1] + 20), 2).length).toBeGreaterThanOrEqual(30);
    // 3. each bigger toward the flyer
    const ridge = step(at(RIDGE_STEPS.fan[1]), 2);
    const near = ridge.filter((p) => Math.hypot(p.x - feet.x, p.y - feet.y) < 40);
    const far = ridge.filter((p) => Math.hypot(p.x - ground.x, p.y - ground.y) < 40);
    const tallest = (ps: RidgePiece[]): number => Math.max(...ps.map(drawnTall));
    expect(tallest(far)).toBeGreaterThan(2.5 * tallest(near));
    // 4. side spikes fanned out
    expect(step(at(RIDGE_STEPS.fan[1]), 4).length).toBeGreaterThanOrEqual(10);
    expect(step(at(RIDGE_STEPS.fan[0] - 5), 4)).toEqual([]);
    // 5. the floor cracks under the flyer, chunks flying
    const cracks = step(at(RIDGE_STEPS.crack[1]), 5);
    expect(cracks.some((p) => p.cell.startsWith("crack") && p.layer === "ground" && p.x === ground.x)).toBe(true);
    expect(cracks.some((p) => p.cell.startsWith("chunk"))).toBe(true);
    // 7. melting from the top, then shards
    expect(at(mid(RIDGE_STEPS.melt)).some((p) => /_(1|2|3)$/.test(p.cell) && (p.cell.startsWith("spire") || p.cell.startsWith("ridge")))).toBe(true);
    expect(step(at(mid(RIDGE_STEPS.shatter)), 7).length).toBeGreaterThanOrEqual(20);
    // 8. mist, snow and sparkles
    const frost = step(at(RIDGE_HIT_MS + 450), 8);
    for (const kind of ["mist", "snow", "sparkle"]) expect(frost.some((p) => p.cell.startsWith(kind)), kind).toBe(true);
  });

  it("closes the cluster round the flyer as the hit lands: spires behind and in front of it, reaching past its middle", () => {
    for (const level of LEVELS) {
      const before = step(at(RIDGE_STEPS.cluster[0] - 5, level), 6).filter((p) => p.cell.startsWith("spire"));
      expect(before, `L${level} not before`).toEqual([]);
      const spires = step(at(RIDGE_HIT_MS, level), 6).filter((p) => p.cell.startsWith("spire"));
      expect(spires.length).toBeGreaterThanOrEqual(6);
      expect(spires.some((p) => p.byFlyer === -1)).toBe(true);
      expect(spires.some((p) => p.byFlyer === 1)).toBe(true);
      // the tallest reaches from the ground past the flyer's middle
      const top = Math.max(...spires.map(drawnTall));
      expect(top).toBeGreaterThan(ground.y - air.y);
      // about the flyer's width: every spire foot within ~40 px of the ground under it
      for (const p of spires) expect(Math.abs(p.x - ground.x)).toBeLessThan(40);
    }
  });

  it("draws a line at any distance and in any direction, even with the flyer right over him", () => {
    for (const distance of [0, 15, 60, 120, 185]) {
      for (let a = 0; a < 8; a += 1) {
        const from = { x: ground.x - Math.cos(a) * distance, y: ground.y - Math.sin(a) * distance * 0.5 };
        const pieces = at(RIDGE_STEPS.fan[1], 6, still, false, from);
        expect(step(pieces, 2).length, `${distance} px, way ${a}`).toBeGreaterThanOrEqual(12);
        for (const p of pieces) {
          expect(Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.scaleX)).toBe(true);
        }
      }
    }
  });

  it("steers spikes not yet out toward a moving flyer, and leaves those out where they are", () => {
    const moved = { x: ground.x + 40, y: ground.y + 10 };
    const track: TrackPoint[] = [
      { ms: 0, ground, air },
      { ms: 200, ground: moved, air: { x: moved.x, y: moved.y - 110 } },
    ];
    const before = step(at(190, 6, track), 2);
    const after = step(at(190, 6, track.slice(0, 1)), 2);
    expect(before).toEqual(after);
    // the last spike, born after the flyer moved, ends by its new ground point
    const end = step(at(RIDGE_STEPS.spikes[1] + 5, 6, track), 2);
    const last = end.reduce((best, p) => (Math.hypot(p.x - moved.x, p.y - moved.y) < Math.hypot(best.x - moved.x, best.y - moved.y) ? p : best));
    expect(Math.hypot(last.x - moved.x, last.y - moved.y)).toBeLessThan(20);
  });

  it("reduce effects drops the chunks, mist and snow", () => {
    const pieces: RidgePiece[] = [];
    for (let t = 0; t <= RIDGE_LASTS_MS; t += 20) pieces.push(...at(t, 6, still, true));
    expect(pieces.some((p) => /^(chunk|mist|snow)/.test(p.cell))).toBe(false);
  });

  it("fans lean outwards from the line on both sides", () => {
    expect(fanAzimuth({ x: -1, y: 0 })).toEqual({ a: 0, mirror: false });
    expect(fanAzimuth({ x: 1, y: 0 })).toEqual({ a: 0, mirror: true });
    expect(fanAzimuth({ x: 0, y: -1 }).a).toBe(3);
    expect(fanAzimuth({ x: 0, y: 1 }).a).toBe(4);
    expect(fanAzimuth({ x: -0.7, y: -0.35 })).toEqual({ a: 1, mirror: false });
    expect(fanAzimuth({ x: 0.7, y: 0.35 })).toEqual({ a: 2, mirror: true });
  });

  it("loads a half and a quarter copy on Medium and Low", () => {
    expect(ridgeSheetUrl("high")).toBe("/assets/fx/krampusspikes/ridge.modern.webp");
    expect(ridgeSheetUrl("medium")).toBe("/assets/fx/krampusspikes/ridge.modern@0.5x.webp");
    expect(ridgeSheetUrl("low")).toBe("/assets/fx/krampusspikes/ridge.modern@0.25x.webp");
  });
});

describe("KrampusSpikesFx", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const host = (load: (url: string) => Promise<Texture>, classic = false) => {
    const airLayer = new Container();
    const groundLayer = new Container();
    const depth = new Container();
    return {
      depth,
      fx: new KrampusSpikesFx({
        air: () => airLayer,
        ground: () => groundLayer,
        depth: () => depth,
        feet: (id) => (id === 1 ? feet : ground),
        target: () => air,
        zAt: (_x, y) => y,
        zFlyer: () => 998.5,
        wanted: () => true,
        classic,
        low: false,
        quality: "medium",
        load,
      }),
    };
  };

  it("in the Modern look draws the spikes once the sheet is in, the flyer inside the cluster", async () => {
    const load = vi.fn((_url: string) => Promise.resolve(Texture.WHITE));
    const { fx, depth } = host(load);
    expect(fx.on).toBe(true);
    expect(load).not.toHaveBeenCalled();
    // A shot before the sheet is in starts its load and leaves the Glacier Volley to stand in.
    expect(fx.shoot(0, 1, head, 2, 6, air)).toBe(false);
    await Promise.resolve();
    await Promise.resolve();
    expect(load).toHaveBeenCalledTimes(1);
    expect(load.mock.calls[0]![0]).toContain("/assets/fx/krampusspikes/ridge.modern@0.5x.webp");
    expect(fx.shoot(0, 1, head, 2, 6, air)).toBe(true);
    fx.update(RIDGE_HIT_TICKS);
    const shown = depth.children.filter((child) => child.visible);
    expect(shown.some((child) => child.zIndex === 999)).toBe(true);
    expect(shown.some((child) => child.zIndex === 998)).toBe(true);
    fx.update(Math.ceil(RIDGE_LASTS_MS / 12.5) + 1);
    expect(fx.live).toBe(0);
    expect(depth.children.filter((child) => child.visible)).toHaveLength(0);
    fx.destroy();
  });

  it("with Monster Speed (a shard every 76 ticks) the last shot's tail fades out as the next one starts", async () => {
    const load = vi.fn((_url: string) => Promise.resolve(Texture.WHITE));
    const { fx } = host(load);
    fx.update(0);
    await Promise.resolve();
    await Promise.resolve();
    expect(fx.shoot(0, 1, head, 2, 6, air)).toBe(true);
    fx.update(75);
    expect(fx.shoot(76, 1, head, 2, 6, air)).toBe(true);
    fx.update(76);
    expect(fx.live).toBe(2);
    // the old one gone CUT_MS later, the new one still playing
    fx.update(76 + Math.ceil(CUT_MS / 12.5) + 1);
    expect(fx.live).toBe(1);
    fx.destroy();
  });

  it("fades a cut shot's pieces out over CUT_MS", () => {
    const cutAt = 950;
    const whole = at(cutAt + 10);
    const cutPieces = ridgePieces({ level: 6, head: { x: feet.x, y: feet.y - 60 }, feet, track: still, ageMs: cutAt + 75, seed: 3, cutMs: cutAt });
    expect(whole.length).toBeGreaterThan(0);
    expect(Math.max(...cutPieces.map((p) => p.alpha))).toBeLessThan(0.75);
    expect(ridgePieces({ level: 6, head, feet, track: still, ageMs: cutAt + CUT_MS + 1, seed: 3, cutMs: cutAt })).toEqual([]);
  });

  it("keeps the Glacier Volley in the Classic look", async () => {
    const load = vi.fn((_url: string) => Promise.resolve(Texture.WHITE));
    const { fx } = host(load, true);
    expect(fx.on).toBe(false);
    fx.preload();
    fx.update(0);
    await Promise.resolve();
    expect(fx.shoot(0, 1, head, 2, 6, air)).toBe(false);
    expect(load).not.toHaveBeenCalled();
    fx.destroy();
  });

  it("falls back to today's volley when the sheet fails", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { fx } = host(() => Promise.reject(new Error("404")));
    fx.preload();
    await Promise.resolve();
    await Promise.resolve();
    expect(fx.shoot(0, 1, head, 2, 6, air)).toBe(false);
    fx.destroy();
  });

  it("preload fetches the sheet before his first shot, once, so the first shot is spikes", async () => {
    const load = vi.fn((_url: string) => Promise.resolve(Texture.WHITE));
    const { fx } = host(load);
    fx.preload();
    fx.preload();
    expect(load).toHaveBeenCalledTimes(1);
    await Promise.resolve();
    await Promise.resolve();
    expect(fx.shoot(0, 1, head, 2, 6, air)).toBe(true);
    expect(load).toHaveBeenCalledTimes(1);
    fx.destroy();
  });
});
