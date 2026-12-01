import type { Point } from "@/game/yard/YardGrid";
import type { AbilityBitSpec } from "../../abilityBits";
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
  reachOf,
  ticks,
  type LabFxContext,
  type LabFxPaint,
  type LabFxPalette,
  type LabFxSheet,
} from "../kit";

/**
 * What the lasting statuses and on-death moments share (batch 2: Octo-ooze,
 * Fang, Sabnox, Slimeattikus, Spurtz, Zagnoid, Pokey): a short painted burst
 * of pieces round one point, the ways a piece is laid there, and the throttles
 * that keep a status's lasting cue quiet. Each ability's kit names its pieces
 * by `moment` (the death, the bite, the lasting tick...) and plays them with
 * {@link planBurst} / {@link playBurst}. The style rules are in
 * `docs/labfx-style-b.md`: paint over ink, a Modern-only glow that gives way
 * in a crowd, Classic at full strength with no added light.
 */

/** One piece of a burst. */
export interface BurstPiece extends LabFxPaint {
  /** The moment of the ability it belongs to (the ability's own names: `death`, `lash`, `drain`...). */
  readonly moment: string;
  /**
   * `flat`: laid in the ground's plane on the point (squashed 2:1 as the yard is); `size` is how wide its
   *   painting reaches across, px.
   * `up`: upright on the point, `z` px over it, rising `rise` px over its life; `size` is its cell's width, px.
   * `fling`: upright, thrown out from the point along the ground (`radial` px), `z` px over it.
   * `span`: stretched along the line from where it came from to the point; `size` is shares of that line.
   */
  readonly place: "flat" | "up" | "fling" | "span";
  readonly size: readonly [number, number];
  /** Height over width (1 when absent). */
  readonly squash?: number;
  readonly delay: number;
  readonly life: number;
  readonly fadeIn?: number;
  /** Share of its life it holds full before fading (0.4 when absent). */
  readonly hold?: number;
  /** Px over the point (up, fling). */
  readonly z?: number;
  /** Px it rises over its life (up; negative sinks). */
  readonly rise?: number;
  /** Px it drifts sideways over its life (up). */
  readonly drift?: number;
  /** Copies, spread evenly round the point (fling, flat) or side by side (up, `spread` px apart). */
  readonly copies?: number;
  readonly spread?: number;
  /** fling: px from the point it starts and ends at, on the ground. */
  readonly radial?: readonly [number, number];
  /** fling: px high its flight arcs. */
  readonly arc?: number;
  /** Degrees it turns over its life. */
  readonly spin?: number;
  /** Degrees added to its facing (span: along the line; up and flat: from upright). */
  readonly aim?: number;
  /** up, flat: turned to the plan's `facing` (the way the blow went), plus `aim`. */
  readonly face?: boolean;
  /** up: px it stands further on along the plan's `facing`, on the ground. */
  readonly forward?: number;
  /** Degrees its facing may wander either way. */
  readonly jitter?: number;
  /** span: never shorter or longer than these, px. */
  readonly minSpan?: number;
  readonly maxSpan?: number;
  /** Under the creeps and buildings (flat). */
  readonly ground?: boolean;
  /** The most other bursts round it it still shows with (always when absent). */
  readonly crowd?: number;
  /** The share of its strength it keeps once two or more other bursts are round it. */
  readonly thin?: number;
  /** Its size at Lab level 1, 2, 3 (`RANK_SIZE` when absent). */
  readonly grow?: readonly [number, number, number];
  /**
   * On-screen px its level-1 size never drops under, whatever the camera's
   * zoom (the owner sees 100% first): the piece is scaled up to it, and the
   * levels still grow on top (up, fling and flat pieces).
   */
  readonly floor?: number;
  /** A flipbook: these cells over its life, `cell` first. */
  readonly frames?: readonly string[];
  /** span: the cell to use when the line points left, a mirror of `cell` (so a dripping stroke still drips down). */
  readonly mirror?: string;
}

export interface BurstKit {
  readonly sheet: LabFxSheet;
  readonly pieces: readonly BurstPiece[];
  readonly modern: LabFxPalette;
  readonly classic: LabFxPalette;
}

