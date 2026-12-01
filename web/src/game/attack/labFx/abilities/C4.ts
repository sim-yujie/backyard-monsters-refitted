import { FINK_ID } from "@/game/combat/rules";
import type { Point } from "@/game/yard/YardGrid";
import type { AbilityBitSpec } from "../../abilityBits";
import {
  CLASSIC_LIGHT,
  GROUND_SQUASH,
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
  withinReach,
  type LabFxPaint,
  type LabFxPalette,
  type LabFxPlayer,
  type LabFxContext,
  type LabFxSheet,
} from "../kit";
import { FINK_A, FINK_C } from "./pilotTakes";

/**
 * C4 Fink, "Claws" (Extra Target(s)): each swing also hurts 1, 2 or 3 more
 * monsters or buildings within his 60 px reach (`specialMoves.ts`). The
 * engine sends the hit, the `hurt`s its splash dealt, then
 * `splash{moveId C4, radius, hits}`. Drawn: a barbed whip from Fink to each
 * extra target really hit, a fang snap on it, needle sparks from level 2 and
 * a second spray at level 3; the targets flash softly (Modern). Monsters by
 * their own hurts; buildings (no event each) the nearest standing ones in
 * reach, so the count is always the engine's and the places a close guess.
 */

/** One piece of Fink's strike, thrown on each extra target. */
export interface FinkPiece extends LabFxPaint {
  /** Degrees its aim may wander either way, so repeated strikes never stamp the same. */
  readonly jitter?: number;
  /** Where it starts: on the target, half way from Fink, or at Fink (flying to the target). */
  readonly at: "target" | "mid" | "from";
  /** Width at birth and at death, px; with `span`, shares of the distance Fink-target. */
  readonly size: readonly [number, number];
  /** Sized to the distance Fink-target (a whip or streak between them). */
  readonly span?: boolean;
  /** With `span`: never drawn shorter than this, px, so a close target's whip still reads as a lash. */
  readonly minSpan?: number;
  /** Height over width. */
  readonly squash?: number;
  readonly delay: number;
  readonly life: number;
  readonly fadeIn?: number;
  /** Share of its life it holds full before fading. */
  readonly hold?: number;
  /** Turned along the line from Fink to the target, plus this many degrees. */
  readonly aim?: number;
  /** Degrees it turns over its life. */
  readonly spin?: number;
  /** Px it flies on away from Fink over its life (a splat thrown off the target). */
  readonly push?: number;
  /** Flies from where it starts to the target over its life. */
  readonly toTarget?: boolean;
  /** Px high the flight arcs. */
  readonly arc?: number;
}

export interface FinkKit {
  readonly sheet: LabFxSheet;
  readonly pieces: readonly FinkPiece[];
  readonly modern: LabFxPalette;
  readonly classic: LabFxPalette;
}

/**
 * Take B, "Vicious Kinetic", tuned (owner's pick, 1 Dec 2026): every pale
 * stroke over a dark ink copy of itself, Modern alone adding a soft glow;
 * Classic the same paint in dusty colours, at full strength. The whip on top
 * of the needles; a teal spray joins the pink needles at level 2.
 *
 * The bolder whip (owner, 1 Dec: "repaint Fink's whip bolder"): sol's take 1a
 * (`art-samples/labfx/b/C4/whip-1`), an S-curved lash with a thick spine and
 * hooked barbs, neon's pick; laid on taller (0.88 of its share, from 0.7) over
 * a heavier ink copy (about 1.18x as tall, full strength), never shorter than
 * 56 px however close the target, held full for 145 ms then gone in 85 ms;
 * the fang snap under it 17% smaller (neon's round on the in-game footage).
 */
