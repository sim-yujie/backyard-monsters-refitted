import { describe, expect, it } from "vitest";
import { CRABATRON_ID } from "@/game/combat/rules";
import { burstCount, burstExtent, burstLength, planBurst } from "../burst";
import { fakeCreep, fakeScreen } from "../burstTesting";
import { reachOf, ticks } from "../kit";
import { CRABATRON_B, playCrabatron } from "./C10";

const RANKS = [1, 2, 3] as const;

const hit = (extra: Record<string, unknown>) => ({
  kind: "hit" as const,
  tick: 40,
  creepId: 1,
  buildingId: -1,
  creepTargetId: -1,
  ix: 0,
  iy: 0,
  targetIx: 0,
  targetIy: 0,
  ranged: false,
  flying: false,
  amount: 240,
  ...extra,
});
const hurt = (extra: Record<string, unknown>) => ({
  kind: "hurt" as const,
  tick: 40,
  creepId: 7,
  friendly: true,
  ix: 0,
  iy: 0,
  amount: 240,
  ...extra,
});

describe("Crabatron's crit burst", () => {
  it("grows with each Lab level and keeps to ten pieces (four on low)", () => {
    for (const classic of [false, true]) {
      const counts = RANKS.map((rank) => burstCount(CRABATRON_B, rank, false, classic));
      expect(counts[0]).toBeLessThan(counts[1]!);
      expect(counts[1]).toBeLessThan(counts[2]!);
      for (const rank of RANKS) {
        expect(burstCount(CRABATRON_B, rank, false, classic)).toBeLessThanOrEqual(10);
        expect(burstCount(CRABATRON_B, rank, true, classic)).toBeLessThanOrEqual(4);
        expect(burstCount(CRABATRON_B, rank, true, classic)).toBeLessThan(burstCount(CRABATRON_B, rank, false, classic));
      }
    }
  });

  it("is a short burst, over in a quarter of a second", () => {
    expect(burstLength(CRABATRON_B)).toBeLessThanOrEqual(250);
    expect(burstLength(CRABATRON_B)).toBeGreaterThanOrEqual(150);
  });

  it("stays on the impact: the needles end about 70 px out, nothing past 90 px", () => {
    const at = { x: 300, y: 200 };
    for (const rank of RANKS) {
      const specs = planBurst(CRABATRON_B, { from: { x: 260, y: 210 }, hit: at, rank, classic: false, low: false, seed: 3, zoom: 2 });
      expect(burstExtent(specs, at, (cell) => reachOf(CRABATRON_B.sheet, cell))).toBeLessThanOrEqual(90);
    }
  });

  it("Classic lays everything on as paint", () => {
    for (const rank of RANKS) {
      const specs = planBurst(CRABATRON_B, { from: { x: 0, y: 0 }, hit: { x: 30, y: 0 }, rank, classic: true, low: false, seed: 2 });
      expect(specs.upright.some((spec) => spec.add)).toBe(false);
    }
  });
});

