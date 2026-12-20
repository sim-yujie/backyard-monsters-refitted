import { describe, expect, it } from "vitest";
import type { BattleVisualEvent } from "@/game/combat/rules";
import { KORATH_BREATH_HIT_TICKS, KRAMPUS_SHARD_HIT_TICKS } from "@/game/combat/rules/champions";
import { FrostBakeFx, KRAMPUS_ABILITY_SET, SHARD_FLIGHT } from "./frostBake/frostBakeFx";
import {
  FLASH_SHOT_LEAD,
  FLYER_SHOT_LOOKS,
  FLYER_SHOT_TICKS,
  FULL_THROW_GAP,
  HEAD_SPOTS,
  PROJECTILE_TICKS,
  SHORT_THROW_GAP,
  SHORT_THROW_SCALE,
  throwShape,
  drawsProjectile,
  flyerShotOf,
  flashShotStart,
  headPoint,
} from "./creepFx";
import { swingsFirst } from "./shotLedger";

/**
 * A champion's shot at a flyer (owner, 1 Dec 2026): Korath's Breath of Fire
 * and Krampus's Ice Shards are drawn as shots from the head with the
 * flyer's number when they land, not as a punch whose number shows on the
 * swing. The pure part: which swing is a shot, where it leaves, and the
 * order that lets the wound wait for it.
 */

describe("flyerShotOf", () => {
  it("draws Korath's blow at a flyer as his Breath of Fire once he has it (power 2, level 4 up)", () => {
    expect(flyerShotOf("G4", 6, true, 3)).toBe("breathOfFire");
    expect(flyerShotOf("G4", 4, true, 2)).toBe("breathOfFire");
    // Power unknown: the engine lets him reach a flyer only with it, so his level decides.
    expect(flyerShotOf("G4", 5, true)).toBe("breathOfFire");
  });

  it("draws Krampus's Ice Shards: the raid's by his level, a player's own by his crystals (patch 12.4)", () => {
    expect(flyerShotOf("G6", 4, true)).toBe("iceShards");
    expect(flyerShotOf("G6", 3, true)).toBeNull();
    expect(flyerShotOf("G7", 6, true, 2)).toBe("iceShards");
    expect(flyerShotOf("G7", 6, true, 1)).toBeNull();
    // Power unknown: he reaches a flyer only with his shards.
    expect(flyerShotOf("G7", 1, true)).toBe("iceShards");
  });

  it("keeps Korath's blow at anything on the ground a blow (his lunge)", () => {
    expect(flyerShotOf("G4", 6, false, 3)).toBeNull();
    // He stamps rather than shoots at a building or a walker.
    expect(drawsProjectile("G4", true)).toBe(false);
  });

  it("never draws a shot for a Korath without the fireball, who cannot reach a flyer", () => {
    expect(flyerShotOf("G4", 6, true, 1)).toBeNull();
    expect(flyerShotOf("G4", 6, true, 0)).toBeNull();
    expect(flyerShotOf("G4", 3, true, 3)).toBeNull();
    expect(flyerShotOf("G4", 3, true)).toBeNull();
  });

  it("draws Krampus's Ice Shards at a flyer from level 4, whatever his power", () => {
    expect(flyerShotOf("G6", 4, true)).toBe("iceShards");
    expect(flyerShotOf("G6", 6, true, 0)).toBe("iceShards");
    expect(flyerShotOf("G6", 3, true)).toBeNull();
    expect(flyerShotOf("G6", 6, false)).toBeNull();
  });

  it("is only Korath's and Krampus's", () => {
    for (const id of ["G1", "G2", "G3", "G5", "C14"]) expect(flyerShotOf(id, 6, true, 4)).toBeNull();
  });
});

describe("the flyer shot looks", () => {
  it("land as the engine's hits do, longer than a monster's shot", () => {
    expect(FLYER_SHOT_TICKS).toBe(24);
    expect(FLYER_SHOT_TICKS).toBeGreaterThan(PROJECTILE_TICKS);
    // Korath's breath lands as the engine's hit does, 22 ticks after he breathes (owner, 5 Dec 2026).
    expect(FLYER_SHOT_LOOKS.breathOfFire.lands).toBe(KORATH_BREATH_HIT_TICKS);
    expect(FLYER_SHOT_LOOKS.breathOfFire.lands).toBeGreaterThan(PROJECTILE_TICKS);
    // Krampus's shard lands as the engine's hit does, 40 ticks after the shot (owner, 2 Dec 2026).
    expect(FLYER_SHOT_LOOKS.iceShards.lands).toBe(KRAMPUS_SHARD_HIT_TICKS);
    expect(FLYER_SHOT_LOOKS.breathOfFire.placeholder).toBe("fireball");
    expect(FLYER_SHOT_LOOKS.iceShards.placeholder).toBe("frostball");
  });
});

describe("throwShape", () => {
  it("throws straight at every gap: small over today's short gap (20 to 30 px from head to flyer), full size over a long one", () => {
    expect(throwShape(20)).toEqual({ scale: SHORT_THROW_SCALE, arc: 0 });
    expect(throwShape(SHORT_THROW_GAP)).toEqual({ scale: SHORT_THROW_SCALE, arc: 0 });
    expect(throwShape(FULL_THROW_GAP)).toEqual({ scale: 1, arc: 0 });
    expect(throwShape(400)).toEqual({ scale: 1, arc: 0 });
    const middle = throwShape((SHORT_THROW_GAP + FULL_THROW_GAP) / 2);
    expect(middle.scale).toBeCloseTo((SHORT_THROW_SCALE + 1) / 2);
    expect(middle.arc).toBe(0);
  });
});

