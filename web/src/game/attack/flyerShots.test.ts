import { describe, expect, it } from "vitest";
import type { BattleVisualEvent } from "@/game/combat/rules";
import {
  FLASH_SHOT_LEAD,
  FLYER_SHOT_LOOKS,
  PROJECTILE_TICKS,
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
  it("land when their flight ends, so the number waits that long", () => {
    expect(FLYER_SHOT_LOOKS.breathOfFire.lands).toBe(PROJECTILE_TICKS);
    // neon's baked shard lands 16 ticks after the swing (`FrostBakeFx.shard`).
    expect(FLYER_SHOT_LOOKS.iceShards.lands).toBe(16);
    expect(FLYER_SHOT_LOOKS.breathOfFire.placeholder).toBe("fireball");
    expect(FLYER_SHOT_LOOKS.iceShards.placeholder).toBe("frostball");
  });
});

describe("headPoint and flashShotStart", () => {
  const feet = { x: 100, y: 200 };
  const top = 100; // a body 100 px tall

  it("puts the head high on the body, leaning toward the target", () => {
    expect(headPoint(feet, top, { x: 300, y: 50 })).toEqual({ x: 135, y: 130 });
    expect(headPoint(feet, top, { x: -300, y: 50 })).toEqual({ x: 65, y: 130 });
    // It leans no further than the target is to the side.
    expect(headPoint(feet, top, { x: 110, y: 40 }).x).toBeCloseTo(110);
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