describe("Crabatron's crits in a fight", () => {
  it("a crit on a building: one burst at the point of contact, at his rank", () => {
    const screen = fakeScreen(CRABATRON_B.sheet);
    screen.creeps.set(1, fakeCreep(1, CRABATRON_ID, 3, { x: 100, y: 100 }));
    screen.buildings.set(5, { id: 5, at: { x: 200, y: 100 }, wall: false, standing: true });
    const player = playCrabatron(CRABATRON_B, screen.context);
    expect(player.event!(hit({ buildingId: 5, bonus: 120 }))).toBe(false);
    player.update!(40);
    expect(screen.drawn).toEqual([expect.objectContaining({ move: CRABATRON_ID, rank: 3, hits: 1, creeps: 0 })]);
    expect(screen.upright.length).toBe(burstCount(CRABATRON_B, 3, false));
    const star = screen.upright[0]!.spec;
    expect(star.at.x).toBeCloseTo(155, 5);
    expect(star.at.y).toBeCloseTo(90, 5);
    expect(screen.upright.every(({ tick }) => tick === 40)).toBe(true);
  });

  it("no bonus, no burst: a plain blow, or an Octo-ooze's weakened one", () => {
    const screen = fakeScreen(CRABATRON_B.sheet);
    screen.creeps.set(1, fakeCreep(1, CRABATRON_ID, 3, { x: 100, y: 100 }));
    const player = playCrabatron(CRABATRON_B, screen.context);
    player.event!(hit({ buildingId: 5 }));
    player.event!(hurt({ reduced: 20 }));
    player.event!(hurt({ thorns: true }));
    player.update!(40);
    expect(screen.drawn).toEqual([]);
    expect(screen.upright).toEqual([]);
  });

  it("a crit on a monster: the victim's hurt, then his hit on the same tick, make one burst on its body", () => {
    const screen = fakeScreen(CRABATRON_B.sheet);
    screen.creeps.set(1, fakeCreep(1, CRABATRON_ID, 2, { x: 100, y: 100 }));
    screen.creeps.set(7, fakeCreep(7, "C1", 0, { x: 120, y: 100 }, { friendly: true }));
    const player = playCrabatron(CRABATRON_B, screen.context);
    player.event!(hurt({ bonus: 120 }));
    expect(screen.drawn).toEqual([]);
    player.event!(hit({ creepTargetId: 7 }));
    player.update!(40);
    player.update!(41);
    expect(screen.drawn).toEqual([expect.objectContaining({ rank: 2, creeps: 1 })]);
    const star = screen.upright[0]!.spec;
    expect(star.at).toEqual({ x: 120, y: 94 });
  });

  it("a crit with no hit after it (a defender's blow) is still drawn once, from the nearest Crabatron of the other side", () => {
    const screen = fakeScreen(CRABATRON_B.sheet);
    screen.creeps.set(2, fakeCreep(2, CRABATRON_ID, 3, { x: 80, y: 100 }, { friendly: true }));
    screen.creeps.set(3, fakeCreep(3, CRABATRON_ID, 1, { x: 400, y: 100 }, { friendly: true }));
    screen.creeps.set(9, fakeCreep(9, "C4", 0, { x: 100, y: 100 }));
    const player = playCrabatron(CRABATRON_B, screen.context);
    player.event!(hurt({ creepId: 9, friendly: false, bonus: 80 }));
    player.update!(40);
    player.update!(41);
    expect(screen.drawn).toEqual([expect.objectContaining({ rank: 3, creeps: 1 })]);
  });

  it("a hit on another monster on that tick does not claim the crit", () => {
    const screen = fakeScreen(CRABATRON_B.sheet);
    screen.creeps.set(1, fakeCreep(1, CRABATRON_ID, 1, { x: 100, y: 100 }));
    const player = playCrabatron(CRABATRON_B, screen.context);
    player.event!(hurt({ bonus: 120 }));
    player.event!(hit({ creepTargetId: 8 }));
    player.event!(hit({ creepTargetId: 7, tick: 41 }));
    player.update!(41);
    expect(screen.drawn).toHaveLength(1);
  });

  it("many crits close together give way: fewer pieces, no glow", () => {
    const screen = fakeScreen(CRABATRON_B.sheet);
    screen.creeps.set(1, fakeCreep(1, CRABATRON_ID, 2, { x: 100, y: 100 }));
    for (let id = 10; id < 15; id += 1) screen.buildings.set(id, { id, at: { x: 120 + id, y: 100 }, wall: false, standing: true });
    const player = playCrabatron(CRABATRON_B, screen.context);
    for (let id = 10; id < 15; id += 1) player.event!(hit({ buildingId: id, bonus: 100 }));
    const pieces = screen.drawn.map((entry) => entry.pieces);
    expect(pieces[0]).toBe(burstCount(CRABATRON_B, 2, false));
    expect(pieces[4]).toBeLessThan(pieces[0]!);
    expect(pieces[4]).toBeLessThanOrEqual(4);
    // Past the burst's length, a new crit is whole again.
    player.event!(hit({ buildingId: 10, bonus: 100, tick: 40 + ticks(burstLength(CRABATRON_B)) + 1 }));
    expect(screen.drawn.at(-1)!.pieces).toBe(pieces[0]);
  });
});
