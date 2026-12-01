import { describe, expect, it } from "vitest";
import type { BattleVisualEvent } from "@/game/combat/rules";
import type { AbilityBitSpec } from "../../abilityBits";
import { PROJECTILE_TICKS, jumpTicks } from "../../creepFx";
import type { LabFxContext } from "../kit";
import { JUMP_SHRINK, TERATORN_B, jumpPieces, planJump, playTeratorn } from "./C14";

const count = (rank: number, low: boolean, classic = false, crowd = 0) =>
  jumpPieces(TERATORN_B, rank, low, classic, crowd).reduce((sum, { copies }) => sum + copies, 0);

const base = { from: { x: 100, y: 100 }, to: { x: 170, y: 120 }, leaves: 16, flight: 12, classic: false, low: false, seed: 3 };

describe("Teratorn's ricochet, take B", () => {
  it("keeps to the caps per jump: 10 sprites or fewer on full, 4 on low, more at each level", () => {
    for (const classic of [false, true]) {
      const full = [1, 2, 3].map((rank) => count(rank, false, classic));
      for (const n of full) expect(n).toBeLessThanOrEqual(10);
      expect(full[0]).toBeLessThan(full[1]!);
      expect(full[1]).toBeLessThan(full[2]!);
      for (const rank of [1, 2, 3]) expect(count(rank, true, classic)).toBeLessThanOrEqual(4);
      expect(count(3, false, classic, 6)).toBeLessThan(full[2]!);
    }
  });

  it("runs on the real fireball's clock: the ribbon while it flies, the landing star when it lands", () => {
    const specs = planJump(TERATORN_B, { ...base, jump: 0, rank: 3 });
    const ribbon = specs.find((spec) => spec.cell === "ribbon")!;
    expect(ribbon.delay).toBe(base.leaves);
    expect((ribbon.life ?? 0)).toBeGreaterThanOrEqual(base.flight);
    const land = specs.filter((spec) => spec.cell === "star" && spec.at === base.to);
    expect(land.length).toBeGreaterThan(0);
    for (const spec of land) expect(spec.delay).toBeGreaterThanOrEqual(base.leaves + base.flight);
  });

  it("stretches the ribbon from building to building, and the landing shrinks as the damage halves", () => {
    const far = Math.hypot(70, 20);
    const ribbon = planJump(TERATORN_B, { ...base, jump: 0, rank: 1 }).find((spec) => spec.cell === "ribbon" && !spec.add)!;
    expect(ribbon.at).toEqual({ x: 135, y: 110 });
    expect(ribbon.size1).toBeGreaterThan(far * 0.8);
    expect(ribbon.size1).toBeLessThanOrEqual(far * 1.1);
    const landing = (jump: number) =>
      Math.max(...planJump(TERATORN_B, { ...base, jump, rank: 3 }).filter((spec) => spec.cell === "star" && spec.at === base.to).map((spec) => spec.size1 ?? 0));
    expect(landing(1) / landing(0)).toBeCloseTo(JUMP_SHRINK[1], 5);
    expect(landing(2) / landing(0)).toBeCloseTo(JUMP_SHRINK[2], 5);
  });

  it("keeps a floor on screen at 100% that never flattens the levels, and is its own size at 200%", () => {
    const landing = (rank: number, zoom: number, crowd = 0) =>
      Math.max(...planJump(TERATORN_B, { ...base, jump: 0, rank, zoom, crowd }).filter((spec) => spec.cell === "star" && spec.at === base.to).map((spec) => spec.size1 ?? 0));
    const ribbon = (zoom: number, crowd = 0) => {
      // A short jump, where the ribbon is at its shortest.
      const spec = planJump(TERATORN_B, { ...base, to: { x: 130, y: 105 }, jump: 0, rank: 1, zoom, crowd }).find((one) => one.cell === "ribbon")!;
      return (spec.size1 ?? 0) * (spec.squash ?? 1);
    };
    const own = (rank: number) => Math.max(...TERATORN_B.pieces.filter((piece) => piece.at === "land").map((piece) => piece.size[1])) * [1, 1.08, 1.18][rank - 1]!;
    for (const rank of [1, 2, 3]) expect(landing(rank, 2)).toBeCloseTo(own(rank), 5);
    expect(landing(1, 1)).toBeGreaterThan(landing(1, 2));
    expect(landing(1, 1)).toBeLessThan(landing(2, 1));
    expect(landing(2, 1)).toBeLessThan(landing(3, 1));
    // The ribbon is thicker at 100% than its own size, never in a crowd.
    expect(ribbon(1)).toBeGreaterThan(ribbon(2));
    expect(ribbon(1, 4)).toBeCloseTo(ribbon(2, 4), 5);
  });

  it("Classic is paint at full strength: no added light", () => {
    for (const rank of [1, 2, 3]) {
      const specs = planJump(TERATORN_B, { ...base, jump: 0, rank, classic: true });
      expect(specs.filter((spec) => spec.add)).toEqual([]);
    }
    const peaks = (classic: boolean) => planJump(TERATORN_B, { ...base, jump: 0, rank: 3, classic }).filter((spec) => !spec.add).map((spec) => spec.peak);
    expect(peaks(true)).toEqual(peaks(false));
  });

  it("adds to the real fireball, never replaces it; chains its jumps as the screen does", () => {
    const emitted: { tick: number; spec: AbilityBitSpec }[] = [];
    const at = (id: number) => ({ x: id * 50, y: 100 });
    const context = {
      classic: false,
      low: false,
      host: {
        creep: () => ({ id: 1, monsterId: "C14", rank: 3, friendly: false, swingGap: 30, at: { x: 0, y: 0 }, snapshot: null }),
        building: (id: number) => ({ id, at: at(id), wall: false, standing: true }),
        ground: () => ({ x: 0, y: 0 }),
      },
      emit: (tick: number, spec: AbilityBitSpec) => emitted.push({ tick, spec }) > 0,
      record: () => {},
    } as unknown as LabFxContext;
    const player = playTeratorn(TERATORN_B, context);
    const bounce = (from: number, to: number) =>
      ({ kind: "bounce", tick: 40, creepId: 1, fromBuildingId: from, toBuildingId: to, fromIx: 0, fromIy: 0, toIx: 0, toIy: 0, amount: 10 }) as BattleVisualEvent;
    expect(player.event!(bounce(1, 2))).toBe(false);
    expect(player.event!(bounce(2, 3))).toBe(false);
    const ribbons = emitted.filter(({ spec }) => spec.cell === "ribbon" && !spec.add);
    // Ink and stroke per jump.
    expect(ribbons).toHaveLength(4);
    expect(ribbons[0]!.spec.delay).toBe(PROJECTILE_TICKS);
    // The second jump leaves when the first lands.
    expect(ribbons[2]!.spec.delay).toBe(PROJECTILE_TICKS + jumpTicks(at(1), at(2)));
  });
});