export interface BurstPlan {
  readonly moment: string;
  readonly rank: number;
  readonly classic: boolean;
  readonly low: boolean;
  readonly seed: number;
  /** Other bursts of the same kind close by right now: the more, the fewer and fainter the pieces. */
  readonly crowd?: number;
  /** span: where the line starts, as an offset from the point (world px); none: no span pieces. */
  readonly from?: Point;
  /** Radians: the way the blow went (from the striker to the point), for pieces that `face` it. */
  readonly facing?: number;
  /** The camera's zoom (1 at 100%), for pieces with a `floor`. */
  readonly zoom?: number;
  /** Px over the point upright pieces stand at, on top of their own `z` (a tower's top, a monster's head). */
  readonly lift?: number;
}

/**
 * How a burst gives way to others round it (as Bandito's whirls do, C7.ts):
 * a little fainter with each neighbour, the low set from three, one copy of
 * each piece from six.
 */
export const burstDamping = (crowd: number): { peak: number; low: boolean; single: boolean } => ({
  peak: Math.max(0.65, 1 / (1 + 0.2 * Math.max(0, crowd))),
  low: crowd >= 3,
  single: crowd >= 6,
});

/** The pieces of one moment at this rank, quality, look and crowd. */
export const burstPieces = (
  kit: BurstKit,
  moment: string,
  rank: number,
  low: boolean,
  classic = false,
  crowd = 0,
): readonly BurstPiece[] =>
  kit.pieces.filter(
    (piece) =>
      piece.moment === moment &&
      piece.from <= rank &&
      (!low || piece.low) &&
      inLook(piece, classic) &&
      (piece.crowd === undefined || crowd <= piece.crowd),
  );

/** A burst's pieces: `flat` ones are offsets in the ground's plane (y unsquashed), `up` ones offsets on screen. */
export interface BurstSpecs {
  readonly flat: AbilityBitSpec[];
  readonly up: AbilityBitSpec[];
}

/** A steady number for a cell's name, so its ink and its stroke share their randomness. */
const cellKey = (cell: string): number => {
  let sum = 0;
  for (let index = 0; index < cell.length; index += 1) sum = (sum * 31 + cell.charCodeAt(index)) % 9973;
  return sum;
};

