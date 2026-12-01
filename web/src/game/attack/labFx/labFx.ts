import { Assets, Container, type Texture } from "pixi.js";
import { BANDITO_ID, FINK_ID } from "@/game/combat/rules";
import type { Point } from "@/game/yard/YardGrid";
import { artUrl } from "../../../artUrl";
import { AbilityBits, type AbilityAtlas, type AbilityBitSpec } from "../abilityBits";
import {
  LAB_FX_TAKE_SETS,
  LAB_FX_TAKES,
  RANK_ALPHA,
  RANK_SIZE,
  type FinkPiece,
  type LabFxPalette,
  type LabFxTake,
  type LabFxTakeId,
  type WhirlPiece,
} from "./labFxTakes";

/**
 * The Lab abilities' painted effects, pilot (owner's grilling, 30 Nov 2026):
 * Fink's "Extra Target(s)" and Bandito's "Whirlwind" drawn with a take's
 * painted kit in place of the three yellow rings, behind the test switch
 * `?labfx=a|b|c`. Without the switch nothing here is made and nothing is
 * fetched: the battle draws as before.
 *
 * Driven by what the engine already sends, nothing new: a ranked Fink's or
 * Bandito's `hit`, the `hurt`s its splash dealt (the engine sends them
 * between the hit and the `splash`), then the `splash` with its radius and
 * how many it reached. Fink's slash goes on each extra target it really hit:
 * the monsters by their own `hurt`, the buildings (the engine sends no event
 * per building) on the nearest standing ones in reach, so the count is
 * always the engine's and the places a close guess. Bandito's whirl fills
 * its true 60 px reach and no more, and lasts no longer than his swing, so a
 * faster rank whirls faster without the whirls piling up.
 *
 * Every monster and building the splash hurt flashes softly (Modern only,
 * off with "Reduce effects"), at most three times a second each and only a
 * few at once across the screen ({@link FlashGate}), so a clump never
 * strobes as one. Drawing only: nothing here reaches the battle.
 */

/* ── The switch ──────────────────────────────────────────────────────────── */

/** The take `?labfx=` asks for in `search`, or null (off). */
export const labFxTakeFrom = (search: string): LabFxTakeId | null => {
  try {
    const value = new URLSearchParams(search).get("labfx")?.toLowerCase();
    return LAB_FX_TAKES.find((take) => take === value) ?? null;
  } catch {
    return null;
  }
};

/** The take the address asks for, or null: today's rings. */
export const labFxTake = (): LabFxTakeId | null => {
  try {
    return labFxTakeFrom(window.location.search);
  } catch {
    return null;
  }
};

/** The moves the pilot draws; every other splash keeps its look. */
export const LAB_FX_MOVES: readonly string[] = [FINK_ID, BANDITO_ID];

/** A take's sheet: `server/public/assets/fx/labfx/<take>.<look>.webp`. */
export const labFxAtlas = (take: LabFxTake): AbilityAtlas => ({
  url: (classic) => artUrl(`/assets/fx/labfx/${take.id}.${classic ? "classic" : "modern"}.webp`),
  cells: take.cells,
  columns: take.columns,
});

/* ── Units ───────────────────────────────────────────────────────────────── */

/** Battle ticks a second. */
const TPS = 80;
const ticks = (ms: number): number => Math.max(1, Math.round((ms * TPS) / 1000));
const radians = (degrees: number): number => (degrees * Math.PI) / 180;
/** A cell's farthest painted pixel from its middle, as a share of half the cell (1.3 at a corner). */
export const reachOf = (take: LabFxTake, cell: string): number => take.reach[cell] ?? Math.SQRT2;
/** The yard's ground is drawn squashed 2:1: a circle on it is an ellipse half as tall. */
export const GROUND_SQUASH = 0.5;

/** A steady 0..1 from a seed and a key, so a replay throws the same pieces. */
const noise = (seed: number, key: number): number => {
  const value = Math.sin(seed * 12.9898 + key * 78.233) * 43758.5453;
  return value - Math.floor(value);
};

const rankIndex = (rank: number): 0 | 1 | 2 => (rank >= 3 ? 2 : rank === 2 ? 1 : 0);

const coloursOf = (piece: { light: boolean; tint: string }, palette: LabFxPalette): readonly number[] => {
  if (!piece.light || piece.tint === "solid") return [0xffffff];
  if (piece.tint === "ink") return palette.ink ?? palette.main;
  return palette[piece.tint as "main" | "core" | "accent"];
};

