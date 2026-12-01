import { BOUNCE_RADIUS, TERATORN_ID } from "@/game/combat/rules";
import type { Point } from "@/game/yard/YardGrid";
import type { AbilityBitSpec } from "../../abilityBits";
import { PROJECTILE_TICKS, jumpTicks } from "../../creepFx";
import {
  RANK_ALPHA,
  RANK_SIZE,
  addsLight,
  coloursOf,
  defineLabFx,
  inLook,
  noise,
  radians,
  rankIndex,
  ticks,
  type LabFxContext,
  type LabFxPaint,
  type LabFxPalette,
  type LabFxPlayer,
  type LabFxSheet,
} from "../kit";
import { crowdDamping } from "./C7";

/**
 * C14 Teratorn, "Ricochet": after its fireball hits a building it jumps 1,
 * 2 or 3 times to the nearest building within 100 px, half as hard each
 * jump (`specialMoves.ts`). The engine sends one `bounce{from, to, amount}`
 * per jump, all on the tick of the first hit; the screen flies today's real
 * fireball from building to building, each jump leaving when the last one
 * lands (`AttackBattleLayer.onBounce`). Drawn, on the same clock, adding to
 * the fireball and never replacing it: a flame ribbon along each jump's
 * path, a kick star where it leaves and a landing star where it lands
 * (a little smaller each jump, as the damage halves), an ember lance
 * shooting on past each landing from level 2 and a sky-blue crest glint just
 * past it from level 3. Every pale stroke over a heavy ink (neon's footage
 * round: inks #3D2200 / Classic #422A0D; the Modern glow dropped). The real jump count already grows
 * 1, 2, 3 with the level.
 *
 * Colours: Sunfire Gold with a sky-blue accent (neon's plan). Hold these
 * hexes: Zagnoid's honey citrine (IC2) is checked against them at
 * integration. Pieces: sol's ribbon (job 1 take A), lance (job 1 take A) and
 * glint (job 1 take A), neon's picks, and the shared star (take a).
 */

export interface RicochetPiece extends LabFxPaint {
  /**
   * `path`: stretched along the jump, from where it leaves to where it lands.
   * `leave`, `land`: on the building it leaves or lands on.
   * `trail`: upright streaks at the landing, flying on along the jump.
   */
  readonly at: "path" | "leave" | "land" | "trail";
  /** path: shares of the jump's length (never shorter than `minSpan` px); else px. */
  readonly size: readonly [number, number];
  readonly minSpan?: number;
  readonly squash?: number;
  /** Ms after it leaves (`land` and `trail`: after it lands). */
  readonly delay: number;
  readonly life: number;
  readonly fadeIn?: number;
  readonly hold?: number;
  /** Degrees off the jump's heading. */
  readonly aim?: number;
  readonly spin?: number;
  /** trail: px it flies on past the landing. */
  readonly push?: number;
  /** The most other Teratorns' jumps round it it still shows with (always when absent). */
  readonly crowd?: number;
  readonly copies?: number;
  /** Shrinks with each jump, as the damage halves (landing stars). */
  readonly shrinks?: boolean;
}

export interface RicochetKit {
  readonly sheet: LabFxSheet;
  readonly pieces: readonly RicochetPiece[];
  readonly modern: LabFxPalette;
  readonly classic: LabFxPalette;
}