export const FINK_B: FinkKit = {
  sheet: {
    cells: ["whip", "fang", "needles"],
    columns: 3,
    oneLook: true,
    reach: { whip: 0.924, fang: 1.189, needles: 0.982 },
  },
  pieces: [
    // The fang snap on the target, then the needles (from level 2), then the whip on top of them.
    { cell: "fang", light: true, tint: "ink", blend: "normal", alpha: 0.8, from: 1, low: true, at: "target", size: [25, 43], delay: 20, life: 230, hold: 0.4, aim: 0 },
    { cell: "fang", light: true, tint: "core", blend: "normal", alpha: 0.95, from: 1, low: true, at: "target", size: [22, 38], delay: 20, life: 230, hold: 0.4, aim: 0 },
    { cell: "fang", look: "modern", light: true, tint: "main", alpha: 0.4, from: 1, low: false, at: "target", size: [22, 38], delay: 20, life: 180, hold: 0.3, aim: 0 },
    { cell: "needles", light: true, tint: "ink", blend: "normal", alpha: 0.8, from: 2, low: false, at: "target", size: [26, 40], delay: 30, life: 200, hold: 0.35, aim: 0, push: 14 },
    { cell: "needles", light: true, tint: "accent", blend: "normal", alpha: 0.95, from: 2, low: false, at: "target", size: [22, 36], delay: 30, life: 200, hold: 0.35, aim: 0, push: 14 },
    { cell: "needles", light: true, tint: "main", blend: "normal", alpha: 0.85, from: 2, low: false, at: "target", size: [24, 34], delay: 70, life: 180, hold: 0.3, aim: -30, jitter: 20, push: 10 },
    { cell: "needles", light: true, tint: "accent", blend: "normal", alpha: 0.9, from: 3, low: false, at: "target", size: [18, 30], delay: 45, life: 170, hold: 0.3, aim: 35, jitter: 20, push: 10 },
    { cell: "whip", light: true, tint: "ink", blend: "normal", alpha: 1, from: 1, low: true, at: "mid", span: true, minSpan: 62, size: [0.94, 1.1], squash: 1.04, delay: 0, life: 230, fadeIn: 20, hold: 0.63, aim: 0 },
    { cell: "whip", light: true, tint: "core", blend: "normal", alpha: 1, from: 1, low: true, at: "mid", span: true, minSpan: 56, size: [0.85, 1], squash: 0.88, delay: 0, life: 230, fadeIn: 20, hold: 0.63, aim: 0 },
    { cell: "whip", look: "modern", light: true, tint: "main", alpha: 0.45, from: 1, low: false, at: "mid", span: true, minSpan: 56, size: [0.85, 1], squash: 0.88, delay: 0, life: 180, fadeIn: 20, hold: 0.45, aim: 0 },
  ],
  modern: { main: [0xe9fffb, 0x1cf2d8], core: [0xcffafe, 0x8ff5ea], ink: [0x063c44, 0x0a6670], accent: [0xff8ec4, 0xff77b7], hit: 0x30f0d8 },
  classic: { main: [0xb4e4dc, 0x5ea89e], core: [0xb8ece6, 0x9ee6df], ink: [0x134e4a, 0x1d6660], accent: [0xe07aa0, 0xd95b8a], hit: 0x5da69b },
};

export interface FinkPlan {
  /** Fink's feet, world px. */
  readonly from: Point;
  /** Each extra target really hit, world px; one strike each. */
  readonly targets: readonly Point[];
  readonly rank: number;
  readonly reach: number;
  readonly classic: boolean;
  readonly low: boolean;
  readonly seed: number;
}

/** The pieces of Fink's strike at this rank and quality. */
export const finkPieces = (kit: FinkKit, rank: number, low: boolean, classic = false): readonly FinkPiece[] =>
  kit.pieces.filter((piece) => piece.from <= rank && (!low || piece.low) && inLook(piece, classic));

