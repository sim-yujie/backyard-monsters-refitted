import { describe, expect, it } from "vitest";
import { SPURTZ_ID, TICKS_PER_SECOND, spurtzFury, spurtzFuryMost } from "@/game/combat/rules";
import { FURY_PEAK_SECONDS, FURY_STEPS, RAGE_MOST, SPURTZ_B, playSpurtz } from "./IC1";
import { planBurst } from "./lastingKit";
import { fakeContext } from "./lastingKit.testing";

const RANKS = [1, 2, 3] as const;
const burst = (moment: string, rank: number, low: boolean, classic = false) => planBurst(SPURTZ_B, { moment, rank, classic, low, seed: 5 });
const count = (moment: string, rank: number, low: boolean) => {
  const specs = burst(moment, rank, low);
  return specs.flat.length + specs.up.length;
};

describe("Spurtz's fury", () => {
  it("its last step is the real peak: the most fury, at 20 s, every rank", () => {
    for (const rank of RANKS) {
      expect(FURY_STEPS[rank - 1]!.at(-1)).toBe(FURY_PEAK_SECONDS);
      expect(spurtzFury(rank, FURY_PEAK_SECONDS)).toBeCloseTo(1 + spurtzFuryMost(rank), 9);
      expect(spurtzFury(rank, FURY_PEAK_SECONDS - 1)).toBeLessThan(1 + spurtzFuryMost(rank));
    }
  });

  it("grows with its Lab level, at most 10 pieces a step, at most 4 on low; Classic adds no light", () => {
    expect(count("step", 1, false)).toBeLessThan(count("step", 2, false));
    expect(count("peak", 2, false)).toBe(0);
    expect(count("peak", 3, false)).toBeGreaterThan(0);
    for (const rank of RANKS) {
      expect(count("step", rank, false) + count("peak", rank, false)).toBeLessThanOrEqual(10);
      expect(count("step", rank, true) + count("peak", rank, true)).toBeLessThanOrEqual(4);
      const classic = burst("step", rank, false, true);
      expect(classic.up.filter((spec) => spec.add)).toEqual([]);
    }
  });
});

describe("in a fight", () => {
  const run = (rank: number, many: number, seconds: number) => {
    const fake = fakeContext();
    const player = playSpurtz(SPURTZ_B, fake.context);
    for (let id = 1; id <= many; id += 1) fake.creeps.set(id, { monsterId: SPURTZ_ID, rank, at: { x: id * 15, y: 0 }, snapshot: {} });
    let mostRage = 0;
    const ends: number[] = [];
    for (let tick = 0; tick < seconds * TICKS_PER_SECOND; tick += 1) {
      const before = fake.emitted.length;
      player.update!(tick);
      const sparks = fake.emitted.slice(before).filter((spec) => spec.cell === "spark");
      for (let one = 0; one < sparks.length / 2; one += 1) ends.push(tick + (sparks[0]!.life ?? 0));
      mostRage = Math.max(mostRage, ends.filter((end) => end > tick).length);
    }
    return { fake, mostRage };
  };

  it("one burst per step per Spurtz, never a constant aura: 2 at level 1, 3 at levels 2 and 3, by 21 s", () => {
    for (const rank of RANKS) {
      const { fake } = run(rank, 1, 21);
      expect(fake.drawn.length).toBe(FURY_STEPS[rank - 1]!.length);
      expect(fake.drawn.at(-1)!.placed).toBe(1);
    }
  });

  it("thirty level 3 Spurtz: at most 6 rage sparks showing at once", () => {
    const { mostRage } = run(3, 30, 24);
    expect(mostRage).toBeGreaterThan(0);
    expect(mostRage).toBeLessThanOrEqual(RAGE_MOST);
  });
});
