import type { Point } from "@/game/yard/YardGrid";
import type { AbilityBitSpec } from "../abilityBits";
import {
  CLASSIC_LIGHT,
  GROUND_SQUASH,
  RANK_ALPHA,
  RANK_SIZE,
  addsLight,
  coloursOf,
  inLook,
  noise,
  radians,
  rankIndex,
  ticks,
  type LabFxPaint,
  type LabFxPalette,
  type LabFxSheet,
} from "./kit";

/**
 * A short painted burst at one moment (take B's "instants": crits, thorns,
 * dodges, blinks; `docs/labfx-style-b.md`), shared by batch 3's abilities.
 * Every piece sits on the struck point, at the striker or half way, turned
 * along the line from one to the other, and may fly on, fan out in copies or
 * stretch between the two. Drawing only.
 */

/** One piece of a burst. */
export interface BurstPiece extends LabFxPaint {
  /** Where it starts: on the struck point, at the striker, or half way between. */
  readonly at: "hit" | "from" | "mid";
  /** Px along and across the aim from there (across: to the aim's right on screen). */
  readonly offset?: readonly [number, number];
  /** Width at birth and at death, px (grown with the rank); with `span`, shares of the distance striker-hit. */
  readonly size: readonly [number, number];
  /** Sized to the distance striker-hit (a streak between them), never grown with the rank. */
  readonly span?: boolean;
  /** With `span`: never drawn shorter, or longer, than this, px. */
  readonly minSpan?: number;
  readonly maxSpan?: number;
  /** Height over width. */
  readonly squash?: number;
  /** Ms, at 1x. */
  readonly delay: number;
  readonly life: number;
  readonly fadeIn?: number;
  /** Share of its life it holds full before fading. */
  readonly hold?: number;
  /** Turned along the aim plus this many degrees; none: `turn`, or a steady random turn. */
  readonly aim?: number;
  /** With no `aim`: turned this many degrees on screen, whatever the aim (a mark that stays upright). */
  readonly turn?: number;
  /** Degrees its aim may wander either way, so repeats never stamp the same. */
  readonly jitter?: number;
  /** Its aim mirrored at random (a slash from either side). */
  readonly mirror?: boolean;
  /** Degrees it turns over its life. */
  readonly spin?: number;
  /** Px it flies on over its life, the way it faces. */
  readonly push?: number;
  /** Px it drifts over its life along and across the aim (whichever way it faces), in place of `push`. */
  readonly drift?: readonly [number, number];
  /** Flies from where it starts to the struck point over its life (at most `maxSpan` px when set), the way it faces. */
  readonly fly?: boolean;
  /** Copies, fanned `spread` degrees apart round its aim. */
  readonly copies?: number;
  readonly spread?: number;
  /** Px over the ground. */
  readonly lift?: number;
  /** The most other bursts close by it still shows with (always when absent): added light drops out of a crowd first. */
  readonly crowd?: number;
  /** The share of its strength it keeps once two or more other bursts are close by. */
  readonly thin?: number;
  /** The last Lab level it shows at (every level from `from` when absent). */
  readonly upTo?: 1 | 2 | 3;
  /** Laid in the ground's plane (squashed 2:1 as the yard is). */
  readonly flat?: boolean;
  /** Under the creeps and buildings (with `flat`). */
  readonly ground?: boolean;
}

export interface BurstKit {
  readonly sheet: LabFxSheet;
  readonly pieces: readonly BurstPiece[];
  /**
   * A floor on the burst's size on screen (the lead, 1 Dec 2026: it must read
   * at 100% zoom without growing at 200%): the widest piece painted in `cell`
   * is never under `px` screen px; every piece's size, offset and flight
   * scales with it, so the burst keeps its shape.
   */
  readonly floor?: { readonly cell: string; readonly px: number };
  readonly modern: LabFxPalette;
  readonly classic: LabFxPalette;
}

export interface BurstPlan {
  /** The striker (or whatever the burst points away from), world px. */
  readonly from: Point;
  /** The struck point, world px. */
  readonly hit: Point;
  readonly rank: number;
  readonly classic: boolean;
  readonly low: boolean;
  readonly seed: number;
  /** Other bursts of the same kind close by just now: the more, the fewer and fainter the pieces. */
  readonly crowd?: number;
  /** The aim in radians, in place of the line from `from` to `hit` (when they are one point). */
  readonly angle?: number;
  /** Whether the `mirror` pieces are mirrored (at random when absent): a sidestep to the left mirrors its tilt. */
  readonly mirror?: boolean;
  /** The camera's zoom (`LabFxHost.zoom`), for the kit's `floor`; 1 when absent. */
  readonly zoom?: number;
}

/**
 * How much the burst grows so its `floor` piece is at least `floor.px` wide
 * on screen at this zoom (1 when it already is, or the kit has no floor).
 */