export const TERATORN_B: RicochetKit = {
  sheet: {
    cells: ["ribbon", "star", "lance", "glint"],
    columns: 4,
    oneLook: true,
    reach: { ribbon: 0.936, star: 1.204, lance: 0.911, glint: 1.26 },
  },
  pieces: [
    // The flame ribbon along the jump, laid as the fireball flies it, thick over a heavy ink, held a moment after it lands.
    { cell: "ribbon", light: true, tint: "ink", blend: "normal", alpha: 0.95, from: 1, low: true, at: "path", size: [0.95, 1.08], minSpan: 46, squash: 2.5, delay: 0, life: 420, fadeIn: 30, hold: 0.55 },
    { cell: "ribbon", light: true, tint: "core", blend: "normal", alpha: 1, from: 1, low: true, at: "path", size: [0.88, 0.98], minSpan: 42, squash: 2.1, delay: 0, life: 420, fadeIn: 30, hold: 0.55 },
    // The kick where it leaves.
    { cell: "star", light: true, tint: "ink", blend: "normal", alpha: 0.95, from: 1, low: false, at: "leave", size: [36, 49], squash: 1.04, delay: 0, life: 300, hold: 0.3 },
    { cell: "star", light: true, tint: "core", blend: "normal", alpha: 1, from: 1, low: false, at: "leave", size: [32, 40], delay: 0, life: 300, hold: 0.3 },
    // The landing, a little smaller each jump.
    { cell: "star", light: true, tint: "ink", blend: "normal", alpha: 0.95, from: 1, low: true, at: "land", size: [50, 68], squash: 1.04, delay: 0, life: 300, hold: 0.3, shrinks: true },
    { cell: "star", light: true, tint: "core", blend: "normal", alpha: 1, from: 1, low: true, at: "land", size: [45, 56], delay: 0, life: 300, hold: 0.3, shrinks: true },
    // An ember lance shooting on past each landing (level 2).
    { cell: "lance", light: true, tint: "ink", blend: "normal", alpha: 0.95, from: 2, low: false, crowd: 3, at: "trail", size: [44, 46], squash: 1.3, delay: 10, life: 220, hold: 0.45, aim: 0, push: 65 },
    { cell: "lance", light: true, tint: "main", blend: "normal", alpha: 1, from: 2, low: false, crowd: 3, at: "trail", size: [40, 42], squash: 1.1, delay: 10, life: 220, hold: 0.45, aim: 0, push: 65 },
    // The crest-blue glint just past each landing (level 3).
    { cell: "glint", light: true, tint: "ink", blend: "normal", alpha: 0.95, from: 3, low: false, crowd: 3, at: "trail", size: [52, 58], squash: 1.06, delay: 20, life: 340, hold: 0.35, aim: 0, push: 14 },
    { cell: "glint", light: true, tint: "accent", blend: "normal", alpha: 1, from: 3, low: false, crowd: 3, at: "trail", size: [44, 48], delay: 20, life: 340, hold: 0.35, aim: 0, push: 14 },
  ],
  modern: { main: [0xffe9a0, 0xffb020], core: [0xfffbe0, 0xffe066], ink: [0x3d2200, 0x6a3e04], accent: [0x38d4ff, 0x14addf], hit: 0xffd24a },
  classic: { main: [0xe3d4a0, 0xc29a48], core: [0xebe4be, 0xd9ca86], ink: [0x422a0d, 0x5e3e18], accent: [0x5faac2, 0x498fa6], hit: 0xc9a85a },
};

/** The landing star's size on the first, second and third jump: the damage halves each time. */
export const JUMP_SHRINK = [1, 0.88, 0.76] as const;

export interface JumpPlan {
  readonly from: Point;
  readonly to: Point;
  /** 0 for the first jump of a fireball, 1 the second, 2 the third. */
  readonly jump: number;
  /** Ticks after the event the fireball leaves `from`, and its flight. */
  readonly leaves: number;
  readonly flight: number;
  readonly rank: number;
  readonly classic: boolean;
  readonly low: boolean;
  readonly seed: number;
  readonly crowd?: number;
}

/** The pieces of one jump at this rank, quality, look and crowd. */
export const jumpPieces = (kit: RicochetKit, rank: number, low: boolean, classic = false, crowd = 0): { piece: RicochetPiece; copies: number }[] => {
  const damp = crowdDamping(crowd);
  const lowSet = low || damp.low;
  return kit.pieces
    .filter((piece) => piece.from <= rank && (!lowSet || piece.low) && inLook(piece, classic) && (piece.crowd === undefined || crowd <= piece.crowd))
    .map((piece) => ({ piece, copies: lowSet || damp.single ? 1 : (piece.copies ?? 1) }));
};

