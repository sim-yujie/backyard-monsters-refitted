import { expect } from "vitest";
import type { Point } from "@/game/yard/YardGrid";
import { GROUND_SQUASH, noise } from "../kit";
import { areaCount, areaExtent, planArea, type AreaKit, type AreaSpecs } from "./area";

/**
 * The checks every batch-1 area move's kit must pass (tests only): it fills
 * its true reach and no more, keeps to the piece caps, grows with the Lab
 * level, is over before the next swing, and Classic is paint at full
 * strength. Each ability's test calls these with its own numbers.
 */

const RANKS = [1, 2, 3] as const;
const FEET: Point = { x: 400, y: 300 };

/** A few targets inside the reach, world px (squashed on screen), steady per seed. */
export const someTargets = (radius: number, count: number, seed: number): Point[] =>
  Array.from({ length: count }, (_, i) => {
    const angle = noise(seed, i) * Math.PI * 2;
    const far = (0.2 + 0.8 * noise(seed, i + 50)) * radius;
    return { x: FEET.x + Math.cos(angle) * far, y: FEET.y + Math.sin(angle) * far * GROUND_SQUASH };
  });

export const plan = (
  kit: AreaKit,
  rank: number,
  radius: number,
  options: { classic?: boolean; low?: boolean; seed?: number; crowd?: number; swingTicks?: number; targets?: Point[] } = {},
): AreaSpecs =>
  planArea(kit, {
    at: FEET,
    targets: options.targets ?? someTargets(radius, 3, options.seed ?? 1),
    rank,
    radius,
    swingTicks: options.swingTicks ?? Infinity,
    classic: options.classic ?? false,
    low: options.low ?? false,
    seed: options.seed ?? 1,
    crowd: options.crowd ?? 0,
  });

const all = (specs: AreaSpecs) => [...specs.flat, ...specs.upright];

/** Every piece ends inside the true reach, at every level, quality, look and crowd, and the rim is reached. */
export const checkInsideReach = (kit: AreaKit, radiusAt: (rank: number) => number, fills = 0.85): void => {
  for (const rank of RANKS) {
    const radius = radiusAt(rank);
    let best = 0;
    for (const low of [false, true]) {
      for (const classic of [false, true]) {
        for (const crowd of [0, 3, 6]) {
          for (const seed of [0, 7, 99, 1234]) {
            for (const count of [0, 1, 3]) {
              const specs = plan(kit, rank, radius, { low, classic, crowd, seed, targets: someTargets(radius, count, seed) });
              const extent = areaExtent(kit, specs, FEET, radius);
              expect(extent, `rank ${rank} low ${low} classic ${classic} crowd ${crowd} seed ${seed}`).toBeLessThanOrEqual(1 + 1e-9);
              if (!low && crowd === 0) best = Math.max(best, extent);
            }
          }
        }
      }
    }
    // It fills its reach: the outermost piece gets close to the rim.
    expect(best, `rank ${rank} reaches its rim`).toBeGreaterThanOrEqual(fills);
  }
};

/** At most 10 sprites a move on full effects and 4 on low, more at each level, fewer in a crowd. */
export const checkCaps = (kit: AreaKit): void => {
  for (const classic of [false, true]) {
    const full = RANKS.map((rank) => areaCount(kit, rank, false, classic));
    for (const count of full) expect(count).toBeLessThanOrEqual(10);
    for (const rank of RANKS) expect(areaCount(kit, rank, true, classic)).toBeLessThanOrEqual(4);
    expect(full[0]).toBeLessThan(full[1]!);
    expect(full[1]).toBeLessThanOrEqual(full[2]!);
    expect(areaCount(kit, 3, false, classic, 6)).toBeLessThan(full[2]!);
    for (const rank of RANKS) expect(areaCount(kit, rank, true, classic)).toBeGreaterThan(0);
  }
};

/** Over before the next swing: a fast swing squeezes the move instead of stacking it. */
export const checkSwing = (kit: AreaKit, radius: number): void => {
  for (const swingTicks of [12, 20, 32, 60]) {
    const end = Math.max(...all(plan(kit, 3, radius, { swingTicks })).map((spec) => (spec.delay ?? 0) + (spec.life ?? 0)));
    expect(end).toBeLessThanOrEqual(Math.max(4, swingTicks) + 1);
  }
};

/** Classic lays every piece on as paint (no added light), as strong as Modern's paint. */
export const checkClassic = (kit: AreaKit, radius: number): void => {
  for (const rank of RANKS) {
    for (const low of [false, true]) {
      const specs = plan(kit, rank, radius, { classic: true, low });
      expect(all(specs).length).toBeGreaterThan(0);
      expect(all(specs).filter((spec) => spec.add)).toEqual([]);
    }
  }
  const peaks = (classic: boolean) => all(plan(kit, 3, radius, { classic })).filter((spec) => !spec.add).map((spec) => spec.peak);
  expect(peaks(true)).toEqual(peaks(false));
};

/** Any added light is gone from three neighbours, and a crowd is fainter. */
export const checkCrowd = (kit: AreaKit, radius: number): void => {
  for (const crowd of [3, 6, 30]) {
    const specs = plan(kit, 3, radius, { crowd });
    expect(all(specs).filter((spec) => spec.add)).toEqual([]);
    expect(all(specs).length).toBeGreaterThan(0);
  }
  const peak = (crowd: number) => Math.max(...all(plan(kit, 3, radius, { crowd })).map((spec) => spec.peak ?? 1));
  expect(peak(6)).toBeLessThan(peak(0));
};

/** The ink under every pale stroke moves with it: same delay, life, levels, quality; at least as big. */
export const checkInk = (kit: AreaKit): void => {
  kit.pieces.forEach((piece, index) => {
    if (piece.tint !== "core") return;
    const ink = kit.pieces.slice(0, index).find((one) => one.cell === piece.cell && one.tint === "ink" && one.from === piece.from);
    expect(ink, piece.cell).toBeDefined();
    expect([ink!.delay, ink!.life, ink!.from, ink!.upTo, ink!.low, ink!.plane, ink!.copies]).toEqual([
      piece.delay,
      piece.life,
      piece.from,
      piece.upTo,
      piece.low,
      piece.plane,
      piece.copies,
    ]);
    expect(ink!.size[1] * (ink!.scale ?? 1)).toBeGreaterThanOrEqual(piece.size[1] * (piece.scale ?? 1));
  });
};
