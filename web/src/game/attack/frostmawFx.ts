import type { Graphics } from "pixi.js";

import type { TierFire } from "@/game/yard/buildingArtTiers";
import type { Point } from "@/game/yard/YardGrid";

/**
 * The Frostmaw defences' battle effects (`frostmaw.ts`, owner 8 Dec 2026),
 * drawn by the game as the art's README asks: the Icicle Lance's flying
 * icicle and its frost puff, the Snowball Mortar's snowball and its burst,
 * the Frost Spire's freeze pulse, the Aurora Beacon's heal pulse and the
 * Hush Totem's stopped heal. Simple shapes in the frost colours, so they read
 * at a glance among the other towers' shots. Looks only: the engine has
 * already hurt, slowed, frozen and healed.
 *
 * Every age is in battle ticks (80 a second).
 */

export const ICE_WHITE = 0xf4fbff;
export const ICE_BLUE = 0x9fd8ff;
export const ICE_DEEP = 0x3f8fd6;
export const AURORA_GREEN = 0x7dffc4;
export const HUSH_VIOLET = 0xb59bff;

/** Ticks an icicle takes from the muzzle to where it stops. */
export const ICICLE_FLIGHT_TICKS = 8;
/** Ticks its shards and the muzzle's frost puff last. */
export const ICICLE_PUFF_TICKS = 14;
/** Ticks a Spire's freeze pulse or a Beacon's heal pulse takes to spread out. */
export const PULSE_TICKS = 40;
/** Ticks a stopped heal's mark hangs over the monster. */
export const HUSH_TICKS = 40;
/** World px a snowball is drawn across. */
export const SNOWBALL_RADIUS = 5;

/** An icicle shot: from the muzzle to its end, world px, on `tick`. */
export interface Icicle {
  readonly from: Point;
  readonly to: Point;
  readonly tick: number;
}

/** A pulse round a tower: its middle on the ground, its reach in world px across. */
export interface Pulse {
  readonly at: Point;
  readonly radius: number;
  readonly tick: number;
  readonly what: "freeze" | "heal";
}

/** A heal the Hush stopped, over the monster. */
export interface HushMark {
  readonly at: Point;
  readonly tick: number;
}

/** Where an icicle is `age` ticks after it was shot, or null once it has stopped. */
export const icicleAt = (icicle: Icicle, age: number): Point | null => {
  if (age < 0 || age > ICICLE_FLIGHT_TICKS) return null;
  const along = age / ICICLE_FLIGHT_TICKS;
  return {
    x: icicle.from.x + (icicle.to.x - icicle.from.x) * along,
    y: icicle.from.y + (icicle.to.y - icicle.from.y) * along,
  };
};

/** Draws an icicle in flight (a pointed shard along its line) or, once stopped, its shatter. */
export const drawIcicle = (graphics: Graphics, icicle: Icicle, tick: number): boolean => {
  const age = tick - icicle.tick;
  if (age > ICICLE_FLIGHT_TICKS + ICICLE_PUFF_TICKS) return false;
  const dx = icicle.to.x - icicle.from.x;
  const dy = icicle.to.y - icicle.from.y;
  const length = Math.hypot(dx, dy) || 1;
  const ux = dx / length;
  const uy = dy / length;
  // The frost puff at the muzzle.
  if (age <= ICICLE_PUFF_TICKS) {
    const life = 1 - age / ICICLE_PUFF_TICKS;
    graphics.circle(icicle.from.x, icicle.from.y, 3 + 7 * (1 - life)).fill({ color: ICE_WHITE, alpha: 0.6 * life });
    graphics
      .circle(icicle.from.x + ux * 5, icicle.from.y + uy * 5, 2 + 5 * (1 - life))
      .fill({ color: ICE_BLUE, alpha: 0.45 * life });
  }
  const at = icicleAt(icicle, age);
  if (at) {
    // A long white shard, its point ahead, a faint blue trail behind.
    const tail = 18;
    graphics
      .moveTo(at.x - ux * tail * 1.6, at.y - uy * tail * 1.6)
      .lineTo(at.x, at.y)
      .stroke({ width: 3, color: ICE_BLUE, alpha: 0.35 });
    const nx = -uy * 2.6;
    const ny = ux * 2.6;
    graphics
      .poly([at.x + ux * 4, at.y + uy * 4, at.x - ux * tail + nx, at.y - uy * tail + ny, at.x - ux * tail - nx, at.y - uy * tail - ny])
      .fill({ color: ICE_WHITE, alpha: 0.95 })
      .stroke({ width: 1, color: ICE_DEEP, alpha: 0.8 });
    return true;
  }
  // It stopped: a ring of shards breaks off where it ended.
  const life = 1 - (age - ICICLE_FLIGHT_TICKS) / ICICLE_PUFF_TICKS;
  const spread = 4 + 10 * (1 - life);
  for (let k = 0; k < 6; k += 1) {
    const angle = (k / 6) * Math.PI * 2;
    const x = icicle.to.x + Math.cos(angle) * spread;
    const y = icicle.to.y + Math.sin(angle) * spread * 0.6;
    graphics.moveTo(icicle.to.x, icicle.to.y).lineTo(x, y).stroke({ width: 1.5, color: ICE_WHITE, alpha: life });
  }
  return true;
};