/** One moment's burst round a point (offsets from it), every piece as the kit says. */
export const planBurst = (kit: BurstKit, plan: BurstPlan): BurstSpecs => {
  const index = rankIndex(plan.rank);
  const palette = plan.classic ? kit.classic : kit.modern;
  const crowd = plan.crowd ?? 0;
  const damp = burstDamping(crowd);
  const flat: AbilityBitSpec[] = [];
  const up: AbilityBitSpec[] = [];
  const lift = plan.lift ?? 0;
  let key: number;
  for (const piece of burstPieces(kit, plan.moment, plan.rank, plan.low || damp.low, plan.classic, crowd)) {
    if (piece.place === "span" && !plan.from) continue;
    const copies = plan.low || damp.low || damp.single ? 1 : (piece.copies ?? 1);
    // A floor on its size on screen at this zoom, the level's growth on top.
    const floor = piece.floor && piece.place !== "span" ? Math.max(1, piece.floor / (plan.zoom ?? 1) / piece.size[1]) : 1;
    const grow = (piece.grow ? piece.grow[index] : RANK_SIZE[index]) * floor;
    const life = ticks(piece.life);
    const delay = Math.max(0, ticks(piece.delay) - 1);
    const thin = piece.thin !== undefined && crowd >= 2 ? piece.thin : 1;
    const peak = RANK_ALPHA[index] * (piece.alpha ?? 1) * (plan.classic && addsLight(piece) ? CLASSIC_LIGHT : 1) * damp.peak * thin;
    const colours = coloursOf(piece, palette);
    const common = {
      delay,
      life,
      hold: piece.hold ?? 0.4,
      fadeIn: piece.fadeIn ? ticks(piece.fadeIn) : 0,
      peak,
      colours,
      easeOut: true,
      add: addsLight(piece),
      ...(piece.squash ? { squash: piece.squash } : {}),
      ...(piece.frames ? { frames: piece.frames } : {}),
    };
    const spin = piece.spin ? radians(piece.spin) / life : 0;
    for (let copy = 0; copy < copies; copy += 1) {
      // The same throw for every piece of one painting (its ink and its stroke fly together).
      key = cellKey(piece.cell) * 16 + copy;
      const wander = piece.jitter ? (noise(plan.seed, key) * 2 - 1) * radians(piece.jitter) : 0;
      const around = noise(plan.seed, 50 + key) * Math.PI * 2 + (copy * Math.PI * 2) / copies;
      if (piece.place === "flat") {
        // Its size is how far its painting reaches across, whichever way it turns.
        const reach = reachOf(kit.sheet, piece.cell);
        flat.push({
          ...common,
          cell: piece.cell,
          at: { x: 0, y: 0 },
          size0: (piece.size[0] * grow) / reach,
          size1: (piece.size[1] * grow) / reach,
          rotation: (piece.face ? (plan.facing ?? 0) : around) + radians(piece.aim ?? 0) + wander,
          spin,
          ...(piece.ground ? { ground: true } : {}),
        });
      } else if (piece.place === "span") {
        const from = plan.from!;
        const far = Math.hypot(from.x, from.y);
        const length = Math.min(piece.maxSpan ?? Infinity, Math.max(piece.minSpan ?? 0, far));
        // The line from where it came to the point; pointing left it takes its mirror, so drips hang down.
        const angle = Math.atan2(-from.y, -from.x);
        const left = Math.cos(angle) < 0 && piece.mirror !== undefined;
        const facing = left ? angle - Math.PI : angle;
        const mid = far > 0 ? Math.min(1, length / far) / 2 : 0;
        up.push({
          ...common,
          cell: left ? piece.mirror! : piece.cell,
          // Its far end on the point, the rest back along the line.
          at: { x: from.x * mid, y: from.y * mid - lift },
          size0: piece.size[0] * length,
          size1: piece.size[1] * length,
          rotation: facing + radians(piece.aim ?? 0) * (left ? -1 : 1) + wander,
          spin,
        });
      } else if (piece.place === "fling") {
        const [start, end] = piece.radial ?? [4, 24];
        const angle = around + wander;
        const out = (px: number): Point => ({ x: Math.cos(angle) * px, y: Math.sin(angle) * px * GROUND_SQUASH - lift - (piece.z ?? 0) });
        const to = out(end * grow);
        up.push({
          ...common,
          cell: piece.cell,
          at: out(start * grow),
          size0: piece.size[0] * grow,
          size1: piece.size[1] * grow,
          // A flight turns its piece along the way it flies: `aim` is from there.
          rotation: radians(piece.aim ?? 0),
          spin,
          to: () => to,
          arc: piece.arc ?? 0,
        });
      } else {
        const on = piece.forward ?? 0;
        const facing = plan.facing ?? 0;
        const side = (copies > 1 ? (copy - (copies - 1) / 2) * (piece.spread ?? 10) : 0) + Math.cos(facing) * on;
        const y0 = -lift - (piece.z ?? 0) + Math.sin(facing) * on * GROUND_SQUASH;
        const drift = (piece.drift ?? 0) * (noise(plan.seed, 90 + key) * 2 - 1);
        up.push({
          ...common,
          cell: piece.cell,
          at: { x: side, y: y0 },
          size0: piece.size[0] * grow,
          size1: piece.size[1] * grow,
          rotation: (piece.face ? (plan.facing ?? 0) : 0) + radians(piece.aim ?? 0) + wander,
          spin,
          // A steady drift, never a flight (a flight would turn it along its way).
          ...(piece.rise || piece.drift ? { vx: drift / life, vy: (-(piece.rise ?? 0) * grow) / life } : {}),
        });
      }
    }
  }
  return { flat, up };
};

/**
 * Lays a planned burst on a point: flat pieces in the ground's plane, upright
 * ones over it; both follow `follow` (a monster's feet) when given, else stay
 * on `at`. The piece count it threw.
 */
