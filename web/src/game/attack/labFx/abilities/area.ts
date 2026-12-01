import type { BattleVisualEvent } from "@/game/combat/rules";
import type { Point } from "@/game/yard/YardGrid";
import type { AbilityBitSpec } from "../../abilityBits";
import {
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
  type LabFxPlayer,
  type LabFxSheet,
  type LabFxSplash,
} from "../kit";
import { crowdDamping } from "./C7";

/**
 * Batch 1's area moves (Wormzer, Grokus, King Wormzer, Eye-ra, Project X):
 * one planner for a burst round the striker's feet that fills the move's true
 * reach (`splash.radius`) and no more, strikes what it really hit, grows with
 * the Lab level and gives way in a crowd. Each ability's file holds its kit
 * (pieces, palettes) and hands its splash here.
 *
 * Kinds of piece:
 * - `ring`: a shock-arc laid flat, convex side out, sweeping outward; copies
 *   spread round the circle.
 * - `pool`: laid flat on the feet (a scorch, a splat), turning in place.
 * - `crack`: laid flat from a root near the feet out toward a struck target
 *   (or round the circle), growing outward from its root.
 * - `burst`: upright on the feet (a horn, a detonation star).
 * - `fling`: upright, flown out from near the middle toward a struck target
 *   (or round the circle): needles, darts.
 * - `toss`: upright, thrown up and out on an arc to land inside the reach
 *   (solid clods, slag).
 *
 * Flat pieces keep inside the reach by their painting's outline (`hull`,
 * printed by `art-samples/labfx/b/hulls.py`), not its farthest pixel
 * whichever way it turns, so a shock-arc reaches the rim instead of stopping
 * short of it: a piece planned too big is scaled down to fit, never let out.
 */

/** One piece of an area move. */
export interface AreaPiece extends LabFxPaint {
  readonly plane: "ring" | "pool" | "crack" | "burst" | "fling" | "toss";
  /** The last Lab level it shows at (to the top when absent): a piece a bigger one takes over from. */
  readonly upTo?: 1 | 2;
  /** The most other area moves round it it still shows with (always when absent). */
  readonly crowd?: number;
  /** The share of its strength it keeps once two or more others go off round it. */
  readonly thin?: number;
  /** Under the creeps and buildings (flat pieces and bursts). */
  readonly ground?: boolean;
  /** Over the walls, death splats and smoke, under the damage numbers. */
  readonly top?: boolean;
  /** Copies (spread round the circle; a `crack` or `fling` aims the first ones at struck targets). */
  readonly copies?: number;
  /** Copies kept on low effects and in a crowd (1 when absent; one each from six neighbours). */
  readonly lowCopies?: number;
  /** crack: always runs out to `radial[1]` of the reach (the true edge), toward its target, not just to it. */
  readonly edge?: boolean;
  /** crack: never drawn shorter than this many px on screen, whatever the zoom (`floor / zoom` px in the yard). */
  readonly floor?: number;
  /** crack, fling: the struck target its first copy goes at (0, the first, when absent); later copies the next ones. */
  readonly target?: number;
  /** From this many other moves round it, one copy only (six when absent). */
  readonly alone?: number;
  /** ring: each copy's ring this share nearer or farther at random, so the arcs read as torn shards, not a sealed ring. */
  readonly spread?: number;
  /**
   * ring: its width at birth and death, as shares of the width that lays its painted curve on the ring (1: on it).
   * pool: how far its farthest pixel reaches at birth and death, shares of the reach.
   * crack: its length at birth and death, shares of its full length (out to its target, or `radial[1]` of the reach).
   * burst, fling, toss: width, px, grown with the Lab level.
   */
  readonly size: readonly [number, number];
  /**
   * ring: the ring it lies on at birth and death, shares of the reach.
   * crack: its root's distance, and how far out it reaches with no target, shares of the reach.
   * fling: where it starts and ends, shares of the reach (ending short of a nearer target).
   * toss: where it lands, a share of the reach (the second number; the first is ignored).
   */
  readonly radial?: readonly [number, number];
  readonly delay: number;
  readonly life: number;
  readonly fadeIn?: number;
  /** Share of its life it holds full before fading (0.4 when absent). */
  readonly hold?: number;
  /** Degrees it turns over its life. */
  readonly spin?: number;
  /** Height over width. */
  readonly squash?: number;
  /**
   * Drawn this much bigger about the same middle (an ink copy, 1.06 to 1.15),
   * placed as its pale stroke is: the pieces of one cell, plane and levels
   * are fitted into the reach together, by the biggest of them.
   */
  readonly scale?: number;
  /** burst: `size` is shares of the reach's diameter, not px (it grows with the true reach). */
  readonly ofReach?: boolean;
  /** burst: px over the feet. toss: px high at the top of its arc. */
  readonly z?: number;
  /** Degrees its aim (or a burst's tilt) wanders either way, so repeated moves never stamp the same. */
  readonly jitter?: number;
  /** A flipbook: these cells over its life (`cell` is then the first). */
  readonly frames?: readonly string[];
}

