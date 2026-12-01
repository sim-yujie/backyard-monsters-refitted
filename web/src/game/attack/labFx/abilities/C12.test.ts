import { describe, expect, it } from "vitest";
import type { BattleVisualEvent } from "@/game/combat/rules";
import type { AbilityBitSpec } from "../../abilityBits";
import { PROJECTILE_TICKS } from "../../creepFx";
import type { LabFxContext } from "../kit";
import { DAVE_B, planVolley, playDave, volleyPieces } from "./C12";

const count = (rank: number, low: boolean, classic = false, crowd = 0) =>
  volleyPieces(DAVE_B, rank, low, classic, crowd).reduce((sum, { copies }) => sum + copies, 0);

const base = { from: { x: 100, y: 90 }, to: { x: 260, y: 140 }, classic: false, low: false, seed: 5 };

describe("D.A.V.E.'s rockets, take B", () => {
  it("keeps to the caps per volley: 10 sprites or fewer on full, 4 on low, more at each level; a crowd keeps the cross", () => {
    for (const classic of [false, true]) {
      const full = [1, 2, 3].map((rank) => count(rank, false, classic));
      for (const n of full) expect(n).toBeLessThanOrEqual(10);
      expect(full[0]).toBeLessThan(full[1]!);
      expect(full[1]).toBeLessThan(full[2]!);
      for (const rank of [1, 2, 3]) expect(count(rank, true, classic)).toBeLessThanOrEqual(4);
      const crowded = volleyPieces(DAVE_B, 3, false, classic, 3).map(({ piece }) => piece.cell);
      expect(new Set(crowded)).toEqual(new Set(["cross"]));
      expect(count(1, false, classic)).toBe(5);
    }
  });

  it("fires the backblast at D.A.V.E. down the shot, and the cross where the rockets land, on their clock", () => {
    const specs = planVolley(DAVE_B, { ...base, rank: 1 });
    const blast = specs.find((spec) => spec.cell === "blast")!;
    // A little down the shot.
    expect(Math.hypot(blast.at.x - base.from.x, blast.at.y - base.from.y)).toBeCloseTo(14, 5);
    expect(blast.delay).toBe(0);
    expect(blast.rotation).toBeCloseTo(Math.atan2(50, 160), 5);
    const cross = specs.find((spec) => spec.cell === "cross" && !spec.add)!;
    expect(cross.at).toEqual(base.to);
    expect(cross.delay).toBe(PROJECTILE_TICKS);
  });

  it("Classic is paint at full strength: no added light", () => {
    for (const rank of [1, 2, 3]) expect(planVolley(DAVE_B, { ...base, rank, classic: true }).filter((spec) => spec.add)).toEqual([]);
    // Every piece of paint Modern lays, Classic lays as strong (Classic adds a brass core in place of the bloom).
    const peaks = (classic: boolean) =>
      planVolley(DAVE_B, { ...base, rank: 3, classic }).filter((spec) => !spec.add).map((spec) => `${spec.cell}:${spec.size1}:${spec.peak}`);
    expect(peaks(true)).toEqual(expect.arrayContaining(peaks(false)));
  });

  it("adds to the real rockets, never replaces them; an unranked D.A.V.E. (no rockets) draws nothing", () => {
    const emitted: AbilityBitSpec[] = [];
    let rank = 2;
    const context = {
      classic: false,
      low: false,
      host: {
        creep: (id: number) => (id === 1 ? { id, monsterId: "C12", rank, friendly: false, swingGap: 30, at: { x: 0, y: 100 }, snapshot: null } : null),
        building: (id: number) => ({ id, at: { x: 150, y: 120 }, wall: false, standing: true }),
        ground: () => ({ x: 0, y: 0 }),
      },
      emit: (_tick: number, spec: AbilityBitSpec) => emitted.push(spec) > 0,
      record: () => {},
    } as unknown as LabFxContext;
    const player = playDave(DAVE_B, context);
    const hit = { kind: "hit", tick: 10, creepId: 1, buildingId: 7, creepTargetId: -1, ix: 0, iy: 0, targetIx: 0, targetIy: 0, ranged: true, flying: false, amount: 50 } as BattleVisualEvent;
    expect(player.event!(hit)).toBe(false);
    expect(emitted.length).toBe(count(2, false));
    rank = 0;
    emitted.length = 0;
    player.event!(hit);
    expect(emitted).toEqual([]);
  });
});