/** The piece shows in this look: one marked for a look shows in that look only. */
const inLook = (piece: { look?: "modern" | "classic" }, classic: boolean): boolean =>
  piece.look === undefined || piece.look === (classic ? "classic" : "modern");

/** A light painting is added light unless the take lays it on as a tinted solid. */
const addsLight = (piece: { light: boolean; blend?: "normal" }): boolean => piece.light && piece.blend !== "normal";

/** Light pieces are toned down in the Classic look, as neon asked (risk 3). */
const CLASSIC_LIGHT = 0.75;

/* ── Fink: a strike on each extra target ─────────────────────────────────── */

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

/** A target's point no further from Fink than his reach. */
export const withinReach = (from: Point, to: Point, reach: number): Point => {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const far = Math.hypot(dx, dy);
  if (far <= reach || far === 0) return to;
  return { x: from.x + (dx / far) * reach, y: from.y + (dy / far) * reach };
};

/** The pieces of Fink's strike at this rank and quality. */
export const finkPieces = (take: LabFxTake, rank: number, low: boolean, classic = false): readonly FinkPiece[] =>
  take.fink.pieces.filter((piece) => piece.from <= rank && (!low || piece.low) && inLook(piece, classic));

/** Fink's strike: every piece on every extra target, as specs for {@link AbilityBits}. */
export const planFink = (take: LabFxTake, plan: FinkPlan): AbilityBitSpec[] => {
  const index = rankIndex(plan.rank);
  const grow = RANK_SIZE[index];
  const palette = plan.classic ? take.fink.classic : take.fink.modern;
  const pieces = finkPieces(take, plan.rank, plan.low, plan.classic);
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
      const size0 = piece.span ? piece.size[0] * far : piece.size[0] * grow;
      const size1 = piece.span ? piece.size[1] * far : piece.size[1] * grow;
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

/* ── Bandito: the whirl round his feet ───────────────────────────────────── */

export interface WhirlPlan {
  readonly rank: number;
  /** The whirl's reach, world px: the engine's splash radius. */
  readonly radius: number;
  /** Ticks to his next swing: the whirl is over by then. */
  readonly swingTicks: number;
  readonly classic: boolean;
  readonly low: boolean;
  readonly seed: number;
  /** Other whirls still turning within his reach: the more, the fewer and fainter the pieces. */
  readonly crowd?: number;
}

/**
 * How a whirl gives way to the others turning round it, so thirty Banditos
 * never blow out into one white blur (neon, risk 2): a little fainter with
 * each neighbour, the low set of pieces from three, one copy of each from six.
 */
export const crowdDamping = (crowd: number): { peak: number; low: boolean; single: boolean } => ({
  peak: Math.max(0.65, 1 / (1 + 0.2 * Math.max(0, crowd))),
  low: crowd >= 3,
  single: crowd >= 6,
});

/** The whirl's pieces, offsets from his feet: `flat` ones in the ground's plane (y not yet squashed). */
export interface WhirlSpecs {
  readonly flat: AbilityBitSpec[];
  readonly fling: AbilityBitSpec[];
}

/**
 * The pieces of the whirl at this rank, quality and look, with how many
 * copies each; `crowd` other whirls round it drop the pieces that give way.
 */
export const whirlPieces = (
  take: LabFxTake,
  rank: number,
  low: boolean,
  classic = false,
  crowd = 0,
): { piece: WhirlPiece; copies: number }[] =>
  take.bandito.pieces
    .filter(
      (piece) =>
        piece.from <= rank &&
        (!low || piece.low) &&
        inLook(piece, classic) &&
        (piece.crowd === undefined || crowd <= piece.crowd),
    )
    .map((piece) => ({ piece, copies: low ? 1 : (piece.copies ?? 1) }));

/** How long a whole whirl takes, ticks, before it is fitted into a swing. */
const whirlLength = (take: LabFxTake): number =>
  Math.max(...take.bandito.pieces.map((piece) => ticks(piece.delay + piece.life)));

/** Bandito's whirl, every piece inside its reach. */
export const planWhirl = (take: LabFxTake, plan: WhirlPlan): WhirlSpecs => {
  const index = rankIndex(plan.rank);
  const palette = plan.classic ? take.bandito.classic : take.bandito.modern;
  // Over before the next swing, so the whirls never stack (a rank 3 swings twice as often).
  const fit = Math.min(1, Math.max(4, plan.swingTicks) / whirlLength(take));
  const reach = plan.radius;
  const diameter = reach * 2;
  const turn0 = noise(plan.seed, 1) * Math.PI * 2;
  const damp = crowdDamping(plan.crowd ?? 0);
  const flat: AbilityBitSpec[] = [];
  const fling: AbilityBitSpec[] = [];
  for (const { piece, copies: all } of whirlPieces(take, plan.rank, plan.low || damp.low, plan.classic, plan.crowd ?? 0)) {
    const copies = damp.single ? 1 : all;
    const life = Math.max(2, Math.round(ticks(piece.life) * fit));
    const delay = Math.max(0, Math.round(ticks(piece.delay) * fit) - 1);
    const thin = piece.thin !== undefined && (plan.crowd ?? 0) >= 2 ? piece.thin : 1;
    const peak =
      RANK_ALPHA[index] * (piece.alpha ?? 1) * (plan.classic && addsLight(piece) ? CLASSIC_LIGHT : 1) * damp.peak * thin;
    const colours = coloursOf(piece, palette);
    const hold = piece.hold ?? 0.4;
    for (let copy = 0; copy < copies; copy += 1) {
      const around = turn0 + (copy * Math.PI * 2) / copies;
      if (piece.plane === "flat") {
        // Sizes are shares of the reach's diameter: how far the painting reaches
        // from its middle whichever way it turns.
        const grow = piece.grow ? piece.grow[index] : index === 2 ? 1 : RANK_SIZE[index] / RANK_SIZE[2];
        const size0 = (piece.size[0] * grow * diameter) / reachOf(take, piece.cell);
        const size1 = (piece.size[1] * grow * diameter) / reachOf(take, piece.cell);
        const orbit = (piece.orbit ?? 0) * reach;
        const sweep = radians(piece.spin ?? 0);
        flat.push({
          cell: piece.cell,
          at: { x: 0, y: 0 },
          delay,
          life,
          size0,
          size1,
          hold,
          peak,
          colours,
          // An orbiting blade faces along its circle; one in the middle turns in place.
          rotation: orbit > 0 ? Math.PI / 2 : around,
          spin: orbit > 0 ? 0 : sweep / life,
          easeOut: true,
          add: addsLight(piece),
          ...(piece.ground ? { ground: true } : {}),
          ...(orbit > 0 ? { orbit, orbitStart: around, orbitTurn: sweep } : {}),
        });
      } else {
        const [from, to] = piece.radial ?? [0.3, 0.6];
        const angle = around + (noise(plan.seed, 7 + copy) - 0.5);
        const out = (share: number): Point => ({
          x: Math.cos(angle) * share * reach,
          y: Math.sin(angle) * share * reach * GROUND_SQUASH,
        });
        const end = out(to);
        fling.push({
          cell: piece.cell,
          at: out(from),
          delay,
          life,
          size0: piece.size[0] * RANK_SIZE[index],
          size1: piece.size[1] * RANK_SIZE[index],
          hold,
          peak,
          colours,
          rotation: angle,
          easeOut: true,
          add: addsLight(piece),
          to: () => end,
          arc: piece.arc ?? 0,
        });
      }
    }
  }
  return { flat, fling };
};

/**
 * How far out a whirl's pieces reach on the ground, as a share of `radius`:
 * a flat piece's circle plus its painting's farthest pixel (whichever way it
 * turns), a flung one's farthest point (on the ground, unsquashed) plus the
 * same. 1 is the reach's edge.
 */
export const whirlExtent = (take: LabFxTake, specs: WhirlSpecs, radius: number): number => {
  let most = 0;
  for (const spec of specs.flat) {
    const size = Math.max(spec.size0 ?? 0, spec.size1 ?? 0) * reachOf(take, spec.cell);
    most = Math.max(most, (spec.orbit ?? 0) + size / 2);
  }
  for (const spec of specs.fling) {
    const ground = Math.max(
      ...[spec.at, spec.to?.() ?? spec.at].map((at) => Math.hypot(at.x, at.y / GROUND_SQUASH)),
    );
    const size = Math.max(spec.size0 ?? 0, spec.size1 ?? 0) * reachOf(take, spec.cell);
    most = Math.max(most, ground + size / 2);
  }
  return most / radius;
};

/* ── The hit flash and its caps ──────────────────────────────────────────── */

/** One unit flashes at most three times a second (WCAG 2.3.1's three flashes). */
export const FLASH_UNIT_GAP_MS = 334;
/** Across the whole screen, at most this many flashes start ... */
export const FLASH_WINDOW_MAX = 4;
/** ... in any window this long, so a clump of forty never lights up as one. */
export const FLASH_WINDOW_MS = 250;
/** A flash's length, ticks (125 ms at 1x), and its soft peak over the body. */
export const LAB_FLASH_TICKS = 10;
export const LAB_FLASH_PEAK = 0.5;

/**
 * Which hit flashes may start, on the wall clock so 2x speed is held to the
 * same caps: each unit no sooner than {@link FLASH_UNIT_GAP_MS} after its
 * last, and no more than {@link FLASH_WINDOW_MAX} starts across the screen
 * in any {@link FLASH_WINDOW_MS}.
 */
export class FlashGate {
  private readonly last = new Map<string, number>();
  private readonly starts: number[] = [];

  constructor(private readonly now: () => number) {}

  allow(key: string): boolean {
    const now = this.now();
    const last = this.last.get(key);
    if (last !== undefined && now - last < FLASH_UNIT_GAP_MS) return false;
    while (this.starts.length > 0 && now - this.starts[0]! >= FLASH_WINDOW_MS) this.starts.shift();
    if (this.starts.length >= FLASH_WINDOW_MAX) return false;
    this.starts.push(now);
    this.last.set(key, now);
    if (this.last.size > 512) {
      for (const [one, at] of this.last) if (now - at >= FLASH_UNIT_GAP_MS) this.last.delete(one);
    }
    return true;
  }
}

/** The soft flash `age` ticks after it began, 0 to {@link LAB_FLASH_PEAK}. */
export const labFlash = (age: number): number =>
  age < 0 || age >= LAB_FLASH_TICKS ? 0 : LAB_FLASH_PEAK * (1 - age / LAB_FLASH_TICKS);

/* ── The player ──────────────────────────────────────────────────────────── */

/** What the battle screen tells the effects. */
export interface LabFxHost {
  /** A creep's feet, world px, or null once it is gone. */
  creepAt(id: number): Point | null;
  /** A yard point (engine units) on screen, world px. */
  ground(ix: number, iy: number): Point;
  /** The standing buildings near `at`, nearest first, within `reach` (their middles, world px). */
  buildingsNear(at: Point, reach: number, skip: number): readonly { readonly id: number; readonly at: Point }[];
  /** Flashes a building (the hit flash the yard already has). */
  flashBuilding(id: number, tick: number): void;
}

export interface LabFxOptions {
  readonly classic: boolean;
  /** Fewer pieces: effects on low, or "Reduce effects". */
  readonly low: boolean;
  /** The hit flash: Modern with full effects only. */
  readonly flashes: boolean;
  /** Over the creeps, and on the ground under them. */
  readonly air: Container;
  readonly ground: () => Container;
  readonly host: LabFxHost;
  readonly load?: (url: string) => Promise<Texture>;
  readonly now?: () => number;
}

interface Pending {
  readonly creepId: number;
  readonly tick: number;
  readonly building: number;
  readonly hurts: { readonly creepId: number; readonly ix: number; readonly iy: number }[];
}

export class LabFx {
  readonly take: LabFxTake;
  private readonly upright: AbilityBits;
  /** Flat pieces go in containers squashed 2:1, so a turning piece lies on the ground. */
  private readonly flat: AbilityBits;
  private readonly flatAir = new Container();
  private flatGround: Container | null = null;
  private loadFailed = false;
  private pending: Pending | null = null;
  /** This tick's hurts since the last splash: a defender's splash follows its hurts with no hit before them. */
  private tickHurts: { tick: number; list: Pending["hurts"] } = { tick: -1, list: [] };
  private readonly creepFlashes = new Map<number, { tick: number; colour: number }>();
  /** Whirls still turning: where and until when (ticks), for {@link crowdDamping}. */
  private whirls: { x: number; y: number; until: number }[] = [];
  private readonly gate: FlashGate;
  private readonly options: LabFxOptions;
  /** What each drawn splash showed (the last 200), for tests and the dev hook. */
  readonly drawn: {
    move: string;
    rank: number;
    hits: number;
    strikes: number;
    /** Strikes on a monster or building really found; the rest are placed inside the reach. */
    placed: number;
    creeps: number;
    pieces: number;
  }[] = [];
  /** Hit flashes started on monsters and on buildings. */
  readonly flashCount = { creeps: 0, buildings: 0 };

  constructor(id: LabFxTakeId, options: LabFxOptions) {
    this.take = LAB_FX_TAKE_SETS[id];
    this.options = options;
    this.gate = new FlashGate(options.now ?? (() => performance.now()));
    const atlas = labFxAtlas(this.take);
    const base = options.load ?? ((url: string) => Assets.load<Texture>(url));
    const load = (url: string): Promise<Texture> =>
      base(url).catch((caught: unknown) => {
        this.loadFailed = true;
        throw caught;
      });
    this.flatAir.eventMode = "none";
    this.flatAir.scale.set(1, GROUND_SQUASH);
    options.air.addChild(this.flatAir);
    this.upright = new AbilityBits({ air: options.air, ground: options.ground }, options.classic, options.low, load, atlas);
    this.flat = new AbilityBits(
      { air: this.flatAir, ground: () => this.groundFlat() },
      options.classic,
      options.low,
      load,
      atlas,
    );
    this.upright.preload();
    this.flat.preload();
  }

  /** The sheet is in: the effects draw (until then, and if it fails, the rings do). */
  get ready(): boolean {
    return this.upright.ready && this.flat.ready;
  }

  get failed(): boolean {
    return this.loadFailed;
  }

  /** Pieces alive, for tests and the performance check. */
  get pieceCount(): number {
    return this.upright.bitCount + this.flat.bitCount;
  }

  /** A swing landed: a ranked Fink's or Bandito's splash follows it this tick. */
  noteHit(tick: number, creepId: number, monsterId: string, building: number): void {
    this.pending = LAB_FX_MOVES.includes(monsterId) ? { creepId, tick, building, hurts: [] } : null;
  }

  /** A creep was hurt: between the hit and its splash, one of the splash's. */
  noteHurt(tick: number, creepId: number, ix: number, iy: number, thorns: boolean): void {
    if (this.tickHurts.tick !== tick) this.tickHurts = { tick, list: [] };
    if (!thorns) this.tickHurts.list.push({ creepId, ix, iy });
    const pending = this.pending;
    if (!pending || pending.tick !== tick || thorns || creepId === pending.creepId) return;
    pending.hurts.push({ creepId, ix, iy });
  }

  /**
   * A splash: draws it when it is Fink's or Bandito's and the sheet is in;
   * false otherwise, and the battle screen keeps the rings.
   */
  splash(event: {
    readonly tick: number;
    readonly creepId: number;
    readonly moveId: string;
    readonly ix: number;
    readonly iy: number;
    readonly radius: number;
    readonly hits: number;
  }, rank: number, swingTicks: number, friendly = false): boolean {
    const pending = this.pending && this.pending.creepId === event.creepId && this.pending.tick === event.tick ? this.pending : null;
    this.pending = null;
    // A defender's swing at a monster records no hit (the engine's `defended`):
    // its splash's hurts are this tick's last ones, just before the splash.
    const tickHurts = this.tickHurts.tick === event.tick ? this.tickHurts.list.filter((hurt) => hurt.creepId !== event.creepId) : [];
    this.tickHurts = { tick: event.tick, list: [] };
    if (!LAB_FX_MOVES.includes(event.moveId) || !this.ready || this.loadFailed) return false;
    const host = this.options.host;
    const feet = host.creepAt(event.creepId) ?? host.ground(event.ix, event.iy);
    const hurts = pending ? pending.hurts.slice(0, event.hits) : event.hits > 0 ? tickHurts.slice(-event.hits) : [];
    const seed = event.tick * 31 + event.creepId;
    const rankShown = Math.max(1, rank);
    if (event.moveId === FINK_ID) {
      const targets: Point[] = hurts.map((hurt) => host.creepAt(hurt.creepId) ?? host.ground(hurt.ix, hurt.iy));
      const owed = event.hits - targets.length;
      const struck: number[] = [];
      // A defender's splash never reaches a building (`engine.ts` `splashTargets`).
      if (owed > 0 && !friendly) {
        for (const near of host.buildingsNear(feet, event.radius, pending?.building ?? -1)) {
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
      const specs = planFink(this.take, {
        from: feet,
        targets,
        rank: rankShown,
        reach: event.radius,
        classic: this.options.classic,
        low: this.options.low,
        seed,
      });
      for (const spec of specs) this.upright.emit(event.tick, spec);
      for (const hurt of hurts) this.flashCreep(hurt.creepId, event.tick, this.take.fink.modern.hit);
      for (const id of struck) this.flashBuilding(id, event.tick);
      this.record({ move: FINK_ID, rank, hits: event.hits, strikes: targets.length, placed, creeps: hurts.length, pieces: specs.length });
      return true;
    }
    const id = event.creepId;
    this.whirls = this.whirls.filter((one) => one.until > event.tick);
    const near = (event.radius * 0.8) ** 2;
    const crowd = this.whirls.filter((one) => (one.x - feet.x) ** 2 + ((one.y - feet.y) / GROUND_SQUASH) ** 2 < near).length;
    this.whirls.push({ x: feet.x, y: feet.y, until: event.tick + Math.max(4, swingTicks) });
    const whirl = planWhirl(this.take, {
      crowd,
      rank: rankShown,
      radius: event.radius,
      swingTicks,
      classic: this.options.classic,
      low: this.options.low,
      seed,
    });
    const flatFollow = (): Point | null => {
      const at = host.creepAt(id);
      return at ? { x: at.x, y: at.y / GROUND_SQUASH } : null;
    };
    const follow = (): Point | null => host.creepAt(id);
    for (const spec of whirl.flat) this.flat.emit(event.tick, { ...spec, follow: flatFollow });
    for (const spec of whirl.fling) this.upright.emit(event.tick, { ...spec, follow });
    for (const hurt of hurts) this.flashCreep(hurt.creepId, event.tick, this.take.bandito.modern.hit);
    this.record({ move: BANDITO_ID, rank, hits: event.hits, strikes: 0, placed: 0, creeps: hurts.length, pieces: whirl.flat.length + whirl.fling.length });
    return true;
  }

  private record(entry: LabFx["drawn"][number]): void {
    this.drawn.push(entry);
    if (this.drawn.length > 200) this.drawn.shift();
  }

  /** The soft flash on a creep's body this tick, for the battle screen's glint; null for none. */
  bodyFlash(creepId: number, tick: number): { flash: number; colour: number } | null {
    const flash = this.creepFlashes.get(creepId);
    if (!flash) return null;
    const value = labFlash(tick - flash.tick);
    if (value <= 0) {
      if (tick - flash.tick >= LAB_FLASH_TICKS) this.creepFlashes.delete(creepId);
      return null;
    }
    return { flash: value, colour: flash.colour };
  }

  /** Places every piece for `tick`. */
  update(tick: number): void {
    this.upright.update(tick);
    this.flat.update(tick);
  }

  clear(): void {
    this.upright.clear();
    this.flat.clear();
    this.creepFlashes.clear();
    this.tickHurts = { tick: -1, list: [] };
    this.whirls = [];
    this.pending = null;
  }

  destroy(): void {
    this.upright.destroy();
    this.flat.destroy();
    this.flatAir.parent?.removeChild(this.flatAir);
    this.flatAir.destroy();
    this.flatGround?.parent?.removeChild(this.flatGround);
    this.flatGround?.destroy();
    this.flatGround = null;
  }

  private flashCreep(creepId: number, tick: number, colour: number): void {
    if (!this.options.flashes || !this.gate.allow(`c${creepId}`)) return;
    this.creepFlashes.set(creepId, { tick, colour });
    this.flashCount.creeps += 1;
  }

  private flashBuilding(id: number, tick: number): void {
    if (!this.options.flashes || !this.gate.allow(`b${id}`)) return;
    this.options.host.flashBuilding(id, tick);
    this.flashCount.buildings += 1;
  }

  private groundFlat(): Container {
    if (!this.flatGround) {
      this.flatGround = new Container();
      this.flatGround.eventMode = "none";
      this.flatGround.scale.set(1, GROUND_SQUASH);
    }
    const ground = this.options.ground();
    if (this.flatGround.parent !== ground) ground.addChild(this.flatGround);
    return this.flatGround;
  }
}