export interface AreaKit {
  readonly sheet: LabFxSheet;
  /** Each flat cell's outline: x right, y down, from the cell's middle, as shares of half the cell (as `reach`). */
  readonly hull: Readonly<Record<string, readonly (readonly [number, number])[]>>;
  readonly pieces: readonly AreaPiece[];
  readonly modern: LabFxPalette;
  readonly classic: LabFxPalette;
}

export interface AreaPlan {
  /** The striker's feet, world px. */
  readonly at: Point;
  /** What the move really struck (monsters by their hurts, buildings the nearest in reach), world px. */
  readonly targets: readonly Point[];
  readonly rank: number;
  /** The move's reach, px on the ground (the engine's splash radius): an ellipse twice as wide as tall on screen. */
  readonly radius: number;
  /** Ticks to the striker's next swing: the move is over by then (Infinity for a death blast). */
  readonly swingTicks: number;
  readonly classic: boolean;
  readonly low: boolean;
  readonly seed: number;
  /** Other area moves going off round it: the more, the fewer and fainter the pieces. */
  readonly crowd?: number;
  /** The camera's zoom (1 at 100%), for pieces with a size floor on screen. */
  readonly zoom?: number;
}

/** A move's pieces: `flat` ones in the ground's plane (unsquashed px: `emitFlat`), the rest upright (`emit`). */
export interface AreaSpecs {
  readonly flat: AbilityBitSpec[];
  readonly upright: AbilityBitSpec[];
}

/** The pieces of the move at this rank, quality, look and crowd, with how many copies each. */
export const areaPieces = (
  kit: AreaKit,
  rank: number,
  low: boolean,
  classic = false,
  crowd = 0,
): { piece: AreaPiece; copies: number }[] => {
  const damp = crowdDamping(crowd);
  const lowSet = low || damp.low;
  return kit.pieces
    .filter(
      (piece) =>
        piece.from <= rank &&
        (piece.upTo === undefined || rank <= piece.upTo) &&
        (!lowSet || piece.low) &&
        inLook(piece, classic) &&
        (piece.crowd === undefined || crowd <= piece.crowd),
    )
    .map((piece) => ({
      piece,
      copies: damp.single || crowd >= (piece.alone ?? 6) ? 1 : lowSet ? (piece.lowCopies ?? 1) : (piece.copies ?? 1),
    }));
};

/** How many sprites the move throws: every copy of every piece. */
export const areaCount = (kit: AreaKit, rank: number, low: boolean, classic = false, crowd = 0): number =>
  areaPieces(kit, rank, low, classic, crowd).reduce((sum, { copies }) => sum + copies, 0);

/** How long the whole move takes, ticks, before it is fitted into a swing. */
const areaLength = (kit: AreaKit): number => Math.max(...kit.pieces.map((piece) => ticks(piece.delay + piece.life)));

const hullOf = (kit: AreaKit, cell: string): readonly (readonly [number, number])[] => {
  const hull = kit.hull[cell];
  if (hull && hull.length > 0) return hull;
  // Unmeasured: a circle of its reach (8 points just outside it).
  const r = reachOf(kit.sheet, cell) / Math.cos(Math.PI / 8);
  return Array.from({ length: 8 }, (_, k) => [Math.cos((k * Math.PI) / 4) * r, Math.sin((k * Math.PI) / 4) * r] as const);
};

/**
 * The farthest point from the feet of a flat piece `size` px wide, its middle
 * `centre` px out along its heading, turned `turn` radians from that heading
 * (its painting's "up" pointing out for a ring, its "right" for a crack).
 */
