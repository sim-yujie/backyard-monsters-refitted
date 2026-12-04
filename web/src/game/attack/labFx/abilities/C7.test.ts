import { describe, expect, it } from "vitest";
import { BANDITO_RADIUS, banditoSpeedPercent } from "@/game/combat/rules";
import { BANDITO_B, crowdDamping, planWhirl, whirlExtent, whirlPieces } from "./C7";
import { BANDITO_A, BANDITO_C } from "./pilotTakes";

const KITS = [BANDITO_A, BANDITO_B, BANDITO_C];
const RANKS = [1, 2, 3] as const;

describe("Bandito's whirl fills his true reach and no more", () => {
  it("every piece, flung ones too, ends inside the 60 px circle on the ground (60 x 30 on screen)", () => {
    for (const kit of KITS) {
      for (const rank of RANKS) {
        for (const low of [false, true]) {
          for (const classic of [false, true]) {
            for (const seed of [0, 7, 99, 1234]) {
              const specs = planWhirl(kit, { rank, radius: BANDITO_RADIUS, swingTicks: 40, classic, low, seed });
              expect(whirlExtent(kit, specs, BANDITO_RADIUS)).toBeLessThanOrEqual(1 + 1e-9);
            }
          }
        }
      }
    }
  });

  it("more pieces with each level (3, 4, 5 at full for A and C), about half on low", () => {
    for (const kit of KITS) {
      const count = (rank: number, low: boolean) =>
        whirlPieces(kit, rank, low).reduce((sum, { copies }) => sum + copies, 0);
      if (kit !== BANDITO_B) expect([count(1, false), count(2, false), count(3, false)]).toEqual([3, 4, 5]);
      expect(count(1, false)).toBeLessThan(count(2, false));
      expect(count(2, false)).toBeLessThan(count(3, false));
      for (const rank of RANKS) expect(count(rank, true)).toBeLessThanOrEqual(Math.ceil(count(rank, false) / 2) + 1);
      expect(count(3, true)).toBeLessThan(count(3, false));
    }
  });

  it("is over before his next swing, so a level 3 Bandito (2x swing) whirls twice as fast and never stacks", () => {
    // A level 6 Bandito swings every so many ticks; the Lab divides it by 1, 1.5, 2.
    const base = 40;
    for (const kit of KITS) {
      const ends = RANKS.map((rank) => {
        const swing = Math.trunc(base / (banditoSpeedPercent(rank) / 100));
        const { flat, fling } = planWhirl(kit, { rank, radius: BANDITO_RADIUS, swingTicks: swing, classic: false, low: false, seed: 5 });
        const end = Math.max(...[...flat, ...fling].map((spec) => (spec.delay ?? 0) + (spec.life ?? 0)));
        expect(end).toBeLessThanOrEqual(swing + 1);
        return end;
      });
      expect(ends[2]).toBeLessThan(ends[0]!);
    }
  });
});

describe("a crowd of whirls gives way", () => {
  it("fainter with each neighbour, fewer pieces from three, one copy each from six; never outside the reach", () => {
    expect(crowdDamping(0)).toEqual({ peak: 1, low: false, single: false });
    expect(crowdDamping(3).low).toBe(true);
    expect(crowdDamping(2).low).toBe(false);
    expect(crowdDamping(30).peak).toBeGreaterThanOrEqual(0.65);
    for (const kit of KITS) {
      const alone = planWhirl(kit, { rank: 3, radius: BANDITO_RADIUS, swingTicks: 40, classic: false, low: false, seed: 2 });
      const packed = planWhirl(kit, { rank: 3, radius: BANDITO_RADIUS, swingTicks: 40, classic: false, low: false, seed: 2, crowd: 6 });
      const count = (specs: typeof alone) => specs.flat.length + specs.fling.length;
      expect(count(packed)).toBeLessThan(count(alone));
      expect(Math.max(...packed.flat.map((spec) => spec.peak ?? 1))).toBeLessThan(Math.max(...alone.flat.map((spec) => spec.peak ?? 1)));
      expect(whirlExtent(kit, packed, BANDITO_RADIUS)).toBeLessThanOrEqual(1 + 1e-9);
    }
  });
});

describe("Bandito, take B tuned: paint that never adds up to white", () => {
  it("Classic lays every piece on as paint: no added light, at any level", () => {
    for (const rank of RANKS) {
      for (const low of [false, true]) {
        const whirl = planWhirl(BANDITO_B, { rank, radius: BANDITO_RADIUS, swingTicks: 40, classic: true, low, seed: 4 });
        expect(whirl.flat.length).toBeGreaterThan(0);
        expect([...whirl.flat, ...whirl.fling].filter((spec) => spec.add)).toEqual([]);
      }
    }
  });

  it("Classic is as strong as Modern: its paint is never toned down", () => {
    const peaks = (classic: boolean) =>
      planWhirl(BANDITO_B, { rank: 3, radius: BANDITO_RADIUS, swingTicks: 40, classic, low: false, seed: 4 })
        .flat.filter((spec) => !spec.add)
        .map((spec) => spec.peak);
    expect(peaks(true)).toEqual(peaks(false));
  });

  it("a whirl's added light thins with two others round it and is gone from three; its ground vortex from four", () => {
    const whirl = (crowd: number) =>
      planWhirl(BANDITO_B, { rank: 3, radius: BANDITO_RADIUS, swingTicks: 40, classic: false, low: false, seed: 4, crowd });
    const glow = (crowd: number) => Math.max(0, ...whirl(crowd).flat.filter((spec) => spec.add).map((spec) => spec.peak ?? 1));
    expect(glow(0)).toBeGreaterThan(0.4);
    expect(glow(1)).toBeGreaterThan(0.4);
    expect(glow(2)).toBeGreaterThan(0);
    expect(glow(2)).toBeLessThanOrEqual(0.2);
    for (const crowd of [3, 4, 6, 30]) {
      const specs = whirl(crowd);
      expect([...specs.flat, ...specs.fling].filter((spec) => spec.add)).toEqual([]);
      expect(specs.flat.length).toBeGreaterThan(0);
    }
    expect(whirl(3).flat.some((spec) => spec.ground)).toBe(true);
    expect(whirl(4).flat.some((spec) => spec.ground)).toBe(false);
  });

  it("the ground vortex grows clearly with each level", () => {
    const vortex = (rank: number) =>
      Math.max(...planWhirl(BANDITO_B, { rank, radius: BANDITO_RADIUS, swingTicks: 40, classic: false, low: false, seed: 4 })
        .flat.filter((spec) => spec.cell === "vortex").map((spec) => spec.size1 ?? 0));
    expect(vortex(2) / vortex(1)).toBeGreaterThan(1.1);
    expect(vortex(3) / vortex(2)).toBeGreaterThan(1.1);
  });

  it("every pale stroke has its dark ink under it, drawn first and moving with it", () => {
    for (const pieces of [BANDITO_B.pieces] as const) {
      pieces.forEach((piece, index) => {
        if (piece.tint !== "core") return;
        const ink = pieces.slice(0, index).find((one) => one.cell === piece.cell && one.tint === "ink");
        expect(ink, piece.cell).toBeDefined();
        expect([ink!.delay, ink!.life, ink!.from, ink!.low]).toEqual([piece.delay, piece.life, piece.from, piece.low]);
        expect(ink!.size[1]).toBeGreaterThanOrEqual(piece.size[1]);
      });
    }
  });
});
