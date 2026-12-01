import { describe, expect, it } from "vitest";
import { RecentBursts, burstCount, burstDamping, planBurst, type BurstKit } from "./burst";

const KIT: BurstKit = {
  sheet: { cells: ["mark", "dart"], columns: 2, oneLook: true, reach: { mark: 1, dart: 1 } },
  pieces: [
    { cell: "mark", light: true, tint: "ink", blend: "normal", from: 1, low: true, at: "hit", size: [22, 33], delay: 0, life: 200, turn: 0 },
    { cell: "mark", light: true, tint: "core", blend: "normal", from: 1, low: true, at: "hit", size: [20, 30], delay: 0, life: 200, turn: 0 },
    { cell: "mark", look: "modern", light: true, tint: "main", alpha: 0.5, crowd: 2, upTo: 2, from: 1, low: false, at: "hit", size: [20, 30], delay: 0, life: 150, turn: 0 },
    { cell: "dart", light: true, tint: "accent", blend: "normal", from: 2, low: false, at: "hit", copies: 3, spread: 30, size: [20, 20], delay: 20, life: 180, aim: 0, push: 20 },
    { cell: "dart", light: true, tint: "core", blend: "normal", from: 3, low: false, at: "from", span: true, minSpan: 30, maxSpan: 60, size: [1, 1], delay: 0, life: 100, aim: 0 },
  ],
  modern: { main: [1], core: [2], accent: [3], ink: [4], hit: 5 },
  classic: { main: [6], core: [7], accent: [8], ink: [9], hit: 10 },
};

const plan = (extra: Partial<Parameters<typeof planBurst>[1]> = {}) =>
  planBurst(KIT, { from: { x: 0, y: 0 }, hit: { x: 40, y: 0 }, rank: 3, classic: false, low: false, seed: 7, ...extra });

