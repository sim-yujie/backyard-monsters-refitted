import { describe, expect, it } from "vitest";
import { SLIMEATTIKUS_ID, splitCopyCount } from "@/game/combat/rules";
import { SLIME_B, playSlime } from "./C17";
import { planBurst } from "./lastingKit";
import { fakeContext } from "./lastingKit.testing";

const RANKS = [1, 2, 3] as const;
const burst = (moment: string, rank: number, low: boolean, classic = false, crowd = 0) =>
  planBurst(SLIME_B, { moment, rank, classic, low, seed: 5, crowd, from: { x: -50, y: 10 } });
const count = (moment: string, rank: number, low: boolean) => {
  const specs = burst(moment, rank, low);
  return specs.flat.length + specs.up.length;
};
const death = (tick: number, creepId: number, ix: number) =>
  ({ kind: "death", tick, creepId, monsterId: SLIMEATTIKUS_ID, champion: false, friendly: false, flying: false, ix, iy: ix }) as const;

describe("Slimeattikus's split", () => {
  it("the tear is a 4-frame flipbook, the same at every level; more pieces with each level, at most 10 a moment, at most 4 on low", () => {
    for (const rank of RANKS) {
      const tear = burst("death", rank, false).up.filter((spec) => spec.frames);
      expect(tear.length).toBe(2);
      for (const spec of tear) expect(spec.frames).toEqual(["split0", "split1", "split2", "split3"]);
      for (const moment of ["death", "tether"]) {
        expect(count(moment, rank, false)).toBeLessThanOrEqual(10);
        expect(count(moment, rank, true)).toBeLessThanOrEqual(4);
      }
    }
    expect(count("death", 1, false)).toBeLessThan(count("death", 2, false));
    expect(count("death", 2, false)).toBeLessThan(count("death", 3, false));
  });

  it("a crowd of splits drops the ground splat; Classic adds no light and is as strong as Modern", () => {
    expect(burst("death", 3, false, false, 3).flat).toEqual([]);
    expect(burst("death", 3, false).flat.length).toBeGreaterThan(0);
    for (const moment of ["death", "tether"]) {
      const classic = burst(moment, 3, false, true);
      expect([...classic.flat, ...classic.up].filter((spec) => spec.add)).toEqual([]);
      const paint = (specs: typeof classic) => [...specs.flat, ...specs.up].filter((spec) => !spec.add).map((spec) => spec.peak);
      expect(paint(classic)).toEqual(paint(burst(moment, 3, false, false)));
    }
  });
});

describe("in a fight", () => {
  it("one tether to each copy that lands, as many as the engine makes (2, 2, 3), none for a rank-0 one's Minis", () => {
    for (const rank of RANKS) {
      const fake = fakeContext();
      const player = playSlime(SLIME_B, fake.context);
      fake.creeps.set(1, { monsterId: SLIMEATTIKUS_ID, rank, at: { x: 100, y: 100 }, snapshot: {} });
      player.update!(10);
      fake.creeps.delete(1);
      player.event!(death(11, 1, 100));
      for (let copy = 0; copy < splitCopyCount(rank); copy += 1) {
        fake.creeps.set(20 + copy, { monsterId: SLIMEATTIKUS_ID, rank: 0, at: { x: 80 + copy * 20, y: 110 }, snapshot: { splitCopy: true } });
      }
      // A Mini (C18) lands too: no tether.
      fake.creeps.set(40, { monsterId: "C18", rank: 0, at: { x: 120, y: 90 }, snapshot: {} });
      player.update!(11);
      expect(fake.drawn.filter((one) => one.strikes === 1).length).toBe(splitCopyCount(rank));
      expect(fake.drawn[0]).toMatchObject({ move: SLIMEATTIKUS_ID, rank, hits: splitCopyCount(rank) });
    }
    const fake = fakeContext();
    const player = playSlime(SLIME_B, fake.context);
    fake.creeps.set(2, { monsterId: SLIMEATTIKUS_ID, rank: 0, at: { x: 0, y: 0 }, snapshot: {} });
    player.update!(10);
    player.event!(death(11, 2, 0));
    expect(fake.emitted).toEqual([]);
  });

  it("a copy far from any death gets no tether", () => {
    const fake = fakeContext();
    const player = playSlime(SLIME_B, fake.context);
    fake.creeps.set(1, { monsterId: SLIMEATTIKUS_ID, rank: 3, at: { x: 0, y: 0 }, snapshot: {} });
    player.update!(10);
    player.event!(death(11, 1, 0));
    fake.creeps.set(30, { monsterId: SLIMEATTIKUS_ID, rank: 0, at: { x: 600, y: 0 }, snapshot: { splitCopy: true } });
    player.update!(11);
    expect(fake.drawn.filter((one) => one.strikes === 1)).toEqual([]);
  });
});