export const flatReach = (
  hull: readonly (readonly [number, number])[],
  size: number,
  centre: number,
  turn: number,
  squash = 1,
): number => {
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  let most = 0;
  for (const [hx, hy] of hull) {
    // Half the cell is 1 in the hull's units: size/2 px.
    const x = (hx * size) / 2;
    const y = (hy * size * squash) / 2;
    most = Math.max(most, Math.hypot(centre + x * cos - y * sin, x * sin + y * cos));
  }
  return most;
};

/**
 * The circle a painted arc lies on (convex side up, its tips down), from its
 * outline: its radius, and how far its middle sits above the cell's middle,
 * as shares of half the cell, at `squash`. A ring piece is sized and placed
 * so that circle is the move's ring round the feet.
 */
export const arcOf = (hull: readonly (readonly [number, number])[], squash = 1): { radius: number; centre: number } => {
  const top = Math.min(...hull.map(([, y]) => y)) * squash;
  const left = hull.reduce((a, b) => (b[0] < a[0] ? b : a));
  const right = hull.reduce((a, b) => (b[0] > a[0] ? b : a));
  const half = (right[0] - left[0]) / 2;
  const tips = ((left[1] + right[1]) / 2) * squash;
  const centre = (half * half + tips * tips - top * top) / (2 * Math.max(1e-6, tips - top));
  return { radius: Math.max(0.1, centre - top), centre };
};

/** Leftmost and rightmost of a painting's outline, as shares of half the cell. */
const spanOf = (hull: readonly (readonly [number, number])[]): { left: number; right: number } => ({
  left: Math.min(...hull.map(([x]) => x)),
  right: Math.max(...hull.map(([x]) => x)),
});

/** The heading (radians, on the unsquashed ground) and ground distance (px) from the feet to a target. */
const headingTo = (from: Point, to: Point): { angle: number; far: number } => {
  const dx = to.x - from.x;
  const dy = (to.y - from.y) / GROUND_SQUASH;
  return { angle: Math.atan2(dy, dx), far: Math.hypot(dx, dy) };
};

/** A ring's share of its sweep still to go at the end of its life (it eases out). */
const RING_LEFT = 0.04;

/** A steady number per cell, so a stroke and its ink copy draw the same wander. */
const cellKey = (cell: string): number => [...cell].reduce((sum, char) => sum + char.charCodeAt(0), 0);

/** The pieces laid as one (a pale stroke and its ink): same cell, plane and levels. */
const groupOf = (piece: AreaPiece): string => `${piece.plane}|${piece.cell}|${piece.from}|${piece.upTo ?? 3}`;

