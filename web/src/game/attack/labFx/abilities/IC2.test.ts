import { describe, expect, it } from "vitest";
import { TICKS_PER_SECOND, ZAGNOID_ID, zagnoidHealShare } from "@/game/combat/rules";
import { PULSE_GAP, PULSE_MOST, ZAGNOID_B, playZagnoid } from "./IC2";
import { planBurst } from "./lastingKit";
import { fakeContext } from "./lastingKit.testing";

const RANKS = [1, 2, 3] as const;
const burst = (moment: string, rank: number, low: boolean, classic = false) => planBurst(ZAGNOID_B, { moment, rank, classic, low, seed: 5 });
const count = (moment: string, rank: number, low: boolean) => {
  const specs = burst(moment, rank, low);
  return specs.flat.length + specs.up.length;
};

describe("Zagnoid's regeneration", () => {
  it("grows with its Lab level, at most 10 pieces, at most 4 on low; Classic adds no light", () => {
    expect(count("pulse", 1, false)).toBeLessThan(count("pulse", 2, false));
    expect(count("mend", 2, false)).toBe(0);
    expect(count("mend", 3, false)).toBeGreaterThan(0);
    for (const rank of RANKS) {
      expect(count("pulse", rank, false) + count("mend", rank, false)).toBeLessThanOrEqual(10);
      expect(count("pulse", rank, true) + count("mend", rank, true)).toBeLessThanOrEqual(4);
      expect(burst("pulse", rank, false, true).up.filter((spec) => spec.add)).toEqual([]);
    }
  });
});

describe("in a fight", () => {
  /** Zagnoids healing as the engine heals them: their share of full health once a second. */
  const heal = (rank: number, many: number, seconds: number, start = 0.1) => {
    const fake = fakeContext();
    const player = playZagnoid(ZAGNOID_B, fake.context);
    const maxHp = 1000;
    for (let id = 1; id <= many; id += 1) fake.creeps.set(id, { monsterId: ZAGNOID_ID, rank, at: { x: id * 20, y: 0 }, snapshot: { hp: maxHp * start, maxHp } });
    let most = 0;
    const ends: number[] = [];
    for (let tick = 0; tick < seconds * TICKS_PER_SECOND; tick += 1) {
      if (tick > 0 && tick % TICKS_PER_SECOND === 0) {
        for (const creep of fake.creeps.values()) {
          const snapshot = creep.snapshot as { hp: number; maxHp: number };
          creep.snapshot = { ...snapshot, hp: Math.min(maxHp, snapshot.hp + maxHp * zagnoidHealShare(rank)) };
        }
      }
      const before = fake.drawn.length;
      player.update!(tick);
      for (let one = before; one < fake.drawn.length; one += 1) ends.push(tick + 26);
      most = Math.max(most, ends.filter((end) => end > tick).length);
    }
    return { fake, most };
  };

  it("never pulses on every heal: one Zagnoid shows at most one pulse every 2.2 s", () => {
    const seconds = 20;
    const { fake } = heal(1, 1, seconds);
    expect(fake.drawn.length).toBeGreaterThan(0);
    expect(fake.drawn.length).toBeLessThanOrEqual(Math.ceil((seconds * TICKS_PER_SECOND) / PULSE_GAP) + 1);
  });

  it("level 3 wells up as its health climbs back past a quarter, a half, three quarters", () => {
    const { fake } = heal(3, 1, 40);
    expect(fake.drawn.filter((one) => one.hits === 1).length).toBe(3);
  });

  it("twenty-five healing Zagnoids: at most 6 pulses at once", () => {
    const { most } = heal(2, 25, 12);
    expect(most).toBeLessThanOrEqual(PULSE_MOST);
  });

  it("a whole one, or a rank-0 one, never pulses", () => {
    const fake = fakeContext();
    const player = playZagnoid(ZAGNOID_B, fake.context);
    fake.creeps.set(1, { monsterId: ZAGNOID_ID, rank: 0, at: { x: 0, y: 0 }, snapshot: { hp: 10, maxHp: 100 } });
    fake.creeps.set(2, { monsterId: ZAGNOID_ID, rank: 3, at: { x: 0, y: 0 }, snapshot: { hp: 100, maxHp: 100 } });
    for (let tick = 0; tick < 400; tick += 1) {
      if (tick % 80 === 0) fake.creeps.get(1)!.snapshot = { hp: 10 + tick / 8, maxHp: 100 };
      player.update!(tick);
    }
    expect(fake.emitted).toEqual([]);
  });
});

describe("the pulse reads beside the heal numbers at 100% zoom", () => {
  const ribbon = (zoom: number, tint: "core" | "ink") => {
    const specs = planBurst(ZAGNOID_B, { moment: "pulse", rank: 1, classic: false, low: false, seed: 5, zoom });
    const colours = tint === "core" ? ZAGNOID_B.modern.core : ZAGNOID_B.modern.ink;
    return specs.up.find((spec) => spec.cell === "ribbon" && spec.colours === colours)!;
  };
  it("its ribbon at least 78 px at 100% over a 6-15% larger ink, full strength, low on the body (clear of the numbers)", () => {
    expect(ribbon(1, "core").size1).toBeGreaterThanOrEqual(78);
    const margin = ribbon(1, "ink").size1! / ribbon(1, "core").size1!;
    expect(margin).toBeGreaterThanOrEqual(1.06);
    expect(margin).toBeLessThanOrEqual(1.15);
    expect(ribbon(2, "core").size1).toBeLessThan(ribbon(1, "core").size1!);
    for (const piece of ZAGNOID_B.pieces.filter((one) => one.moment === "pulse" && one.cell === "ribbon")) expect(piece.z ?? 0).toBeLessThanOrEqual(10);
  });
});
