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
  /**
   * Px on screen it never draws smaller than, whatever the zoom (`floor / zoom` in the yard):
   * path: its height (the ribbon's thickness); else its last width. Off beside another Teratorn's jump.
   */
  readonly floor?: number;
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
    // Never thinner on screen than `floor` px (sprite height) at 100%, so each jump reads; at 200% it is its own size.
    // neon's last round: floors 200/165 -> 250/205 and life 600 -> 680 ms (its full hold ~50 ms longer), so the bounces link up.
    { cell: "ribbon", light: true, tint: "ink", blend: "normal", alpha: 1, from: 1, low: true, at: "path", size: [0.98, 1.1], minSpan: 52, squash: 3.3, floor: 250, delay: 0, life: 680, fadeIn: 30, hold: 0.6 },
    { cell: "ribbon", light: true, tint: "core", blend: "normal", alpha: 1, from: 1, low: true, at: "path", size: [0.9, 1], minSpan: 48, squash: 2.8, floor: 205, delay: 0, life: 680, fadeIn: 30, hold: 0.6 },
    // The kick where it leaves.
    { cell: "star", light: true, tint: "ink", blend: "normal", alpha: 1, from: 1, low: false, at: "leave", size: [40, 54], squash: 1.04, floor: 66, delay: 0, life: 440, hold: 0.4 },
    { cell: "star", light: true, tint: "core", blend: "normal", alpha: 1, from: 1, low: false, at: "leave", size: [35, 44], floor: 54, delay: 0, life: 440, hold: 0.4 },
    // The landing, a little smaller each jump.
    { cell: "star", light: true, tint: "ink", blend: "normal", alpha: 1, from: 1, low: true, at: "land", size: [56, 76], squash: 1.04, floor: 92, delay: 0, life: 480, hold: 0.4, shrinks: true },
    { cell: "star", light: true, tint: "core", blend: "normal", alpha: 1, from: 1, low: true, at: "land", size: [50, 62], floor: 76, delay: 0, life: 480, hold: 0.4, shrinks: true },
    // An ember lance shooting on past each landing (level 2).
    { cell: "lance", light: true, tint: "ink", blend: "normal", alpha: 1, from: 2, low: false, crowd: 1, at: "trail", size: [48, 50], squash: 1.4, floor: 60, delay: 10, life: 300, hold: 0.45, aim: 0, push: 70 },
    { cell: "lance", light: true, tint: "main", blend: "normal", alpha: 1, from: 2, low: false, crowd: 1, at: "trail", size: [44, 46], squash: 1.15, floor: 55, delay: 10, life: 300, hold: 0.45, aim: 0, push: 70 },
    // The crest-blue glint just past each landing (level 3).
    { cell: "glint", light: true, tint: "ink", blend: "normal", alpha: 1, from: 3, low: false, crowd: 1, at: "trail", size: [60, 68], squash: 1.06, floor: 84, delay: 20, life: 440, hold: 0.4, aim: 0, push: 16 },
    { cell: "glint", light: true, tint: "accent", blend: "normal", alpha: 1, from: 3, low: false, crowd: 1, at: "trail", size: [52, 58], floor: 72, delay: 20, life: 440, hold: 0.4, aim: 0, push: 16 },
  ],
  modern: { main: [0xffe9a0, 0xffb020], core: [0xffd27a, 0xff9a24], ink: [0x3d2200, 0x6a3e04], accent: [0x38d4ff, 0x14addf], hit: 0xffd24a },
  classic: { main: [0xe3d4a0, 0xc29a48], core: [0xe6c48c, 0xcf9450], ink: [0x422a0d, 0x5e3e18], accent: [0x5faac2, 0x498fa6], hit: 0xc9a85a },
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
  /** The camera's zoom (1 at 100%), for the size floors. */
  readonly zoom?: number;
}

/** Other Teratorns' jumps round one from which it draws only its light set, without size floors. */
export const CROWD_LOW = 2;
/** In such a crowd: the share of each piece's life and strength kept. */
export const CROWD_LIFE = 0.65;
export const CROWD_PEAK = 0.85;

/** The pieces of one jump at this rank, quality, look and crowd. */
export const jumpPieces = (kit: RicochetKit, rank: number, low: boolean, classic = false, crowd = 0): { piece: RicochetPiece; copies: number }[] => {
  const damp = crowdDamping(crowd);
  // Thicker strokes than the other area moves: the light set from 2 jumps round it, not 3, so a crowd stays as light as today.
  const lowSet = low || damp.low || crowd >= CROWD_LOW;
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
  const zoom = Math.max(0.1, plan.zoom ?? 1);
  /** The share to grow a piece by so its `size` reaches its floor on screen: only for a fireball alone, not beside another. */
  const lift = (piece: RicochetPiece, size: number): number => (piece.floor && crowd === 0 ? Math.max(1, piece.floor / zoom / Math.max(1, size)) : 1);
  const specs: AbilityBitSpec[] = [];
  for (const { piece, copies } of jumpPieces(kit, plan.rank, plan.low, plan.classic, crowd)) {
    // A ribbon is there while the fireball flies it, and a little after.
    // In a crowd (the light set) each piece is quicker and a little fainter, so many fireballs stay as light as today.
    const own = crowd >= CROWD_LOW ? Math.round(ticks(piece.life) * CROWD_LIFE) : ticks(piece.life);
    const life = piece.at === "path" ? Math.max(own, plan.flight + 6) : own;
    const start = piece.at === "leave" || piece.at === "path" ? plan.leaves : plan.leaves + plan.flight;
    const peak = RANK_ALPHA[index] * (piece.alpha ?? 1) * damp.peak * (crowd >= CROWD_LOW ? CROWD_PEAK : 1);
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
        // The floor thickens the ribbon (its height), never lengthens it past the jump.
        const squash = (piece.squash ?? 1) * lift(piece, span(piece.size[1]) * (piece.squash ?? 1));
        specs.push({
          ...base,
          squash,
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
        // Floored before the level's growth, so it still grows 1 -> 2 -> 3 at any zoom.
        const up = lift(piece, piece.size[1]);
        specs.push({
          ...base,
          at: plan.to,
          size0: piece.size[0] * grow * up,
          size1: piece.size[1] * grow * up,
          // The flight turns it along its way (`to`).
          rotation: 0,
          to: () => to,
          arc: 0,
        });
      } else {
        // Floored before the level's growth and the jump's shrink, so it still grows with the level and halves with the damage.
        const scale = lift(piece, piece.size[1]) * grow * (piece.shrinks ? shrink : 1);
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
  /** Jumps still showing: where they land, until when, and whose fireball. */
  let recent: { x: number; y: number; until: number; creepId: number }[] = [];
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
      // Other Teratorns' fireballs landing round it (its own earlier jumps are one chain, not a crowd).
      const crowd = new Set(recent.filter((one) => one.creepId !== event.creepId && (one.x - to.x) ** 2 + ((one.y - to.y) * 2) ** 2 < near).map((one) => one.creepId)).size;
      recent.push({ x: to.x, y: to.y, until: event.tick + leaves + flight + 16, creepId: event.creepId });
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
        zoom: host.zoom?.() ?? 1,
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
