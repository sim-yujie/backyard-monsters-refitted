import { describe, expect, it } from "vitest";
import { FANG_ID } from "@/game/combat/rules";
import { BITE_GAP, BITE_PAINTED, FANG_B, FUME_GAP, FUME_MOST, playFang } from "./C8";
import { planBurst } from "./lastingKit";
import { fakeContext } from "./lastingKit.testing";

const RANKS = [1, 2, 3] as const;
const burst = (moment: string, rank: number, low: boolean, classic = false, crowd = 0) =>
  planBurst(FANG_B, { moment, rank, classic, low, seed: 5, crowd, facing: 0.4 });
const count = (moment: string, rank: number, low: boolean) => {
  const specs = burst(moment, rank, low);
  return specs.flat.length + specs.up.length;
};
const hit = (tick: number, creepId: number, target: number) =>
  ({ kind: "hit", tick, creepId, buildingId: -1, creepTargetId: target, ix: 0, iy: 0, targetIx: 0, targetIy: 0, ranged: false, flying: false, amount: 20 }) as const;

describe("Fang's venom bite", () => {
  it("grows with its Lab level, at most 10 pieces a bite, at most 4 on low", () => {
    expect(count("bite", 1, false)).toBeLessThan(count("bite", 2, false));
    expect(count("bite", 2, false)).toBeLessThan(count("bite", 3, false));
    for (const rank of RANKS) {
      expect(count("bite", rank, false)).toBeLessThanOrEqual(10);
      expect(count("bite", rank, true)).toBeLessThanOrEqual(4);
      expect(count("bite", rank, true)).toBeGreaterThan(0);
    }
    const size = (rank: number) => Math.max(...burst("bite", rank, false).up.filter((spec) => spec.cell === "bite").map((spec) => spec.size1 ?? 0));
    expect(size(3)).toBeGreaterThan(size(1) * 1.1);
  });

  it("a crowd of bites drops the glow and then the extras", () => {
    const glow = (crowd: number) => burst("bite", 3, false, false, crowd).up.filter((spec) => spec.add);
    expect(glow(0).length).toBeGreaterThan(0);
    expect(glow(3)).toEqual([]);
    expect(burst("bite", 3, false, false, 3).up.length).toBeLessThan(burst("bite", 3, false).up.length);
  });

  it("Classic adds no light and is as strong as Modern", () => {
    for (const moment of ["bite", "fume"]) {
      const classic = burst(moment, 3, false, true);
      expect(classic.up.filter((spec) => spec.add)).toEqual([]);
      const paint = (specs: typeof classic) => specs.up.filter((spec) => !spec.add).map((spec) => spec.peak);
      expect(paint(classic)).toEqual(paint(burst(moment, 3, false, false)));
    }
  });
});

