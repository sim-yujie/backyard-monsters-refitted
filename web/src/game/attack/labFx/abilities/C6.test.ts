import { describe, expect, it } from "vitest";
import { ICHI_ID } from "@/game/combat/rules";
import { burstCount, burstLength, planBurst } from "../burst";
import { fakeCreep, fakeScreen } from "../burstTesting";
import { ticks } from "../kit";
import { ICHI_B, THORNS_GAP_MS, playIchi } from "./C6";

const RANKS = [1, 2, 3] as const;

const hurt = (extra: Record<string, unknown>) => ({ kind: "hurt" as const, tick: 50, creepId: 1, friendly: false, ix: 0, iy: 0, amount: 100, ...extra });
const thorns = (extra: Record<string, unknown>) => ({ kind: "thorns" as const, tick: 50, creepId: 1, buildingId: 4, ix: 0, iy: 0, amount: 13, ...extra });

describe("Ichi's thorns burst", () => {
  it("grows with each Lab level and keeps to ten pieces (four on low)", () => {
    for (const classic of [false, true]) {
      const counts = RANKS.map((rank) => burstCount(ICHI_B, rank, false, classic));
      expect(counts[0]).toBeLessThan(counts[1]!);
      expect(counts[1]).toBeLessThan(counts[2]!);
      for (const rank of RANKS) {
        expect(burstCount(ICHI_B, rank, false, classic)).toBeLessThanOrEqual(10);
        expect(burstCount(ICHI_B, rank, true, classic)).toBeLessThanOrEqual(4);
        expect(burstCount(ICHI_B, rank, true, classic)).toBeLessThanOrEqual(burstCount(ICHI_B, rank, false, classic));
      }
      // Classic's level 1 is the quill and the snap alone, all of it kept on low.
      expect(burstCount(ICHI_B, 3, true, classic)).toBeLessThan(burstCount(ICHI_B, 3, false, classic));
    }
  });

  it("is over in a quarter of a second", () => {
    expect(burstLength(ICHI_B)).toBeLessThanOrEqual(250);
  });

  it("the quill flies out of Ichi all the way to the striker; the snap lands on the striker", () => {
    const from = { x: 100, y: 100 };
    const hit = { x: 260, y: 20 };
    const specs = planBurst(ICHI_B, { from, hit, rank: 3, classic: false, low: false, seed: 1, zoom: 2 }).upright;
    const quills = specs.filter((spec) => spec.cell === "quill");
    expect(quills.length).toBeGreaterThan(0);
    const angle = Math.atan2(hit.y - from.y, hit.x - from.x);
    for (const quill of quills) {
      // Launched 14 px out of Ichi along the line to the striker.
      expect(quill.at.x).toBeCloseTo(from.x + Math.cos(angle) * 14, 6);
      expect(quill.at.y).toBeCloseTo(from.y + Math.sin(angle) * 14, 6);
      // With drag the flight's whole length is reached by the end of its life.
      const life = quill.life!;
      const travel = (1 - Math.pow(0.85, life)) / 0.15;
      expect(quill.at.x + (quill.vx ?? 0) * travel).toBeCloseTo(hit.x, 5);
      expect(quill.at.y + (quill.vy ?? 0) * travel).toBeCloseTo(hit.y, 5);
      expect(quill.rotation).toBeCloseTo(Math.atan2(hit.y - from.y, hit.x - from.x), 6);
    }
    for (const snap of specs.filter((spec) => spec.cell === "snap")) expect(snap.at).toEqual(hit);
  });

  it("Classic lays everything on as paint", () => {
    for (const rank of RANKS) {
      const specs = planBurst(ICHI_B, { from: { x: 0, y: 0 }, hit: { x: 50, y: 0 }, rank, classic: true, low: false, seed: 2 });
      expect(specs.upright.some((spec) => spec.add)).toBe(false);
    }
  });
});

describe("Ichi's thorns in a fight", () => {
  const screen = () => {
    const one = fakeScreen(ICHI_B.sheet);
    one.creeps.set(1, fakeCreep(1, ICHI_ID, 2, { x: 100, y: 100 }));
    one.creeps.set(8, fakeCreep(8, "C1", 0, { x: 120, y: 110 }, { friendly: true }));
    one.buildings.set(4, { id: 4, at: { x: 300, y: 60 }, wall: false, standing: true });
    return one;
  };

  it("at a tower: one burst, the quill toward the tower", () => {
    const one = screen();
    const player = playIchi(ICHI_B, one.context);
    expect(player.event!(thorns({}))).toBe(false);
    expect(one.drawn).toEqual([expect.objectContaining({ move: ICHI_ID, rank: 2 })]);
    expect(one.upright.find(({ spec }) => spec.cell === "snap")!.spec.at).toEqual({ x: 300, y: 46 });
  });

  it("at a monster: Ichi's hurt, then the striker's thorns hurt, make one burst on the striker", () => {
    const one = screen();
    const player = playIchi(ICHI_B, one.context);
    player.event!(hurt({}));
    player.event!(hurt({ creepId: 8, friendly: true, thorns: true }));
    expect(one.drawn).toHaveLength(1);
    expect(one.upright.find(({ spec }) => spec.cell === "snap")!.spec.at).toEqual({ x: 120, y: 104 });
  });

  it("a thorns hurt with no Ichi hurt before it on that tick, or an unranked Ichi: nothing", () => {
    const one = screen();
    one.creeps.set(2, fakeCreep(2, ICHI_ID, 0, { x: 90, y: 100 }));
    const player = playIchi(ICHI_B, one.context);
    player.event!(hurt({ tick: 49 }));
    player.event!(hurt({ creepId: 8, thorns: true }));
    player.event!(hurt({ creepId: 2 }));
    player.event!(hurt({ creepId: 8, thorns: true, tick: 50 }));
    player.event!(thorns({ creepId: 2 }));
    expect(one.drawn).toEqual([]);
  });

  it("one Ichi throws at most one burst every 220 ms, however fast the towers fire", () => {
    const one = screen();
    const player = playIchi(ICHI_B, one.context);
    const gap = ticks(THORNS_GAP_MS);
    for (let tick = 50; tick < 50 + gap * 3; tick += 2) player.event!(thorns({ tick }));
    expect(one.drawn).toHaveLength(3);
  });
});