/** Every piece of an area move, inside its reach. */
export const planArea = (kit: AreaKit, plan: AreaPlan): AreaSpecs => {
  const index = rankIndex(plan.rank);
  const grow = RANK_SIZE[index];
  const palette = plan.classic ? kit.classic : kit.modern;
  const crowd = plan.crowd ?? 0;
  const damp = crowdDamping(crowd);
  // Over before the next swing, so the moves never stack.
  const fit = Math.min(1, Math.max(4, plan.swingTicks) / areaLength(kit));
  const reach = plan.radius;
  const feetFlat = { x: plan.at.x, y: plan.at.y / GROUND_SQUASH };
  const turn0 = noise(plan.seed, 1) * Math.PI * 2;
  const aims = plan.targets.map((target) => headingTo(plan.at, target));
  const flat: AbilityBitSpec[] = [];
  const upright: AbilityBitSpec[] = [];
  // Each group is fitted by its biggest piece, so an ink copy stays centred under its stroke.
  const biggest = new Map<string, number>();
  const tallest = new Map<string, number>();
  const flattest = new Map<string, number>();
  for (const piece of kit.pieces) {
    tallest.set(groupOf(piece), Math.max(tallest.get(groupOf(piece)) ?? 1, piece.squash ?? 1));
    flattest.set(groupOf(piece), Math.min(flattest.get(groupOf(piece)) ?? Infinity, piece.squash ?? 1));
    const key = groupOf(piece);
    const size = Math.max(piece.size[0], piece.size[1]) * (piece.scale ?? 1);
    biggest.set(key, Math.max(biggest.get(key) ?? 0, piece.plane === "ring" || piece.plane === "crack" ? piece.scale ?? 1 : size));
  }
  for (const { piece, copies } of areaPieces(kit, plan.rank, plan.low, plan.classic, crowd)) {
    const life = Math.max(2, Math.round(ticks(piece.life) * fit));
    const delay = Math.max(0, Math.round(ticks(piece.delay) * fit) - 1);
    const thin = piece.thin !== undefined && crowd >= 2 ? piece.thin : 1;
    const peak = RANK_ALPHA[index] * (piece.alpha ?? 1) * damp.peak * thin;
    const base = {
      cell: piece.cell,
      delay,
      life,
      peak,
      colours: coloursOf(piece, palette),
      hold: piece.hold ?? 0.4,
      fadeIn: piece.fadeIn ? Math.max(1, Math.round(ticks(piece.fadeIn) * fit)) : 0,
      add: addsLight(piece),
      ...(piece.squash ? { squash: piece.squash } : {}),
      ...(piece.frames ? { frames: piece.frames } : {}),
    };
    const hull = hullOf(kit, piece.cell);
    for (let copy = 0; copy < copies; copy += 1) {
      // The same for a stroke and its ink (one cell), so the ink stays under it.
      const key = copy * 13 + cellKey(piece.cell);
      const wander = piece.jitter ? (noise(plan.seed, key + 5) * 2 - 1) * radians(piece.jitter) : 0;
      // A piece aimed at a later target, with none to aim at, goes the other way round from the first.
      const round = turn0 + (copy * Math.PI * 2) / copies + wander + (piece.target ?? 0) * 2.8;
      // A crack or a fling goes at a struck target first, round the circle after.
      const which = copy + (piece.target ?? 0);
      const aimed = (piece.plane === "crack" || piece.plane === "fling") && which < aims.length ? aims[which]! : null;
      const angle = aimed ? aimed.angle + wander * 0.3 : round;
      const dir = { x: Math.cos(angle), y: Math.sin(angle) };
      if (piece.plane === "ring") {
        // Convex side out: the painting's "up" turned to point along the heading.
        const turn = angle + Math.PI / 2;
        const near = 1 + (piece.spread ?? 0) * (noise(plan.seed, key + 21) * 2 - 1);
        const [d0, d1] = (piece.radial ?? [0.3, 0.7]).map((share) => share * near) as [number, number];
        const most = biggest.get(groupOf(piece)) ?? 1;
        const tall = tallest.get(groupOf(piece)) ?? 1;
        const own = piece.scale ?? 1;
        // Laid on its own circle round the feet: the painted arc's curve (`arcOf`) is the move's ring.
        const arc = arcOf(hull, flattest.get(groupOf(piece)) ?? 1);
        let size0 = (piece.size[0] * 2 * d0 * reach) / arc.radius;
        let size1 = (piece.size[1] * 2 * d1 * reach) / arc.radius;
        let c0 = (arc.centre * size0) / 2;
        let c1 = (arc.centre * size1) / 2;
        // Too big for the reach (its biggest copy): scaled down about the feet until its outline is just inside.
        const out = Math.max(flatReach(hull, size0 * most, c0, Math.PI / 2, tall), flatReach(hull, size1 * most, c1, Math.PI / 2, tall));
        // A hair inside: its drift and its growth ease a little differently on the way out.
        const room = reach * 0.99;
        const shrink = out > room ? room / out : 1;
        size0 *= shrink * own;
        size1 *= shrink * own;
        c0 *= shrink;
        c1 *= shrink;
        // Out fast, then slowing (drag), growing the same way: a shock front, not a slide.
        const drag = 1 - Math.pow(RING_LEFT, 1 / life);
        const travel = (1 - Math.pow(1 - drag, life)) / drag;
        flat.push({
          ...base,
          at: { x: feetFlat.x + dir.x * c0, y: feetFlat.y + dir.y * c0 },
          vx: (dir.x * (c1 - c0)) / travel,
          vy: (dir.y * (c1 - c0)) / travel,
          drag,
          size0,
          size1,
          rotation: turn,
          easeOut: true,
          ...(piece.ground ? { ground: true } : {}),
          ...(piece.top ? { top: true } : {}),
        });
      } else if (piece.plane === "pool") {
        // How far it reaches from its middle, turned any way: its outline's farthest point when measured.
        const span = kit.hull[piece.cell] ? Math.max(...hull.map(([x, y]) => Math.hypot(x, y * (piece.squash ?? 1)))) : reachOf(kit.sheet, piece.cell);
        const size0 = (piece.size[0] * 2 * reach) / span;
        const size1 = (piece.size[1] * 2 * reach) / span;
        flat.push({
          ...base,
          at: feetFlat,
          size0,
          size1,
          rotation: round,
          spin: piece.spin ? radians(piece.spin) / life : 0,
          easeOut: true,
          ...(piece.ground ? { ground: true } : {}),
          ...(piece.top ? { top: true } : {}),
        });
      } else if (piece.plane === "crack") {
        const { left, right } = spanOf(hull);
        const [rootShare, freeShare] = piece.radial ?? [0.1, 0.85];
        const root = rootShare * reach;
        const tip = Math.min(reach, aimed && !piece.edge ? Math.max(aimed.far, root + 0.3 * reach) : freeShare * reach);
        // Its full width puts its tip at `tip` with its root's end at `root`.
        let full = (2 * (tip - root)) / Math.max(0.1, right - left);
        // A floor on its length on screen, so a short crack still reads at 100% (never past the reach).
        if (piece.floor) full = Math.max(full, Math.min(piece.floor / (plan.zoom ?? 1), (2 * (reach - root)) / Math.max(0.1, right - left)));
        const centreAt = (size: number): number => root - (left * size) / 2;
        const most = biggest.get(groupOf(piece)) ?? 1;
        const out = flatReach(hull, full * most, centreAt(full), 0, tallest.get(groupOf(piece)) ?? 1);
        if (out > reach) full *= (reach - root) / Math.max(1e-6, out - root);
        // Placed by its pale stroke's root; an ink copy drawn bigger about the same middle.
        const c0 = centreAt(piece.size[0] * full);
        const c1 = centreAt(piece.size[1] * full);
        const size0 = piece.size[0] * full * (piece.scale ?? 1);
        const size1 = piece.size[1] * full * (piece.scale ?? 1);
        flat.push({
          ...base,
          at: { x: feetFlat.x + dir.x * c0, y: feetFlat.y + dir.y * c0 },
          vx: (dir.x * (c1 - c0)) / life,
          vy: (dir.y * (c1 - c0)) / life,
          size0,
          size1,
          rotation: angle,
          easeOut: false,
          ...(piece.ground ? { ground: true } : {}),
          ...(piece.top ? { top: true } : {}),
        });
      } else if (piece.plane === "burst") {
        // Sized by the reach (a quake's split as wide as its true reach), or in px grown with the level.
        const unit = piece.ofReach ? 2 * reach : grow;
        upright.push({
          ...base,
          at: { x: plan.at.x, y: plan.at.y - (piece.z ?? 0) },
          size0: piece.size[0] * unit,
          size1: piece.size[1] * unit,
          ...(piece.ground ? { ground: true } : {}),
          ...(piece.top ? { top: true } : {}),
          rotation: wander,
          spin: piece.spin ? radians(piece.spin) / life : 0,
          easeOut: true,
        });
      } else if (piece.plane === "fling") {
        const [d0, d1] = piece.radial ?? [0.2, 0.7];
        const size0 = piece.size[0] * grow;
        const size1 = piece.size[1] * grow;
        // Never past the reach, its painting included; never past a nearer target.
        const room = reach - (((biggest.get(groupOf(piece)) ?? 0) * grow) / 2) * reachOf(kit.sheet, piece.cell);
        const end = Math.max(0, Math.min(d1 * reach, room, aimed ? aimed.far : Infinity));
        const start = Math.min(d0 * reach, end);
        const point = (distance: number): Point => ({
          x: plan.at.x + dir.x * distance,
          y: plan.at.y + dir.y * distance * GROUND_SQUASH,
        });
        const to = point(end);
        upright.push({
          ...base,
          at: point(start),
          size0,
          size1,
          // The flight turns it along its way (`to`): only its own lean here.
          rotation: 0,
          easeOut: true,
          to: () => to,
          arc: 0,
        });
      } else {
        // toss: up and out on an arc, landing inside the reach.
        const size0 = piece.size[0] * grow;
        const size1 = piece.size[1] * grow;
        const room = reach - (Math.max(size0, size1) / 2) * reachOf(kit.sheet, piece.cell);
        const land = Math.max(0, Math.min((piece.radial?.[1] ?? 0.6) * reach * (0.75 + 0.25 * noise(plan.seed, key + 9)), room));
        const rise = piece.z ?? 30;
        const gravity = (8 * rise) / (life * life);
        upright.push({
          ...base,
          at: { x: plan.at.x, y: plan.at.y },
          vx: (dir.x * land) / life,
          vy: (dir.y * land * GROUND_SQUASH) / life,
          vz: (4 * rise) / life,
          gravity,
          size0,
          size1,
          rotation: round,
          spin: piece.spin ? radians(piece.spin) / life : 0,
          easeOut: false,
        });
      }
    }
  }
  return { flat, upright };
};