export const playBurst = (
  context: LabFxContext,
  tick: number,
  specs: BurstSpecs,
  at: Point,
  follow?: () => Point | null,
): number => {
  let thrown = 0;
  const flatFollow = follow
    ? (): Point | null => {
        const now = follow();
        return now ? { x: now.x, y: now.y / GROUND_SQUASH } : null;
      }
    : null;
  for (const spec of specs.flat) {
    const placed = flatFollow
      ? { ...spec, follow: flatFollow }
      : { ...spec, at: { x: at.x + spec.at.x, y: at.y / GROUND_SQUASH + spec.at.y } };
    if (context.emitFlat(tick, placed)) thrown += 1;
  }
  for (const spec of specs.up) {
    let placed: AbilityBitSpec;
    if (follow) placed = { ...spec, follow };
    else {
      const to = spec.to?.();
      placed = {
        ...spec,
        at: { x: at.x + spec.at.x, y: at.y + spec.at.y },
        ...(to ? { to: () => ({ x: at.x + to.x, y: at.y + to.y }) } : {}),
      };
    }
    if (context.emit(tick, placed)) thrown += 1;
  }
  return thrown;
};

/**
 * How far a burst's pieces reach from its point along the ground, px: a flat
 * piece's painting, a flung one's farthest point plus its painting. For tests:
 * a burst that must stay inside a true radius.
 */
export const burstExtent = (kit: BurstKit, specs: BurstSpecs): number => {
  let most = 0;
  for (const spec of specs.flat) {
    most = Math.max(most, (Math.max(spec.size0 ?? 0, spec.size1 ?? 0) * reachOf(kit.sheet, spec.cell)) / 2);
  }
  return most;
};

/** The camera's zoom for a plan's `zoom` (1 when the screen does not say). */
export const zoomOf = (context: LabFxContext): number => context.host.zoom?.() ?? 1;

/** At most one cue per key every `gap` ticks: a lasting status's quiet tick. */
export class Throttle {
  private readonly last = new Map<string | number, number>();
  constructor(private readonly gap: number) {}
  /** True (and noted) when `key` may cue at `tick`; a key's first cue waits `first` ticks (staggered by id). */
  allow(key: string | number, tick: number, first = 0): boolean {
    const last = this.last.get(key);
    if (last === undefined) {
      this.last.set(key, first <= 0 ? tick : tick - this.gap + first);
      return first <= 0;
    }
    if (tick - last < this.gap) return false;
    this.last.set(key, tick);
    return true;
  }
  forget(key: string | number): void {
    this.last.delete(key);
  }
  clear(): void {
    this.last.clear();
  }
}

/** Bursts lately thrown, for counting a crowd round a new one. */
export class Recent {
  private list: { x: number; y: number; until: number }[] = [];
  /** How many still showing within `near` px (on the ground) of `at` at `tick`. */
  near(at: Point, tick: number, near: number): number {
    this.list = this.list.filter((one) => one.until > tick);
    return this.list.filter((one) => (one.x - at.x) ** 2 + ((one.y - at.y) / GROUND_SQUASH) ** 2 < near * near).length;
  }
  /** All still showing at `tick`, anywhere. */
  count(tick: number): number {
    this.list = this.list.filter((one) => one.until > tick);
    return this.list.length;
  }
  add(at: Point, until: number): void {
    this.list.push({ x: at.x, y: at.y, until });
  }
  clear(): void {
    this.list = [];
  }
}

/** A steady stagger per creep: 0 to `span` ticks, so a crowd's cues never fire on one beat. */
export const stagger = (id: number, span: number): number => Math.floor(noise(id, 3) * span);

/** How long a moment's pieces last, ticks, from its first's delay to its last's end. */
export const momentLength = (kit: BurstKit, moment: string): number =>
  Math.max(0, ...kit.pieces.filter((piece) => piece.moment === moment).map((piece) => ticks(piece.delay + piece.life)));

/**
 * Notes, once a fight, the tick and the place its ability's ranked monster
 * first showed (a record with no pieces), so a film can line the battle's
 * ticks and world points up with its own frames: the monsters show on the
 * fling, which film.mjs marks in the video. Drawing only.
 */
export class FirstSeen {
  private seen = false;
  note(context: LabFxContext, move: string, rank: number, tick: number, at: Point): void {
    if (this.seen) return;
    this.seen = true;
    context.record({ move, rank, hits: 0, strikes: 0, placed: 0, creeps: 0, pieces: 0, tick, at });
  }
  clear(): void {
    this.seen = false;
  }
}