/** One jump: its ribbon, stars and streaks, timed to the real fireball. */
export const planJump = (kit: RicochetKit, plan: JumpPlan): AbilityBitSpec[] => {
  const index = rankIndex(plan.rank);
  const grow = RANK_SIZE[index];
  const palette = plan.classic ? kit.classic : kit.modern;
  const crowd = plan.crowd ?? 0;
  const damp = crowdDamping(crowd);
  const dx = plan.to.x - plan.from.x;
  const dy = plan.to.y - plan.from.y;
  const far = Math.max(1, Math.hypot(dx, dy));
  const angle = Math.atan2(dy, dx);
  const shrink = JUMP_SHRINK[Math.min(2, Math.max(0, plan.jump))]!;
  const specs: AbilityBitSpec[] = [];
  for (const { piece, copies } of jumpPieces(kit, plan.rank, plan.low, plan.classic, crowd)) {
    // A ribbon is there while the fireball flies it, and a little after.
    const life = piece.at === "path" ? Math.max(ticks(piece.life), plan.flight + 6) : ticks(piece.life);
    const start = piece.at === "leave" || piece.at === "path" ? plan.leaves : plan.leaves + plan.flight;
    const peak = RANK_ALPHA[index] * (piece.alpha ?? 1) * damp.peak;
    for (let copy = 0; copy < copies; copy += 1) {
      const base = {
        cell: piece.cell,
        delay: Math.max(0, start + ticks(piece.delay) - 1),
        life,
        peak,
        colours: coloursOf(piece, palette),
        hold: piece.hold ?? 0.4,
        fadeIn: piece.fadeIn ? ticks(piece.fadeIn) : 0,
        add: addsLight(piece),
        easeOut: true,
        ...(piece.squash ? { squash: piece.squash } : {}),
      };
      if (piece.at === "path") {
        const span = (share: number): number => Math.max(share * far, piece.minSpan ?? 0);
        specs.push({
          ...base,
          at: { x: plan.from.x + dx / 2, y: plan.from.y + dy / 2 },
          size0: span(piece.size[0]),
          size1: span(piece.size[1]),
          rotation: angle,
        });
      } else if (piece.at === "trail") {
        const fan = (copy - (copies - 1) / 2) * radians(18) + (noise(plan.seed, copy + 3) - 0.5) * radians(10);
        const heading = angle + radians(piece.aim ?? 0) + fan;
        const push = piece.push ?? 16;
        const to = { x: plan.to.x + Math.cos(heading) * push, y: plan.to.y + Math.sin(heading) * push * 0.5 };
        specs.push({
          ...base,
          at: plan.to,
          size0: piece.size[0] * grow,
          size1: piece.size[1] * grow,
          // The flight turns it along its way (`to`).
          rotation: 0,
          to: () => to,
          arc: 0,
        });
      } else {
        const scale = grow * (piece.shrinks ? shrink : 1);
        specs.push({
          ...base,
          at: piece.at === "leave" ? plan.from : plan.to,
          size0: piece.size[0] * scale,
          size1: piece.size[1] * scale,
          rotation: angle + (noise(plan.seed, copy + 7) - 0.5) * 0.6,
          spin: piece.spin ? radians(piece.spin) / life : 0,
        });
      }
    }
  }
  return specs;
};

/** Teratorn's jumps in one fight. */
export const playTeratorn = (kit: RicochetKit, context: LabFxContext): LabFxPlayer => {
  /** Each fireball's last jump this tick: where and when it lands, for the next. */
  const chains = new Map<number, { tick: number; toBuildingId: number; landsAt: number; jump: number }>();
  let recent: { x: number; y: number; until: number }[] = [];
  return {
    event(event) {
      if (event.kind !== "bounce") return false;
      const host = context.host;
      const striker = host.creep(event.creepId);
      if (striker && striker.monsterId !== TERATORN_ID) return false;
      const rank = Math.max(1, striker?.rank ?? 1);
      const from = host.building(event.fromBuildingId)?.at ?? host.ground(event.fromIx, event.fromIy);
      const to = host.building(event.toBuildingId)?.at ?? host.ground(event.toIx, event.toIy);
      // The same clock as the real fireball (`AttackBattleLayer.onBounce`).
      const last = chains.get(event.creepId);
      const chained = last && last.tick === event.tick && last.toBuildingId === event.fromBuildingId;
      const leaves = chained ? last.landsAt - event.tick : PROJECTILE_TICKS;
      const flight = jumpTicks(from, to);
      const jump = chained ? last.jump + 1 : 0;
      chains.set(event.creepId, { tick: event.tick, toBuildingId: event.toBuildingId, landsAt: event.tick + leaves + flight, jump });
      if (chains.size > 64) for (const [id, one] of chains) if (one.tick < event.tick - 400) chains.delete(id);
      recent = recent.filter((one) => one.until > event.tick);
      const near = BOUNCE_RADIUS ** 2;
      const crowd = recent.filter((one) => (one.x - to.x) ** 2 + ((one.y - to.y) * 2) ** 2 < near).length;
      recent.push({ x: to.x, y: to.y, until: event.tick + leaves + flight + 16 });
      const specs = planJump(kit, {
        from,
        to,
        jump,
        leaves,
        flight,
        rank,
        classic: context.classic,
        low: context.low,
        seed: event.tick * 31 + event.creepId * 7 + jump,
        crowd,
      });
      for (const spec of specs) context.emit(event.tick, spec);
      context.record({ move: TERATORN_ID, rank, hits: jump + 1, strikes: 1, placed: 1, creeps: 0, pieces: specs.length });
      // Add-only: the real fireball and its numbers stay.
      return false;
    },
    clear() {
      chains.clear();
      recent = [];
    },
  };
};

export const LAB_FX = defineLabFx<RicochetKit>({
  id: TERATORN_ID,
  monster: "Teratorn",
  name: "Ricochet",
  kits: { b: TERATORN_B },
  play: playTeratorn,
});