/**
 * How far out a move's pieces reach on the ground, as a share of `radius`,
 * from the feet `at`: a flat piece by its outline at birth and death (it
 * moves and grows in straight lines, so its farthest is at one end), an
 * upright one by where it is thrown to (unsquashed) plus its painting's
 * farthest pixel. 1 is the reach's edge.
 */
export const areaExtent = (kit: AreaKit, specs: AreaSpecs, at: Point, radius: number): number => {
  let most = 0;
  const feetFlat = { x: at.x, y: at.y / GROUND_SQUASH };
  for (const spec of specs.flat) {
    const hull = hullOf(kit, spec.cell);
    const life = spec.life ?? 24;
    // Through its life as `AbilityBits` draws it: drift slowed by drag, size eased out or straight.
    for (let step = 0; step <= 10; step += 1) {
      const t = step / 10;
      const age = t * life;
      const drag = spec.drag ?? 0;
      const travel = drag > 0 ? (1 - Math.pow(1 - drag, age)) / drag : age;
      const grow = spec.easeOut && !spec.to ? 1 - (1 - t) ** 3 : t;
      const size = (spec.size0 ?? 0) + ((spec.size1 ?? spec.size0 ?? 0) - (spec.size0 ?? 0)) * grow;
      const x = spec.at.x + (spec.vx ?? 0) * travel - feetFlat.x;
      const y = spec.at.y + (spec.vy ?? 0) * travel - feetFlat.y;
      const centre = Math.hypot(x, y);
      const heading = Math.atan2(y, x);
      const turns = spec.spin ? [0, 0.25, 0.5, 0.75, 1].map((s) => (spec.rotation ?? 0) + (spec.spin ?? 0) * life * s) : [spec.rotation ?? 0];
      for (const rotation of turns) most = Math.max(most, flatReach(hull, size, centre, rotation - heading, spec.squash ?? 1));
    }
  }
  for (const spec of specs.upright) {
    // A flipbook reaches as far as its widest frame.
    const reach = Math.max(...(spec.frames ?? [spec.cell]).map((cell) => reachOf(kit.sheet, cell)));
    const size = Math.max(spec.size0 ?? 0, spec.size1 ?? 0) * reach;
    const ends: Point[] = [spec.at];
    const to = spec.to?.();
    if (to) ends.push(to);
    if (spec.gravity) {
      const flight = (2 * (spec.vz ?? 0)) / spec.gravity;
      ends.push({ x: spec.at.x + (spec.vx ?? 0) * flight, y: spec.at.y + (spec.vy ?? 0) * flight });
    }
    for (const end of ends) {
      // A burst stands on the feet: its height over them is not ground.
      const ground = Math.hypot(end.x - at.x, (end.y - at.y) / GROUND_SQUASH);
      const lifted = spec.gravity || to ? ground : Math.hypot(end.x - at.x, 0);
      most = Math.max(most, lifted + size / 2);
    }
  }
  return most / radius;
};