export const floorScale = (kit: BurstKit, pieces: readonly BurstPiece[], rank: number, zoom = 1): number => {
  if (!kit.floor) return 1;
  const grow = RANK_SIZE[rankIndex(rank)];
  const widest = Math.max(
    0,
    // The paint both looks share (not a look's own glow), so Modern and Classic grow alike.
    ...pieces
      .filter((piece) => piece.cell === kit.floor!.cell && !piece.span && piece.look === undefined)
      .map((piece) => Math.max(...piece.size) * grow),
  );
  if (widest <= 0) return 1;
  return Math.max(1, kit.floor.px / Math.max(0.1, zoom) / widest);
};

/**
 * How a burst gives way to others close by (as Bandito's whirl does, C7.ts):
 * a little fainter with each neighbour, the low set of pieces from three,
 * one copy of each from six.
 */
export const burstDamping = (crowd: number): { peak: number; low: boolean; single: boolean } => ({
  peak: Math.max(0.65, 1 / (1 + 0.2 * Math.max(0, crowd))),
  low: crowd >= 3,
  single: crowd >= 6,
});

/** The pieces of the burst at this rank, quality and look, without those a crowd drops. */
export const burstPieces = (kit: BurstKit, rank: number, low: boolean, classic = false, crowd = 0): readonly BurstPiece[] =>
  kit.pieces.filter(
    (piece) =>
      piece.from <= rank &&
      (piece.upTo === undefined || rank <= piece.upTo) &&
      (!low || piece.low) &&
      inLook(piece, classic) &&
      (piece.crowd === undefined || crowd <= piece.crowd),
  );

/** How many pieces the burst throws (copies counted). */
export const burstCount = (kit: BurstKit, rank: number, low: boolean, classic = false, crowd = 0): number => {
  const damp = burstDamping(crowd);
  return burstPieces(kit, rank, low || damp.low, classic, crowd).reduce(
    (sum, piece) => sum + (low || damp.single ? 1 : (piece.copies ?? 1)),
    0,
  );
};

/** The whole burst's length, ms at 1x: its last piece's end. */
export const burstLength = (kit: BurstKit): number => Math.max(...kit.pieces.map((piece) => piece.delay + piece.life));

/** Per-tick drag on a flying piece, so it slows as it fades. */
const DRAG = 0.15;

/** Velocity per tick that carries a piece `push` px over `life` ticks with {@link DRAG}. */
const speedFor = (push: number, life: number): number => (push * DRAG) / (1 - Math.pow(1 - DRAG, life));

/** The burst's pieces: `upright` over the creeps, `flat` laid in the ground's plane (unsquashed ground px). */
export interface BurstSpecs {
  readonly upright: AbilityBitSpec[];
  readonly flat: AbilityBitSpec[];
}

