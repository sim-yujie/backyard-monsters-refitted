import { describe, expect, it } from "vitest";
import { POKEY_ID, TICKS_PER_SECOND } from "@/game/combat/rules";
import { CUERS_MOST, POKEY_B, RUSH_GAP, SNAPS_FULL, TARGET_GAP, playPokey } from "./C1";
import { planBurst } from "./lastingKit";
import { fakeContext } from "./lastingKit.testing";

const RANKS = [1, 2, 3] as const;
const burst = (moment: string, rank: number, low: boolean, classic = false, crowd = 0) =>
  planBurst(POKEY_B, { moment, rank, classic, low, seed: 5, crowd, facing: 0.3 });
const count = (moment: string, rank: number, low: boolean, crowd = 0) => {
  const specs = burst(moment, rank, low, false, crowd);
  return specs.flat.length + specs.up.length;
};

describe("Pokey's swarm", () => {
  it("at most 10 pieces a snap, at most 4 on low; the lasting cue grows from level 2", () => {
    for (const rank of RANKS) {
      expect(count("snap", rank, false)).toBeLessThanOrEqual(10);
      expect(count("snap", rank, true)).toBeLessThanOrEqual(4);
      expect(count("snap", rank, true)).toBeGreaterThan(0);
    }
    expect(count("rush", 1, false)).toBe(0);
    expect(count("rush", 2, false)).toBeGreaterThan(0);
    expect(count("rush", 3, false)).toBeGreaterThan(count("rush", 2, false));
    expect(count("snap", 3, false, 3)).toBeLessThan(count("snap", 3, false));
  });

  it("Classic adds no light and is as strong as Modern", () => {
    for (const moment of ["snap", "rush"]) {
      const classic = burst(moment, 3, false, true);
      expect([...classic.flat, ...classic.up].filter((spec) => spec.add)).toEqual([]);
      const paint = (specs: typeof classic) => [...specs.flat, ...specs.up].filter((spec) => !spec.add).map((spec) => spec.peak);
      expect(paint(classic)).toEqual(paint(burst(moment, 3, false, false)));
    }
  });
});

describe("thirty Pokeys on a few targets", () => {
  const fight = (rank: number, pokeys: number, targets: number, seconds: number) => {
    const fake = fakeContext();
    const player = playPokey(POKEY_B, fake.context);
    for (let id = 1; id <= targets; id += 1) fake.buildings.set(id, { id, at: { x: id * 200, y: 0 }, wall: false, standing: true });
    for (let id = 100; id < 100 + pokeys; id += 1) {
      const target = 1 + (id % targets);
      fake.creeps.set(id, { monsterId: POKEY_ID, rank, at: { x: target * 200 + (id % 7) * 6, y: 10 }, snapshot: { swarming: true, targetBuilding: target, targetCreep: -1 } });
    }
    for (let tick = 0; tick < seconds * TICKS_PER_SECOND; tick += 1) player.update!(tick);
    return { fake };
  };

  it("snaps on in full for the first two Pokeys at a target, the low set for the rest", () => {
    const { fake } = fight(3, 30, 3, 1);
    expect(fake.drawn.length).toBe(30);
    const full = fake.drawn.filter((one) => one.strikes <= SNAPS_FULL);
    expect(full.length).toBe(3 * SNAPS_FULL);
    const most = Math.max(...fake.drawn.map((one) => one.pieces));
    for (const one of fake.drawn.filter((entry) => entry.strikes > SNAPS_FULL)) expect(one.pieces).toBeLessThan(most);
  });

  it("while it lasts: at most 4 Pokeys a target cue, at most one cue a target every 0.3 s", () => {
    const { fake } = fight(3, 30, 3, 10);
    const cues = fake.emitted.filter((spec) => spec.cell === "chevron" && spec.colours?.[0] === POKEY_B.modern.core[0]);
    // At most one cue per target per TARGET_GAP, and no Pokey more than once per RUSH_GAP.
    const seconds = 10;
    expect(cues.length).toBeLessThanOrEqual(3 * Math.ceil((seconds * TICKS_PER_SECOND) / TARGET_GAP));
    expect(cues.length).toBeLessThanOrEqual(3 * CUERS_MOST * Math.ceil((seconds * TICKS_PER_SECOND) / RUSH_GAP));
    expect(cues.length).toBeGreaterThan(0);
  });

  it("a rank-0 Pokey, or one not swarming, draws nothing", () => {
    const fake = fakeContext();
    const player = playPokey(POKEY_B, fake.context);
    fake.creeps.set(1, { monsterId: POKEY_ID, rank: 0, at: { x: 0, y: 0 }, snapshot: { swarming: true, targetBuilding: 3, targetCreep: -1 } });
    fake.creeps.set(2, { monsterId: POKEY_ID, rank: 3, at: { x: 0, y: 0 }, snapshot: { targetBuilding: 3, targetCreep: -1 } });
    for (let tick = 0; tick < 200; tick += 1) player.update!(tick);
    expect(fake.emitted).toEqual([]);
  });
});

describe("the swarm's cues keep their size on screen at 100% zoom", () => {
  const smallest = (moment: string, rank: number, zoom: number) => {
    const specs = planBurst(POKEY_B, { moment, rank, classic: false, low: false, seed: 5, facing: 0.3, zoom });
    return Math.min(...[...specs.up, ...specs.flat].filter((spec) => !spec.add).map((spec) => spec.size1 ?? 0));
  };
  it("every snap and rush piece at least 44 px at 100%, and 200% as without a floor", () => {
    expect(smallest("snap", 1, 1)).toBeGreaterThanOrEqual(44);
    expect(smallest("rush", 2, 1)).toBeGreaterThanOrEqual(44);
    expect(smallest("rush", 3, 1)).toBeGreaterThanOrEqual(44);
    for (const moment of ["snap", "rush"]) expect(smallest(moment, 3, 2)).toBe(smallest(moment, 3, 1000));
  });
});