/* ── Playing an area move ────────────────────────────────────────────────── */

export interface AreaMove {
  /** The ability's id (its monster's): the splash's `moveId`. */
  readonly id: string;
  /**
   * True when the screen should drop today's look for this splash (the
   * rings); Eye-ra keeps Modern's fireball under its kit by answering false
   * there.
   */
  readonly replaces?: (context: LabFxContext) => boolean;
  /** No swing to fit into: a death blast (Project X, Eye-ra). */
  readonly once?: boolean;
  /** The most buildings one splash flashes (all it struck when absent): a move that strikes a ring of them every blow. */
  readonly flashMost?: number;
}

/**
 * An area move's player: on its splash, the burst at the striker's feet, one
 * strike per target really hit (monsters by their hurts, buildings the
 * nearest standing ones in reach), the targets flashing softly (Modern); a
 * crowd of the same move gives way. Ranks are remembered per monster, so a
 * striker already gone at its splash (a death blast) still draws its own
 * level.
 */
export const playArea = (kit: AreaKit, move: AreaMove, context: LabFxContext): LabFxPlayer => {
  let moves: { x: number; y: number; until: number }[] = [];
  const ranks = new Map<number, number>();
  const note = (id: number): void => {
    if (ranks.has(id)) return;
    const creep = context.host.creep(id);
    if (creep) ranks.set(id, creep.monsterId === move.id ? creep.rank : -1);
  };
  return {
    event(event: BattleVisualEvent) {
      if (event.kind === "hit" || event.kind === "death") note(event.creepId);
      if (event.kind !== "splash" || event.moveId !== move.id) return false;
      return drawArea(kit, move, context, event, ranks, moves, (next) => {
        moves = next;
      });
    },
    // A death blast's striker may be gone by its splash: its level is read while it lives.
    ...(move.once
      ? {
          update() {
            for (const creep of context.host.creeps()) {
              if (creep.monsterId === move.id && creep.rank > 0 && !ranks.has(creep.id)) ranks.set(creep.id, creep.rank);
            }
          },
        }
      : {}),
    clear() {
      moves = [];
      ranks.clear();
    },
  };
};

