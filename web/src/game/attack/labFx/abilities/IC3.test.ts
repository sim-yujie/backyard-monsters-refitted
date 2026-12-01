import { describe, expect, it } from "vitest";
import { MALPHUS_ID } from "@/game/combat/rules";
import { burstCount, burstExtent, burstLength, planBurst } from "../burst";
import { fakeCreep, fakeScreen } from "../burstTesting";
import { reachOf, ticks } from "../kit";
import { DODGE_BODY_LIFT, DODGE_GAP_MS, MALPHUS_B, playMalphus } from "./IC3";

const RANKS = [1, 2, 3] as const;
const dodge = (tick: number, creepId = 3) => ({ kind: "dodge" as const, tick, creepId, ix: 0, iy: 0 });

describe("Malphus's dodge burst", () => {
  it("grows with each Lab level and keeps to ten pieces (four on low)", () => {
    for (const classic of [false, true]) {
      const counts = RANKS.map((rank) => burstCount(MALPHUS_B, rank, false, classic));
      expect(counts[0]).toBeLessThan(counts[1]!);
      expect(counts[1]).toBeLessThan(counts[2]!);
      for (const rank of RANKS) {
        expect(burstCount(MALPHUS_B, rank, false, classic)).toBeLessThanOrEqual(10);
        expect(burstCount(MALPHUS_B, rank, true, classic)).toBeLessThanOrEqual(4);
        expect(burstCount(MALPHUS_B, rank, true, classic)).toBeLessThan(burstCount(MALPHUS_B, rank, false, classic));
      }
    }
  });

  it("is over in about a quarter of a second", () => {
    expect(burstLength(MALPHUS_B)).toBeLessThanOrEqual(260);
  });

  it("stays on Malphus: every piece within 55 px of its body", () => {
    const body = { x: 200, y: 200 };
    for (const rank of RANKS) {
      for (const angle of [0, Math.PI]) {
        const specs = planBurst(MALPHUS_B, { from: body, hit: body, angle, rank, classic: false, low: false, seed: 5, zoom: 2 });
        expect(burstExtent(specs, body, (cell) => reachOf(MALPHUS_B.sheet, cell))).toBeLessThanOrEqual(55);
      }
    }
  });

  it("Classic lays everything on as paint", () => {
    for (const rank of RANKS) {
      const specs = planBurst(MALPHUS_B, { from: { x: 0, y: 0 }, hit: { x: 0, y: 0 }, angle: 0, rank, classic: true, low: false, seed: 2 });
      expect(specs.upright.some((spec) => spec.add)).toBe(false);
    }
  });
});

describe("Malphus's dodges in a fight", () => {
  it("one burst per dodge on its body, at its rank, sidestepping left or right", () => {
    const screen = fakeScreen(MALPHUS_B.sheet, { zoom: 2 });
    screen.creeps.set(3, fakeCreep(3, MALPHUS_ID, 3, { x: 100, y: 100 }));
    const player = playMalphus(MALPHUS_B, screen.context);
    expect(player.event!(dodge(10))).toBe(false);
    expect(screen.drawn).toEqual([expect.objectContaining({ move: MALPHUS_ID, rank: 3 })]);
    const slash = screen.upright.find(({ spec }) => spec.cell === "slash")!.spec;
    // 4 px ahead of its body the way it slips.
    expect(Math.abs(slash.at.x - 100)).toBeCloseTo(4, 6);
    expect(slash.at.y).toBeCloseTo(100 - DODGE_BODY_LIFT, 6);
    expect(Math.abs(Math.cos(slash.rotation ?? 0))).toBeGreaterThan(0.95);
    expect(Math.abs(slash.vx ?? 0)).toBeGreaterThan(0);
    expect(Math.abs(slash.vy ?? 0)).toBeLessThan(Math.abs(slash.vx ?? 0) * 0.3);
  });

  it("tilts the slash up into the sidestep whichever way it slips", () => {
    const sides = new Set<number>();
    for (let tick = 10; tick < 400; tick += 13) {
      const screen = fakeScreen(MALPHUS_B.sheet, { zoom: 2 });
      screen.creeps.set(3, fakeCreep(3, MALPHUS_ID, 1, { x: 100, y: 100 }));
      playMalphus(MALPHUS_B, screen.context).event!(dodge(tick));
      const slash = screen.upright.find(({ spec }) => spec.cell === "slash")!.spec;
      sides.add(Math.sign(Math.cos(slash.rotation ?? 0)));
      // Facing up the screen (y down), a little: never down into the dirt.
      expect(Math.sin(slash.rotation ?? 0)).toBeLessThan(0);
    }
    expect([...sides].sort()).toEqual([-1, 1]);
  });

  it("one Malphus throws at most one every 150 ms; another Malphus is its own", () => {
    const screen = fakeScreen(MALPHUS_B.sheet);
    screen.creeps.set(3, fakeCreep(3, MALPHUS_ID, 1, { x: 100, y: 100 }));
    screen.creeps.set(4, fakeCreep(4, MALPHUS_ID, 1, { x: 300, y: 100 }));
    const player = playMalphus(MALPHUS_B, screen.context);
    const gap = ticks(DODGE_GAP_MS);
    for (let tick = 10; tick < 10 + gap * 2; tick += 1) player.event!(dodge(tick));
    player.event!(dodge(11, 4));
    expect(screen.drawn).toHaveLength(3);
  });

  it("other events draw nothing", () => {
    const screen = fakeScreen(MALPHUS_B.sheet);
    const player = playMalphus(MALPHUS_B, screen.context);
    player.event!({ kind: "hurt", tick: 1, creepId: 3, friendly: false, ix: 0, iy: 0, amount: 5 });
    expect(screen.drawn).toEqual([]);
  });
});