describe("an instant ability's burst", () => {
  it("shows a piece from its level up to its last, in its own look", () => {
    expect(burstCount(KIT, 1, false)).toBe(3);
    expect(burstCount(KIT, 2, false)).toBe(6);
    // The glow gives way at level 3 (upTo 2); the streak joins (from 3).
    expect(burstCount(KIT, 3, false)).toBe(6);
    expect(burstCount(KIT, 3, false, true)).toBe(6);
    expect(burstCount(KIT, 2, false, true)).toBe(5);
    expect(burstCount(KIT, 3, true)).toBe(2);
  });

  it("aims along the blow, fans copies out and flies them on", () => {
    const darts = plan({ rank: 2 }).upright.filter((spec) => spec.cell === "dart");
    expect(darts.map((spec) => Math.round(((spec.rotation ?? 0) * 180) / Math.PI))).toEqual([-30, 0, 30]);
    for (const spec of darts) {
      expect(spec.at).toEqual({ x: 40, y: 0 });
      expect(Math.hypot(spec.vx ?? 0, spec.vy ?? 0)).toBeGreaterThan(0);
    }
    // A mark that stays upright whatever the aim.
    const mark = planBurst(KIT, { from: { x: 0, y: 0 }, hit: { x: 0, y: 40 }, rank: 1, classic: false, low: false, seed: 1 }).upright[0]!;
    expect(mark.rotation).toBe(0);
  });

  it("stretches a streak between striker and hit, within its floor and ceiling", () => {
    const streak = (hit: { x: number; y: number }) =>
      planBurst(KIT, { from: { x: 0, y: 0 }, hit, rank: 3, classic: false, low: false, seed: 1 }).upright.find((spec) => spec.life === 8)!;
    expect(streak({ x: 10, y: 0 }).size0).toBe(30);
    expect(streak({ x: 45, y: 0 }).size0).toBe(45);
    expect(streak({ x: 200, y: 0 }).size0).toBe(60);
  });

  it("Classic adds no light", () => {
    expect(plan({ classic: true }).upright.filter((spec) => spec.add)).toEqual([]);
    expect(plan({ rank: 1 }).upright.filter((spec) => spec.add)).toHaveLength(1);
  });

  it("a crowd thins it: fainter, the glow gone from three, the low set, one copy each from six", () => {
    expect(burstDamping(0).peak).toBe(1);
    expect(burstDamping(2).peak).toBeLessThan(1);
    expect(burstCount(KIT, 2, false, false, 3)).toBe(2);
    expect(plan({ rank: 2, crowd: 2 }).upright.length).toBe(6);
    expect(plan({ rank: 2, crowd: 3 }).upright.length).toBe(2);
  });

  it("counts the others still showing close by", () => {
    const recent = new RecentBursts();
    expect(recent.add({ x: 0, y: 0 }, 10, 16, 40)).toBe(0);
    expect(recent.add({ x: 10, y: 5 }, 12, 16, 40)).toBe(1);
    // Far off on the ground (the yard's 2:1 squash counted), or over: not a crowd.
    expect(recent.add({ x: 0, y: 30 }, 12, 16, 40)).toBe(0);
    expect(recent.add({ x: 0, y: 0 }, 40, 16, 40)).toBe(0);
  });
  it("flies a piece from its start to the hit, or drifts it along and across the aim", () => {
    const kit: BurstKit = {
      ...KIT,
      pieces: [
        { cell: "dart", light: true, tint: "accent", blend: "normal", from: 1, low: true, at: "from", fly: true, size: [20, 20], delay: 0, life: 150, aim: 0 },
        { cell: "mark", light: true, tint: "accent", blend: "normal", from: 1, low: true, at: "hit", drift: [0, 10], size: [20, 20], delay: 0, life: 150, aim: 90 },
      ],
    };
    const [dart, mark] = planBurst(kit, { from: { x: 0, y: 0 }, hit: { x: 0, y: 80 }, rank: 1, classic: false, low: false, seed: 1 }).upright;
    const travel = (spec: typeof dart) => (1 - Math.pow(0.85, spec!.life!)) / 0.15;
    expect((dart!.vy ?? 0) * travel(dart)).toBeCloseTo(80, 6);
    expect(dart!.vx ?? 0).toBeCloseTo(0, 9);
    // Across the aim (down the screen): to the aim's right, here -x.
    expect((mark!.vx ?? 0) * travel(mark)).toBeCloseTo(-10, 6);
    expect(mark!.vy ?? 0).toBeCloseTo(0, 9);
  });
  it("keeps a floor on its size on screen: floorPx / zoom, at zoom 1 and zoom 2, its shape kept", () => {
    const kit: BurstKit = { ...KIT, floor: { cell: "mark", px: 44 } };
    const at = (zoom: number) => planBurst(kit, { from: { x: 0, y: 0 }, hit: { x: 40, y: 0 }, rank: 2, classic: false, low: false, seed: 7, zoom }).upright;
    const widest = (specs: ReturnType<typeof at>) =>
      Math.max(...specs.filter((spec) => spec.cell === "mark").map((spec) => Math.max(spec.size0 ?? 0, spec.size1 ?? 0)));
    // Natively 33 x 1.08 = 35.6 px at level 2: lifted to 44 on screen at 100%...
    expect(widest(at(1)) * 1).toBeCloseTo(44, 6);
    // ... and at 200% it is already 71 px on screen, so nothing changes.
    expect(widest(at(2)) * 2).toBeCloseTo(33 * 1.08 * 2, 6);
    expect(at(2)).toEqual(planBurst(KIT, { from: { x: 0, y: 0 }, hit: { x: 40, y: 0 }, rank: 2, classic: false, low: false, seed: 7 }).upright);
    // At 150% the floor still holds on screen.
    expect(widest(at(1.2)) * 1.2).toBeCloseTo(44, 6);
    // Every piece grows with it: the darts too, and how far they fly.
    const scale = 44 / (33 * 1.08);
    const dart1 = at(1).find((spec) => spec.cell === "dart")!;
    const dart2 = at(2).find((spec) => spec.cell === "dart")!;
    expect(dart1.size1).toBeCloseTo((dart2.size1 ?? 0) * scale, 6);
    expect(dart1.vx).toBeCloseTo((dart2.vx ?? 0) * scale, 6);
  });
});

