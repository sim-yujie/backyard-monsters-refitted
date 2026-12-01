import { describe, expect, it } from "vitest";
import { SABNOX_ID } from "@/game/combat/rules";
import { BLAZE_GAP, BLAZE_MOST, BURN_TICKS, IGNITE_GAP, SABNOX_B, SMOULDER_GAP, playSabnox } from "./IC7";
import { planBurst } from "./lastingKit";
import { fakeContext } from "./lastingKit.testing";

const RANKS = [1, 2, 3] as const;
const burst = (moment: string, rank: number, low: boolean, classic = false, crowd = 0) =>
  planBurst(SABNOX_B, { moment, rank, classic, low, seed: 5, crowd, from: { x: -80, y: 0 } });
const count = (moment: string, rank: number, low: boolean) => {
  const specs = burst(moment, rank, low);
  return specs.flat.length + specs.up.length;
};
const hit = (tick: number, creepId: number, building: number, target = -1) =>
  ({ kind: "hit", tick, creepId, buildingId: building, creepTargetId: target, ix: 0, iy: 0, targetIx: 0, targetIy: 0, ranged: true, flying: false, amount: 30 }) as const;

describe("Sabnox's burn", () => {
  it("grows with its Lab level, at most 10 pieces a moment, at most 4 on low", () => {
    for (const moment of ["ignite", "blaze"]) {
      expect(count(moment, 1, false)).toBeLessThan(count(moment, 3, false));
      for (const rank of RANKS) {
        expect(count(moment, rank, false)).toBeLessThanOrEqual(10);
        expect(count(moment, rank, true)).toBeLessThanOrEqual(4);
        expect(count(moment, rank, true)).toBeGreaterThan(0);
      }
    }
    expect(count("ignite", 1, false)).toBeLessThan(count("ignite", 2, false));
  });

  it("Classic adds no light and is as strong as Modern", () => {
    for (const moment of ["ignite", "blaze", "smoulder"]) {
      const classic = burst(moment, 3, false, true);
      expect(classic.up.filter((spec) => spec.add)).toEqual([]);
      const paint = (specs: typeof classic) => specs.up.filter((spec) => !spec.add).map((spec) => spec.peak);
      expect(paint(classic)).toEqual(paint(burst(moment, 3, false, false)));
    }
  });
});

describe("in a fight", () => {
  const setup = () => {
    const fake = fakeContext();
    const player = playSabnox(SABNOX_B, fake.context);
    fake.creeps.set(1, { monsterId: SABNOX_ID, rank: 3, at: { x: 0, y: 0 }, snapshot: null });
    fake.creeps.set(2, { monsterId: SABNOX_ID, rank: 0, at: { x: 0, y: 0 }, snapshot: null });
    fake.buildings.set(50, { id: 50, at: { x: 100, y: 0 }, wall: false, standing: true });
    return { fake, player };
  };

  it("a burning building keeps flames for 4 s after the last hit, re-thrown every 320 ms, and stops when it falls", () => {
    const { fake, player } = setup();
    player.event!(hit(10, 1, 50));
    expect(fake.emitted.some((spec) => spec.cell === "ignite")).toBe(true);
    const flames = (from: number, to: number) => {
      const start = fake.emitted.length;
      for (let tick = from; tick < to; tick += 1) player.update!(tick);
      return fake.emitted.slice(start).filter((spec) => spec.cell === "flame").length;
    };
    const during = flames(11, 10 + BURN_TICKS);
    // Level 3: two flames each throw, one throw per BLAZE_GAP.
    expect(during).toBeGreaterThanOrEqual(2 * Math.floor((BURN_TICKS - BLAZE_GAP) / BLAZE_GAP));
    expect(during).toBeLessThanOrEqual(2 * Math.ceil(BURN_TICKS / BLAZE_GAP) + 2);
    expect(flames(10 + BURN_TICKS, 10 + BURN_TICKS + 200)).toBe(0);
    player.event!(hit(400, 1, 50));
    fake.buildings.get(50)!.standing = false;
    expect(flames(401, 500)).toBe(0);
  });

  it("a rank-0 Sabnox, or a defender's on a building, lights nothing", () => {
    const { fake, player } = setup();
    player.event!(hit(10, 2, 50));
    fake.creeps.get(1)!.friendly = true;
    player.event!(hit(11, 1, 50));
    for (let tick = 12; tick < 100; tick += 1) player.update!(tick);
    expect(fake.emitted).toEqual([]);
  });

  it("hits on one target burst at most every 0.5 s; a burning monster smoulders at most every 2 s, only while the flag says so", () => {
    const { fake, player } = setup();
    fake.creeps.set(9, { monsterId: "C1", rank: 0, friendly: true, at: { x: 40, y: 0 }, snapshot: { burning: true } });
    for (let tick = 0; tick < IGNITE_GAP; tick += 4) player.event!(hit(tick, 1, -1, 9));
    expect(fake.drawn.length).toBe(1);
    const start = fake.emitted.length;
    for (let tick = 1; tick < 4 * SMOULDER_GAP; tick += 1) player.update!(tick);
    const cinders = fake.emitted.slice(start).filter((spec) => spec.cell === "cinder").length / 2;
    expect(cinders).toBeLessThanOrEqual(Math.ceil(BURN_TICKS / SMOULDER_GAP));
    // Hit again, but the flag is off (the burn put out): no cinders from the lasting cue.
    player.event!(hit(1000, 1, -1, 9));
    fake.creeps.get(9)!.snapshot = { burning: false };
    const after = fake.emitted.length;
    for (let tick = 1001; tick < 1001 + 4 * SMOULDER_GAP; tick += 1) player.update!(tick);
    expect(fake.emitted.slice(after)).toEqual([]);
  });

  it("at most 16 buildings in flames across the screen", () => {
    const { fake, player } = setup();
    for (let id = 100; id < 140; id += 1) {
      fake.buildings.set(id, { id, at: { x: id * 50, y: 0 }, wall: false, standing: true });
      player.event!(hit(id, 1, id));
    }
    const lit = new Set<number>();
    const start = fake.emitted.length;
    for (let tick = 140; tick < 140 + BLAZE_GAP * 2; tick += 1) player.update!(tick);
    for (const spec of fake.emitted.slice(start)) if (spec.cell === "flame") lit.add(Math.round(spec.at.x / 50));
    expect(lit.size).toBeLessThanOrEqual(BLAZE_MOST);
  });
});