/** Draws a snowball: a white ball with a blue edge and a lit spot. */
export const drawSnowball = (graphics: Graphics, at: Point): void => {
  graphics.circle(at.x, at.y, SNOWBALL_RADIUS).fill({ color: ICE_WHITE }).stroke({ width: 1.2, color: ICE_DEEP, alpha: 0.8 });
  graphics.circle(at.x - 1.5, at.y - 1.5, 1.8).fill({ color: 0xffffff });
};

/**
 * A snowball's burst where it landed, `life` 1 to 0: a white puff and a
 * blue ground ring as far as its splash (`reach` world px, its half).
 */
export const drawSnowBurst = (graphics: Graphics, at: Point, reach: number, life: number, ground: number): void => {
  const radius = 4 + (reach - 4) * (1 - life);
  graphics.ellipse(at.x, at.y + ground, radius, radius / 2).fill({ color: ICE_BLUE, alpha: 0.22 * life });
  graphics.ellipse(at.x, at.y + ground, radius, radius / 2).stroke({ width: 2, color: ICE_WHITE, alpha: 0.85 * life });
  graphics.circle(at.x, at.y, 3 + 9 * (1 - life)).fill({ color: ICE_WHITE, alpha: 0.75 * life });
  for (let k = 0; k < 5; k += 1) {
    const angle = (k / 5) * Math.PI * 2 + 0.4;
    const out = 6 + 12 * (1 - life);
    graphics.circle(at.x + Math.cos(angle) * out, at.y + Math.sin(angle) * out * 0.6 - 4 * (1 - life), 1.6 * life + 0.6)
      .fill({ color: ICE_WHITE, alpha: life });
  }
};

/** Draws a Spire's freeze pulse or a Beacon's heal pulse: a ground ring spreading to its reach. */
export const drawPulse = (graphics: Graphics, pulse: Pulse, tick: number): boolean => {
  const age = tick - pulse.tick;
  if (age < 0 || age > PULSE_TICKS) return false;
  const grown = age / PULSE_TICKS;
  const life = 1 - grown;
  const radius = pulse.radius * (0.25 + 0.75 * grown);
  const colour = pulse.what === "freeze" ? ICE_BLUE : AURORA_GREEN;
  graphics.ellipse(pulse.at.x, pulse.at.y, radius, radius / 2).fill({ color: colour, alpha: 0.16 * life });
  graphics.ellipse(pulse.at.x, pulse.at.y, radius, radius / 2).stroke({ width: 3, color: colour, alpha: 0.8 * life });
  if (pulse.what === "freeze") {
    graphics
      .ellipse(pulse.at.x, pulse.at.y, radius * 0.8, radius * 0.4)
      .stroke({ width: 1.5, color: ICE_WHITE, alpha: 0.7 * life });
  } else {
    // The heal's rising motes.
    for (let k = 0; k < 6; k += 1) {
      const angle = (k / 6) * Math.PI * 2;
      const x = pulse.at.x + Math.cos(angle) * radius * 0.6;
      const y = pulse.at.y + Math.sin(angle) * radius * 0.3 - 20 * grown;
      graphics.circle(x, y, 2.4 * life + 0.6).fill({ color: AURORA_GREEN, alpha: life });
    }
  }
  return true;
};

/** Draws a stopped heal over a monster: a violet ring with a bar through it. */
export const drawHush = (graphics: Graphics, mark: HushMark, tick: number): boolean => {
  const age = tick - mark.tick;
  if (age < 0 || age > HUSH_TICKS) return false;
  const life = 1 - age / HUSH_TICKS;
  const x = mark.at.x;
  const y = mark.at.y - 38 - 8 * (1 - life);
  // A green heal cross, struck through by a violet "no" ring.
  graphics.circle(x, y, 11).fill({ color: 0x1b1030, alpha: 0.55 * life });
  graphics.moveTo(x - 5, y).lineTo(x + 5, y).stroke({ width: 3, color: AURORA_GREEN, alpha: life });
  graphics.moveTo(x, y - 5).lineTo(x, y + 5).stroke({ width: 3, color: AURORA_GREEN, alpha: life });
  graphics.circle(x, y, 11).stroke({ width: 3, color: HUSH_VIOLET, alpha: life });
  graphics.moveTo(x - 8, y + 8).lineTo(x + 8, y - 8).stroke({ width: 3, color: HUSH_VIOLET, alpha: life });
  return true;
};

/**
 * Which cell of a turret's firing film shows `age` ticks after its shot, or
 * null once the film is over and the idle turret is back. The shot is the
 * release, so the film runs from {@link TierFire.releaseRow}'s step on; an
 * `"idle"` step after it ends the film. `heading` is the turret strip's cell.
 */
export const fireCell = (fire: TierFire, age: number, heading: number, ticksPerSecond: number): number | null => {
  if (age < 0) return null;
  const start = fire.timeline.findIndex((step) => step.row === fire.releaseRow);
  if (start < 0) return null;
  let left = age;
  for (let index = start; index < fire.timeline.length; index += 1) {
    const step = fire.timeline[index];
    if (!step || step.row === "idle") return null;
    const span = step.seconds * ticksPerSecond;
    if (left < span) return step.row * fire.headings + (heading % fire.headings);
    left -= span;
  }
  return null;
};