const drawArea = (
  kit: AreaKit,
  move: AreaMove,
  context: LabFxContext,
  event: LabFxSplash,
  ranks: Map<number, number>,
  moves: { x: number; y: number; until: number }[],
  keep: (moves: { x: number; y: number; until: number }[]) => void,
): boolean => {
  const host = context.host;
  const striker = host.creep(event.creepId);
  const feet = striker?.at ?? host.ground(event.ix, event.iy);
  const friendly = striker?.friendly ?? false;
  const rank = Math.max(1, striker?.rank ?? ranks.get(event.creepId) ?? 1);
  const swingTicks = move.once ? Infinity : (striker?.swingGap ?? 32);
  const { hurts, building } = context.splashHurts(event);
  const targets: Point[] = hurts.map((hurt) => host.creepAt(hurt.creepId) ?? host.ground(hurt.ix, hurt.iy));
  const struck: number[] = [];
  const owed = event.hits - targets.length;
  // A defender's splash never reaches a building (`engine.ts` `splashTargets`).
  if (owed > 0 && !friendly) {
    for (const near of host.buildingsNear(feet, event.radius, building)) {
      if (struck.length >= owed) break;
      struck.push(near.id);
      targets.push(near.at);
    }
  }
  const live = moves.filter((one) => one.until > event.tick);
  const near = (event.radius * 0.8) ** 2;
  const crowd = live.filter((one) => (one.x - feet.x) ** 2 + ((one.y - feet.y) / GROUND_SQUASH) ** 2 < near).length;
  const length = Math.max(...kit.pieces.map((piece) => ticks(piece.delay + piece.life)));
  live.push({ x: feet.x, y: feet.y, until: event.tick + Math.min(length, Math.max(4, swingTicks)) });
  keep(live);
  const specs = planArea(kit, {
    at: feet,
    targets,
    rank,
    radius: event.radius,
    swingTicks,
    classic: context.classic,
    low: context.low,
    seed: event.tick * 31 + event.creepId,
    crowd,
    zoom: host.zoom?.() ?? 1,
  });
  for (const spec of specs.flat) context.emitFlat(event.tick, spec);
  for (const spec of specs.upright) context.emit(event.tick, spec);
  for (const hurt of hurts) context.flashCreep(hurt.creepId, event.tick, kit.modern.hit);
  for (const id of struck.slice(0, move.flashMost ?? struck.length)) context.flashBuilding(id, event.tick);
  context.record({
    move: move.id,
    rank,
    hits: event.hits,
    strikes: targets.length,
    placed: targets.length,
    creeps: hurts.length,
    pieces: specs.flat.length + specs.upright.length,
  });
  return move.replaces ? move.replaces(context) : true;
};