describe("in a fight", () => {
  it("a ranked Fang's bite on a monster bursts on it; a rank-0 Fang's, or a bite on a building, draws nothing", () => {
    const fake = fakeContext();
    const player = playFang(FANG_B, fake.context);
    fake.creeps.set(1, { monsterId: FANG_ID, rank: 2, at: { x: 0, y: 0 }, snapshot: null });
    fake.creeps.set(2, { monsterId: FANG_ID, rank: 0, at: { x: 0, y: 0 }, snapshot: null });
    fake.creeps.set(9, { monsterId: "C1", rank: 0, friendly: true, at: { x: 20, y: 0 }, snapshot: null });
    player.event!(hit(10, 2, 9));
    player.event!({ ...hit(11, 1, -1), buildingId: 4 });
    expect(fake.emitted).toEqual([]);
    player.event!(hit(12, 1, 9));
    expect(fake.emitted.some((spec) => spec.cell === "bite")).toBe(true);
    expect(fake.drawn).toEqual([{ move: FANG_ID, rank: 2, hits: 1, strikes: 1, placed: 0, creeps: 1, pieces: fake.emitted.length, tick: 12, at: { x: 20, y: 0 } }]);
  });

  it("a bite that kills its victim stays where it fell (its view goes at once)", () => {
    const fake = fakeContext();
    const player = playFang(FANG_B, fake.context);
    fake.creeps.set(1, { monsterId: FANG_ID, rank: 3, at: { x: 0, y: 0 }, snapshot: null });
    fake.creeps.set(9, { monsterId: "C1", rank: 0, friendly: true, at: { x: 20, y: 0 }, snapshot: null });
    player.event!(hit(12, 1, 9));
    const bites = fake.emitted.filter((spec) => spec.cell === "bite");
    expect(bites.length).toBeGreaterThan(0);
    fake.creeps.set(9, { monsterId: "C1", rank: 0, friendly: true, at: { x: 26, y: 2 }, snapshot: null });
    expect(bites[0]!.follow!()).toEqual({ x: 26, y: 2 });
    fake.creeps.delete(9);
    for (const bite of bites) expect(bite.follow!()).toEqual({ x: 26, y: 2 });
  });

  it("many Fangs on one monster burst at most every 0.3 s", () => {
    const fake = fakeContext();
    const player = playFang(FANG_B, fake.context);
    for (const id of [1, 2, 3, 4]) fake.creeps.set(id, { monsterId: FANG_ID, rank: 3, at: { x: 0, y: 0 }, snapshot: null });
    fake.creeps.set(9, { monsterId: "C1", rank: 0, at: { x: 20, y: 0 }, snapshot: null });
    for (let tick = 0; tick < BITE_GAP; tick += 2) player.event!(hit(tick, 1 + (tick % 4), 9));
    expect(fake.drawn.length).toBe(1);
  });

  it("while poisoned: a quiet fume every 1.2 s at most, never on each second's tick, at most 10 across the screen", () => {
    const fake = fakeContext();
    const player = playFang(FANG_B, fake.context);
    for (let id = 10; id < 40; id += 1) fake.creeps.set(id, { monsterId: "C1", rank: 0, at: { x: id * 30, y: 0 }, snapshot: { poisonStacks: 3 } });
    let most = 0;
    const live: number[] = [];
    const fumesOf = new Map<number, number>();
    for (let tick = 0; tick < FUME_GAP * 4; tick += 1) {
      const before = fake.emitted.length;
      player.update!(tick);
      const fresh = fake.emitted.slice(before).filter((spec) => spec.cell === "wisp" && spec.colours?.length);
      // Two pieces (ink, core) per fume.
      for (let one = 0; one < fresh.length / 2; one += 1) live.push(tick + (fresh[0]!.life ?? 0));
      most = Math.max(most, live.filter((end) => end > tick).length);
      fumesOf.set(tick, fresh.length / 2);
    }
    expect(most).toBeLessThanOrEqual(FUME_MOST);
    // 30 poisoned monsters: never more than one fume each per FUME_GAP.
    const total = [...fumesOf.values()].reduce((sum, one) => sum + one, 0);
    expect(total).toBeLessThanOrEqual(30 * Math.ceil((FUME_GAP * 4) / FUME_GAP));
    expect(total).toBeGreaterThan(0);
  });
});

describe("the bite keeps its size on screen at 100% zoom", () => {
  it("its painted jaws at least 64 px across from their first frame at 100% (half that in world px at 200%), and still grow with the level", () => {
    // The jaws' own stroke (not the ink under them), at birth, times the share of the cell its painting spans.
    const jaws = (rank: number, zoom: number) =>
      Math.min(
        ...planBurst(FANG_B, { moment: "bite", rank, classic: false, low: false, seed: 1, zoom })
          .up.filter((spec) => spec.cell === "bite" && !spec.add && spec.colours === FANG_B.modern.core)
          .map((spec) => (spec.size0 ?? 0) * BITE_PAINTED),
      );
    expect(jaws(1, 1)).toBeGreaterThanOrEqual(64);
    expect(jaws(3, 1)).toBeGreaterThan(jaws(1, 1) * 1.1);
    expect(jaws(1, 2)).toBeLessThan(jaws(1, 1));
    expect(jaws(1, 2) * 2).toBeGreaterThanOrEqual(64);
  });
});
