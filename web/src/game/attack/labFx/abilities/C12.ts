import { DAVE_ID } from "@/game/combat/rules";
import type { Point } from "@/game/yard/YardGrid";
import type { AbilityBitSpec } from "../../abilityBits";
import { PROJECTILE_TICKS } from "../../creepFx";
import { BODY_HEIGHT, aimLift } from "../../towerFx";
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
 * C12 D.A.V.E., "Rockets": a ranked D.A.V.E. fires from 140, 180 or 220 px
 * and can hit flyers (`specialMoves.ts`); without a rank it has no range.
 * Each volley is a `hit` marked `ranged`, and the screen flies today's twin
 * rockets with their smoke and pop (a real Flash effect, `creeps/DAVE.as`),
 * which stays. Drawn, adding to it: a backblast at D.A.V.E. as it fires,
 * pointing down the shot, and a warhead cross where the rockets land, on the
 * rockets' own clock (`PROJECTILE_TICKS`); from level 2 a shrapnel arc
 * thrown off the impact, away from D.A.V.E.; at level 3 two brass sparks.
 * The rockets stay the hero: a compact kit. Several D.A.V.E.s firing
 * together keep only the cross, and one backblast among D.A.V.E.s side by
 * side. After neon's footage round: a smaller, quicker backblast, a bigger
 * cross over a heavier ink (Classic #182436), the arc and sparks in brass,
 * and a warm brass bloom under the cross (soft light in Modern, paint in
 * Classic).
 *
 * Colours: Steel Indigo and Brass (neon's plan). Pieces: sol's backblast
 * (job 2 take A), cross (job 1 take A) and spark (job 1 take A, laid flat and
 * stretched into a streak, neon's tuning), and the shared shock-arc.
 */

export interface VolleyPiece extends LabFxPaint {
  /** `muzzle`: at D.A.V.E., facing down the shot. `impact`: where the rockets land. `spray`: flung on from the impact. */
  readonly at: "muzzle" | "impact" | "spray";
  /** Width at birth and death, px, grown with the Lab level. */
  readonly size: readonly [number, number];
  readonly squash?: number;
  /** Ms after it fires (`impact` and `spray`: after the rockets land). */
  readonly delay: number;
  readonly life: number;
  readonly hold?: number;
  /** Degrees off the shot's heading (an arc's convex side faces on, away from D.A.V.E.: 90). */
  readonly aim?: number;
  /** Degrees its turn wanders either way, so twin hits never stamp the same. */
  readonly jitter?: number;
  readonly spin?: number;
  /** spray: px it flies on; muzzle: px down the shot it sits. */
  readonly push?: number;
  /** spray: degrees it is turned from its flight (an arc's convex side first: 90). */
  readonly turn?: number;
  readonly copies?: number;
  /** Px on screen its last width never draws under, whatever the zoom (`floor / zoom` in the yard), before the level's growth. */
  readonly floor?: number;
  /** The most other volleys round it it still shows with (always when absent). */
  readonly crowd?: number;
}

export interface VolleyKit {
  readonly sheet: LabFxSheet;
  readonly pieces: readonly VolleyPiece[];
  readonly modern: LabFxPalette;
  readonly classic: LabFxPalette;
}

export const DAVE_B: VolleyKit = {
  sheet: {
    cells: ["blast", "cross", "arc", "spark"],
    columns: 4,
    oneLook: true,
    reach: { blast: 1.011, cross: 0.911, arc: 1.052, spark: 0.912 },
  },
  pieces: [
    // The backblast as it fires: small and quick, a little down the shot, so a row of D.A.V.E.s stays readable.
    { cell: "blast", light: true, tint: "ink", blend: "normal", alpha: 1, from: 1, low: false, crowd: 2, at: "muzzle", size: [24, 28], squash: 1.12, delay: 0, life: 100, hold: 0.5, aim: 0, push: 14 },
    { cell: "blast", light: true, tint: "accent", blend: "normal", alpha: 0.9, from: 1, low: false, crowd: 2, at: "muzzle", size: [22, 25], delay: 0, life: 100, hold: 0.5, aim: 0, push: 14 },
    // A warm brass bloom under the cross where the rockets land: soft light in Modern, a brass core in Classic.
    { cell: "cross", look: "modern", light: true, tint: "accent", alpha: 0.3, from: 1, low: false, crowd: 1, at: "impact", size: [36, 40], delay: 0, life: 120, hold: 0.3, jitter: 25 },
    { cell: "cross", look: "classic", light: true, tint: "accent", blend: "normal", alpha: 0.95, from: 1, low: false, crowd: 1, at: "impact", size: [15, 17], delay: 0, life: 110, hold: 0.4, jitter: 25 },
    // The warhead cross, over a heavy ink nearly a third bigger, so it holds on a busy roof (Classic's above all).
    { cell: "cross", light: true, tint: "ink", blend: "normal", alpha: 1, from: 1, low: true, at: "impact", size: [56, 64], squash: 1.06, floor: 74, delay: 0, life: 200, hold: 0.6, jitter: 25 },
    { cell: "cross", light: true, tint: "core", blend: "normal", alpha: 1, from: 1, low: true, at: "impact", size: [44, 50], floor: 58, delay: 0, life: 200, hold: 0.6, jitter: 25 },
    // The shrapnel arc thrown off the impact, away from D.A.V.E., convex side first (level 2), over the same heavy ink.
    { cell: "arc", light: true, tint: "ink", blend: "normal", alpha: 1, from: 2, low: false, crowd: 2, at: "spray", size: [64, 69], squash: 1.12, floor: 82, delay: 0, life: 190, hold: 0.5, aim: 0, turn: 90, push: 42 },
    { cell: "arc", light: true, tint: "accent", blend: "normal", alpha: 1, from: 2, low: false, crowd: 2, at: "spray", size: [50, 54], floor: 64, delay: 0, life: 190, hold: 0.5, aim: 0, turn: 90, push: 42 },
    // Brass sparks flung off the impact (level 3), flattened into streaks.
    { cell: "spark", light: true, tint: "accent", blend: "normal", alpha: 1, from: 3, low: false, crowd: 2, at: "spray", copies: 2, size: [26, 28], squash: 0.4, delay: 10, life: 180, hold: 0.17, aim: 0, push: 52 },
  ],
  modern: { main: [0xd8e8ff, 0x6f9fe0], core: [0xeaf3ff, 0xb8d4f5], ink: [0x162640, 0x284470], accent: [0xffaa33, 0xe67e17], hit: 0x9ec4f0 },
  classic: { main: [0xc2cfdf, 0x7d93b0], core: [0xcdd9e8, 0xafc2d9], ink: [0x182436, 0x2a3c58], accent: [0xc78e42, 0xab722b], hit: 0x7d93b0 },
};

export interface VolleyPlan {
  /** Where the rockets leave D.A.V.E. and where they land, world px (on screen). */
  readonly from: Point;
  readonly to: Point;
  readonly rank: number;
  readonly classic: boolean;
  readonly low: boolean;
  readonly seed: number;
  readonly crowd?: number;
  /** The camera's zoom (1 at 100%), for the size floors. */
  readonly zoom?: number;
}

/** The pieces of one volley at this rank, quality, look and crowd. */
export const volleyPieces = (kit: VolleyKit, rank: number, low: boolean, classic = false, crowd = 0): { piece: VolleyPiece; copies: number }[] => {
  const damp = crowdDamping(crowd);
  const lowSet = low || damp.low;
  return kit.pieces
    .filter((piece) => piece.from <= rank && (!lowSet || piece.low) && inLook(piece, classic) && (piece.crowd === undefined || crowd <= piece.crowd))
    .map((piece) => ({ piece, copies: lowSet || damp.single ? 1 : (piece.copies ?? 1) }));
};

/** One volley's pieces, timed to the real rockets. */
export const planVolley = (kit: VolleyKit, plan: VolleyPlan): AbilityBitSpec[] => {
  const index = rankIndex(plan.rank);
  const grow = RANK_SIZE[index];
  const palette = plan.classic ? kit.classic : kit.modern;
  const damp = crowdDamping(plan.crowd ?? 0);
  const angle = Math.atan2(plan.to.y - plan.from.y, plan.to.x - plan.from.x);
  const zoom = Math.max(0.1, plan.zoom ?? 1);
  const specs: AbilityBitSpec[] = [];
  for (const { piece, copies } of volleyPieces(kit, plan.rank, plan.low, plan.classic, plan.crowd ?? 0)) {
    const life = ticks(piece.life);
    // The rockets land PROJECTILE_TICKS after the shot.
    const start = piece.at === "muzzle" ? 0 : PROJECTILE_TICKS;
    // Floored before the level's growth, so it still grows 1 -> 2 -> 3 and is its own size at 200%.
    const lift = piece.floor ? Math.max(1, piece.floor / zoom / piece.size[1]) : 1;
    for (let copy = 0; copy < copies; copy += 1) {
      const wander = piece.jitter ? (noise(plan.seed, copy + 1) * 2 - 1) * radians(piece.jitter) : 0;
      const base = {
        cell: piece.cell,
        delay: Math.max(0, start + ticks(piece.delay) - 1),
        life,
        size0: piece.size[0] * lift * grow,
        size1: piece.size[1] * lift * grow,
        peak: RANK_ALPHA[index] * (piece.alpha ?? 1) * damp.peak,
        colours: coloursOf(piece, palette),
        hold: piece.hold ?? 0.4,
        add: addsLight(piece),
        easeOut: true,
        ...(piece.squash ? { squash: piece.squash } : {}),
      };
      if (piece.at === "spray") {
        const fan = (copy - (copies - 1) / 2) * radians(60) + (noise(plan.seed, copy + 9) - 0.5) * radians(16);
        const heading = angle + radians(piece.aim ?? 0) + fan;
        const push = piece.push ?? 18;
        const to = { x: plan.to.x + Math.cos(heading) * push, y: plan.to.y + Math.sin(heading) * push * 0.5 };
        // The flight turns it along its way (`to`).
        specs.push({ ...base, at: plan.to, rotation: radians(piece.turn ?? 0), to: () => to, arc: 0 });
      } else {
        specs.push({
          ...base,
          at:
            piece.at === "muzzle"
              ? { x: plan.from.x + Math.cos(angle) * (piece.push ?? 0), y: plan.from.y + Math.sin(angle) * (piece.push ?? 0) }
              : plan.to,
          rotation: angle + radians(piece.aim ?? 0) + wander,
          spin: piece.spin ? radians(piece.spin) / life : 0,
        });
      }
    }
  }
  return specs;
};

/** D.A.V.E.'s volleys in one fight. */
export const playDave = (kit: VolleyKit, context: LabFxContext): LabFxPlayer => {
  let recent: { x: number; y: number; until: number }[] = [];
  /** Backblasts lately, so a row of D.A.V.E.s firing together shows one, not a wall of them. */
  let blasts: { x: number; y: number; until: number }[] = [];
  return {
    event(event) {
      if (event.kind !== "hit" || !event.ranged) return false;
      const host = context.host;
      const striker = host.creep(event.creepId);
      if (!striker || striker.monsterId !== DAVE_ID || striker.rank < 1) return false;
      // Where today's rockets leave and land (`AttackBattleLayer.onHit`).
      const from = { x: striker.at.x, y: striker.at.y - BODY_HEIGHT };
      let to: Point | null = null;
      if (event.buildingId >= 0) to = host.building(event.buildingId)?.at ?? null;
      else if (event.creepTargetId >= 0) {
        const quarry = host.creep(event.creepTargetId);
        if (quarry) to = { x: quarry.at.x, y: quarry.at.y - aimLift(quarry.snapshot) };
      }
      to ??= host.ground(event.targetIx, event.targetIy);
      recent = recent.filter((one) => one.until > event.tick);
      const crowd = recent.filter((one) => Math.hypot(one.x - to.x, (one.y - to.y) * 2) < 80).length;
      recent.push({ x: to.x, y: to.y, until: event.tick + PROJECTILE_TICKS + 16 });
      blasts = blasts.filter((one) => one.until > event.tick);
      const quiet = blasts.some((one) => Math.hypot(one.x - from.x, one.y - from.y) < 56);
      if (!quiet) blasts.push({ x: from.x, y: from.y, until: event.tick + ticks(120) });
      const all = planVolley(kit, {
        from,
        to,
        rank: striker.rank,
        classic: context.classic,
        low: context.low,
        seed: event.tick * 31 + event.creepId,
        crowd,
        zoom: host.zoom?.() ?? 1,
      });
      const specs = quiet ? all.filter((spec) => spec.cell !== "blast") : all;
      for (const spec of specs) context.emit(event.tick, spec);
      context.record({ move: DAVE_ID, rank: striker.rank, hits: 1, strikes: 1, placed: 1, creeps: event.creepTargetId >= 0 ? 1 : 0, pieces: specs.length });
      // Add-only: the rockets, their smoke and pop, and the numbers stay.
      return false;
    },
    clear() {
      recent = [];
      blasts = [];
    },
  };
};

export const LAB_FX = defineLabFx<VolleyKit>({
  id: DAVE_ID,
  monster: "D.A.V.E.",
  name: "Rockets",
  kits: { b: DAVE_B },
  play: playDave,
});