/** Fink's strike: every piece on every extra target, as specs for the pieces. */
export const planFink = (kit: FinkKit, plan: FinkPlan): AbilityBitSpec[] => {
  const index = rankIndex(plan.rank);
  const grow = RANK_SIZE[index];
  const palette = plan.classic ? kit.classic : kit.modern;
  const pieces = finkPieces(kit, plan.rank, plan.low, plan.classic);
  const specs: AbilityBitSpec[] = [];
  plan.targets.forEach((raw, number) => {
    const target = withinReach(plan.from, raw, plan.reach);
    const dx = target.x - plan.from.x;
    const dy = target.y - plan.from.y;
    const far = Math.max(1, Math.hypot(dx, dy));
    const angle = Math.atan2(dy, dx);
    // The strikes land one after the other, a few ticks apart, as a chain.
    const stagger = number * 2;
    for (const piece of pieces) {
      const spanned = (share: number): number => Math.max(share * far, piece.minSpan ?? 0);
      const size0 = piece.span ? spanned(piece.size[0]) : piece.size[0] * grow;
      const size1 = piece.span ? spanned(piece.size[1]) : piece.size[1] * grow;
      const start =
        piece.at === "target"
          ? target
          : piece.at === "mid"
            ? { x: plan.from.x + dx / 2, y: plan.from.y + dy / 2 }
            : plan.from;
      const life = ticks(piece.life);
      // Thrown on off the target, but never past the reach.
      const pushed = piece.push
        ? withinReach(plan.from, { x: target.x + (dx / far) * piece.push, y: target.y + (dy / far) * piece.push }, plan.reach)
        : null;
      const to = piece.toTarget ? target : pushed;
      const wobble = (noise(plan.seed + number, specs.length) - 0.5) * 0.5;
      const wander = piece.jitter ? (noise(plan.seed + number, specs.length + 11) * 2 - 1) * radians(piece.jitter) : 0;
      specs.push({
        cell: piece.cell,
        at: start,
        delay: ticks(piece.delay) - 1 + stagger,
        life,
        size0,
        size1,
        ...(piece.squash ? { squash: piece.squash } : {}),
        fadeIn: piece.fadeIn ? ticks(piece.fadeIn) : 0,
        hold: piece.hold ?? 0.4,
        peak: RANK_ALPHA[index] * (piece.alpha ?? 1) * (plan.classic && addsLight(piece) ? CLASSIC_LIGHT : 1),
        colours: coloursOf(piece, palette),
        rotation: piece.aim !== undefined ? angle + radians(piece.aim) + wander : wobble * Math.PI,
        spin: piece.spin ? radians(piece.spin) / life : 0,
        easeOut: true,
        add: addsLight(piece),
        ...(to ? { to: () => to, arc: piece.arc ?? 0 } : {}),
      });
    }
  });
  return specs;
};

/** Fink's strikes in one fight. */
export const playFink = (kit: FinkKit, context: LabFxContext): LabFxPlayer => ({
  event(event) {
    if (event.kind !== "splash" || event.moveId !== FINK_ID) return false;
    const host = context.host;
    const striker = host.creep(event.creepId);
    const feet = striker?.at ?? host.ground(event.ix, event.iy);
    const friendly = striker?.friendly ?? false;
    const rank = Math.max(1, striker?.rank ?? 1);
    const { hurts, building } = context.splashHurts(event);
    const seed = event.tick * 31 + event.creepId;
    const targets: Point[] = hurts.map((hurt) => host.creepAt(hurt.creepId) ?? host.ground(hurt.ix, hurt.iy));
    const owed = event.hits - targets.length;
    const struck: number[] = [];
    // A defender's splash never reaches a building (`engine.ts` `splashTargets`).
    if (owed > 0 && !friendly) {
      for (const near of host.buildingsNear(feet, event.radius, building)) {
        if (struck.length >= owed) break;
        struck.push(near.id);
        targets.push(near.at);
      }
    }
    // Whatever the screen cannot place still gets its strike, inside the reach.
    const placed = targets.length;
    while (targets.length < event.hits) {
      const angle = noise(seed, targets.length) * Math.PI * 2;
      targets.push({
        x: feet.x + Math.cos(angle) * event.radius * 0.6,
        y: feet.y + Math.sin(angle) * event.radius * 0.6 * GROUND_SQUASH,
      });
    }
    const specs = planFink(kit, {
      from: feet,
      targets,
      rank,
      reach: event.radius,
      classic: context.classic,
      low: context.low,
      seed,
    });
    for (const spec of specs) context.emit(event.tick, spec);
    for (const hurt of hurts) context.flashCreep(hurt.creepId, event.tick, kit.modern.hit);
    for (const id of struck) context.flashBuilding(id, event.tick);
    context.record({ move: FINK_ID, rank, hits: event.hits, strikes: targets.length, placed, creeps: hurts.length, pieces: specs.length });
    return true;
  },
});

export const LAB_FX = defineLabFx<FinkKit>({
  id: FINK_ID,
  monster: "Fink",
  name: "Claws",
  kits: { b: FINK_B, a: FINK_A, c: FINK_C },
  play: playFink,
});