/** One burst, as specs for its pieces, in world px. */
export const planBurst = (kit: BurstKit, plan: BurstPlan): BurstSpecs => {
  const index = rankIndex(plan.rank);
  const grow = RANK_SIZE[index];
  const palette = plan.classic ? kit.classic : kit.modern;
  const crowd = plan.crowd ?? 0;
  const damp = burstDamping(crowd);
  const dx = plan.hit.x - plan.from.x;
  const dy = plan.hit.y - plan.from.y;
  const far = Math.hypot(dx, dy);
  const angle = plan.angle ?? (far > 0.5 ? Math.atan2(dy, dx) : noise(plan.seed, 3) * Math.PI * 2);
  const mirrored = plan.mirror ?? noise(plan.seed, 5) < 0.5;
  const upright: AbilityBitSpec[] = [];
  const flat: AbilityBitSpec[] = [];
  const chosen = burstPieces(kit, plan.rank, plan.low || damp.low, plan.classic, crowd);
  const scale = floorScale(kit, chosen, plan.rank, plan.zoom);
  for (const piece of chosen) {
    const copies = plan.low || damp.single ? 1 : (piece.copies ?? 1);
    const thin = piece.thin !== undefined && crowd >= 2 ? piece.thin : 1;
    const peak =
      RANK_ALPHA[index] * (piece.alpha ?? 1) * (plan.classic && addsLight(piece) ? CLASSIC_LIGHT : 1) * damp.peak * thin;
    const life = ticks(piece.life);
    const base =
      piece.at === "hit" ? plan.hit : piece.at === "from" ? plan.from : { x: plan.from.x + dx / 2, y: plan.from.y + dy / 2 };
    const spanned = (share: number): number =>
      Math.min(piece.maxSpan ?? Number.POSITIVE_INFINITY, Math.max(share * far, piece.minSpan ?? 0));
    const size0 = piece.span ? spanned(piece.size[0]) : piece.size[0] * grow * scale;
    const size1 = piece.span ? spanned(piece.size[1]) : piece.size[1] * grow * scale;
    for (let copy = 0; copy < copies; copy += 1) {
      const key = upright.length + flat.length;
      const wander = piece.jitter ? (noise(plan.seed, key + 11) * 2 - 1) * radians(piece.jitter) : 0;
      const fan = copies > 1 ? (copy - (copies - 1) / 2) * radians(piece.spread ?? 40) : 0;
      const turn = piece.aim === undefined ? null : (piece.mirror && mirrored ? -1 : 1) * radians(piece.aim);
      const facing =
        turn !== null
          ? angle + turn + fan + wander
          : piece.turn !== undefined
            ? radians(piece.turn) + fan + wander
            : noise(plan.seed, key + 17) * Math.PI * 2;
      const [along, across] = (piece.offset ?? [0, 0]).map((value) => value * scale) as [number, number];
      const side = piece.mirror && mirrored ? -across : across;
      const at = {
        x: base.x + Math.cos(angle) * along - Math.sin(angle) * side,
        y: base.y + Math.sin(angle) * along + Math.cos(angle) * side,
      };
      const flight = piece.fly
        ? Math.min(piece.maxSpan ?? Number.POSITIVE_INFINITY, Math.hypot(plan.hit.x - at.x, plan.hit.y - at.y))
        : (piece.push ?? 0) * scale;
      const speed = flight > 0 ? speedFor(flight, life) : 0;
      const drift = piece.drift
        ? {
            x: (Math.cos(angle) * piece.drift[0] - Math.sin(angle) * (piece.mirror && mirrored ? -piece.drift[1] : piece.drift[1])) * scale,
            y: (Math.sin(angle) * piece.drift[0] + Math.cos(angle) * (piece.mirror && mirrored ? -piece.drift[1] : piece.drift[1])) * scale,
          }
        : null;
      const driftSpeed = drift ? speedFor(1, life) : 0;
      const spec: AbilityBitSpec = {
        cell: piece.cell,
        at: piece.flat ? { x: at.x, y: at.y / GROUND_SQUASH } : at,
        delay: Math.max(0, ticks(piece.delay) - 1),
        life,
        size0,
        size1,
        ...(piece.squash ? { squash: piece.squash } : {}),
        ...(piece.lift ? { z: piece.lift * scale } : {}),
        fadeIn: piece.fadeIn ? ticks(piece.fadeIn) : 0,
        hold: piece.hold ?? 0.4,
        peak,
        colours: coloursOf(piece, palette),
        rotation: facing,
        spin: piece.spin ? radians(piece.spin) / life : 0,
        easeOut: true,
        add: addsLight(piece),
        ...(drift
          ? { vx: drift.x * driftSpeed, vy: drift.y * driftSpeed, drag: DRAG }
          : speed > 0
            ? { vx: Math.cos(facing) * speed, vy: Math.sin(facing) * speed, drag: DRAG }
            : {}),
        ...(piece.flat && piece.ground ? { ground: true } : {}),
      };
      (piece.flat ? flat : upright).push(spec);
    }
  }
  return { upright, flat };
};

/**
 * Where a burst's pieces reach, px from the struck point at most: each
 * piece's start, plus how far it flies, plus its painting's farthest pixel
 * (whichever way it turns). For tests.
 */
export const burstExtent = (specs: BurstSpecs, hit: Point, reach: (cell: string) => number): number => {
  let most = 0;
  for (const spec of specs.upright) {
    const size = Math.max(spec.size0 ?? 0, spec.size1 ?? 0) * reach(spec.cell);
    const life = spec.life ?? 1;
    const flight = spec.vx || spec.vy ? (Math.hypot(spec.vx ?? 0, spec.vy ?? 0) * (1 - Math.pow(1 - DRAG, life))) / DRAG : 0;
    most = Math.max(most, Math.hypot(spec.at.x - hit.x, spec.at.y - hit.y) + flight + size / 2);
  }
  return most;
};

/**
 * Bursts of one kind still showing, where and until when (ticks), so a
 * crowd of them gives way ({@link burstDamping}).
 */
export class RecentBursts {
  private list: { x: number; y: number; until: number }[] = [];

  /** How many others are still showing within `near` px (on the ground) of `at`; then this one is noted. */
  add(at: Point, tick: number, length: number, near: number): number {
    this.list = this.list.filter((one) => one.until > tick);
    const reach = near * near;
    const crowd = this.list.filter((one) => (one.x - at.x) ** 2 + ((one.y - at.y) / GROUND_SQUASH) ** 2 < reach).length;
    this.list.push({ x: at.x, y: at.y, until: tick + Math.max(1, length) });
    return crowd;
  }

  clear(): void {
    this.list = [];
  }
}