describe("FrostBakeFx.thrown", () => {
  const pieces = KRAMPUS_ABILITY_SET.plan.iceShards!.pieces!;

  it("stretches, scales and straightens only the flying pieces of neon's shard, leaving the plan alone", () => {
    const before = JSON.stringify(pieces);
    // neon's plan has its own rise on the flying pieces (10 and 16 px); a straight throw drops it.
    expect(pieces.some((piece) => piece.fly_to && (piece.arc_px ?? 0) > 0)).toBe(true);
    const out = FrostBakeFx.thrown(pieces, { flight: 24, scale: 0.5, arc: throwShape(25).arc })!;
    expect(JSON.stringify(pieces)).toBe(before);
    expect(out).toHaveLength(pieces.length);
    pieces.forEach((piece, index) => {
      const thrown = out[index]!;
      if (!piece.fly_to) {
        expect(thrown).toBe(piece);
        return;
      }
      expect(thrown.life_ms).toBeCloseTo((piece.life_ms ?? 300) * (24 / SHARD_FLIGHT));
      expect(thrown.arc_px).toBe(0);
      const [w] = Array.isArray(piece.size) ? piece.size : [piece.size];
      const [tw] = Array.isArray(thrown.size) ? thrown.size : [thrown.size];
      if (typeof w === "number") expect(tw).toBeCloseTo(w * 0.5);
    });
  });
});

describe("headPoint and flashShotStart", () => {
  const feet = { x: 100, y: 200 };
  const top = 100; // a body 100 px tall

  it("puts a walker's head high on the body, leaning toward the target", () => {
    expect(headPoint(feet, top, { x: 300, y: 50 })).toEqual({ x: 135, y: 130 });
    expect(headPoint(feet, top, { x: -300, y: 50 })).toEqual({ x: 65, y: 130 });
    // It leans no further than the target is to the side.
    expect(headPoint(feet, top, { x: 110, y: 40 }).x).toBeCloseTo(110);
  });

  it("puts Korath's face low at the front of his tall cell", () => {
    const korath = headPoint(feet, top, { x: 300, y: 50 }, "G4");
    expect(korath.x).toBeCloseTo(100 + 100 * HEAD_SPOTS.G4!.lead);
    expect(korath.y).toBeCloseTo(100 + 100 * HEAD_SPOTS.G4!.drop);
  });

  it("starts Flash's ball a fifth of the way from the head to the target (Korath.as:111)", () => {
    const head = { x: 135, y: 130 };
    const target = { x: 300, y: 50 };
    const from = flashShotStart(head, target);
    expect(FLASH_SHOT_LEAD).toBe(0.2);
    expect(from.x).toBeCloseTo(135 + 165 * 0.2);
    expect(from.y).toBeCloseTo(130 - 80 * 0.2);
  });
});

describe("swingsFirst", () => {
  const hurt = (tick: number, creepId: number, amount: number): BattleVisualEvent =>
    ({ kind: "hurt", tick, creepId, ix: 0, iy: 0, amount, friendly: true }) as BattleVisualEvent;
  const hit = (tick: number, creepId: number, creepTargetId: number, amount: number): BattleVisualEvent =>
    ({
      kind: "hit",
      tick,
      creepId,
      buildingId: -1,
      creepTargetId,
      ix: 0,
      iy: 0,
      targetIx: 0,
      targetIy: 0,
      ranged: true,
      flying: false,
      amount,
    }) as BattleVisualEvent;
  const death = (tick: number, creepId: number): BattleVisualEvent =>
    ({ kind: "death", tick, creepId }) as unknown as BattleVisualEvent;
  const all = () => true;

  it("moves a held swing ahead of the wound it dealt, and only that", () => {
    const events = [hurt(9, 5, 30), hurt(10, 2, 1875), death(10, 2), hit(10, 1, 2, 1875), hurt(10, 7, 4)];
    const out = swingsFirst(events, all);
    expect(out.map((event) => event.kind)).toEqual(["hurt", "hit", "hurt", "death", "hurt"]);
    expect(out[1]).toBe(events[3]);
    expect(out[2]).toBe(events[1]);
  });

  it("leaves a swing that is not held, dealt nothing, or whose wound is not there", () => {
    const events = [hurt(10, 2, 1875), hit(10, 1, 2, 1875)];
    expect(swingsFirst(events, () => false)).toEqual(events);
    const nothing = [hurt(10, 2, 5), hit(10, 1, 2, 0)];
    expect(swingsFirst(nothing, all)).toEqual(nothing);
    // Another amount, another target, another tick, or another swing in between: not its wound.
    const amount = [hurt(10, 2, 99), hit(10, 1, 2, 1875)];
    expect(swingsFirst(amount, all)).toEqual(amount);
    const target = [hurt(10, 3, 1875), hit(10, 1, 2, 1875)];
    expect(swingsFirst(target, all)).toEqual(target);
    const tick = [hurt(9, 2, 1875), hit(10, 1, 2, 1875)];
    expect(swingsFirst(tick, all)).toEqual(tick);
    const between = [hurt(10, 2, 1875), hit(10, 8, 9, 10), hit(10, 1, 2, 1875)];
    expect(swingsFirst(between, all)).toEqual(between);
  });

  it("takes the nearest wound when the flyer was hurt twice on the tick", () => {
    const first = hurt(10, 2, 1875);
    const second = hurt(10, 2, 1875);
    const swing = hit(10, 1, 2, 1875);
    expect(swingsFirst([first, second, swing], all)).toEqual([first, swing, second]);
  });
});
