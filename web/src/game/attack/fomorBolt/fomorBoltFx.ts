import { Assets, Container, Rectangle, Sprite, Texture } from "pixi.js";
import type { Point } from "@/game/yard/YardGrid";
import { artUrl } from "../../../artUrl";
import { ARC_HEIGHT, PROJECTILE_TICKS, flightPoint } from "../creepFx";

/**
 * Fomor's bolt, painted: the Void eclipse orb (owner's pick on the Review Desk, 2 Dec 2026, from round 2's four
 * champion designs). A black orb ringed in magenta fire flies the shot's arc, a flash opens in front of his mouth as
 * he spits it and a burst opens where it lands. One full-colour painting per look, smaller on his smaller levels
 * ({@link boltSize}).
 *
 * Codex sol painted it (art-samples/fomor-bolt2, takes `m-void-2` and `c-void-2`, neon's picks), cut by
 * `art-samples/fomor-bolt2/tools/cut2.py` into one 6 x 3 sheet of 192 px cells per look
 * (`/assets/fx/fomorbolt-void-<look>.webp`): row 0 the orb's flight loop, row 1 the launch flash, row 2 the impact
 * burst. Each piece is drawn untinted over a dark copy of itself (so it reads on bright sand and stone roofs), and in
 * Modern only the painting again as faint added light. This code only places, turns and lays them.
 *
 * Drawing only: the shot still flies {@link PROJECTILE_TICKS} and lands its number, flash and building damage in
 * `CreepFx` (the battle layer hands it the shot as style `none`), so battle results are unchanged. Until the sheet is
 * in (or if it fails), CreepFx draws today's orb; `?fomorbolt=old` in the address draws today's orb on purpose (for
 * before and after films).
 */

export type BoltLook = "modern" | "classic";

const MS_PER_TICK = 1000 / 80;

/* ── The sheet ─────────────────────────────────────────────────────────── */

/** px of one cell. */
export const CELL = 192;
/** px of a cell the painted extent fills (the cut fits each part's widest side to it). */
export const FIT = 176;

export type BoltPart = "bolt" | "launch" | "impact";
const ROW: Readonly<Record<BoltPart, number>> = { bolt: 0, launch: 1, impact: 2 };

/** The sheet for a look: an art path, fetched through `artUrl` where the sheet loads. */
export const sheetUrl = (look: BoltLook): string => `/assets/fx/fomorbolt-void-${look}.webp`; // art path, not fetched

/* ── Timing ────────────────────────────────────────────────────────────── */

/** The orb's flight loop: six frames at 30 a second. */
export const BOLT_FRAME_MS = 1000 / 30;
const BOLT_FRAMES = 6;

/**
 * The launch flash: four of the six painted frames (the first, a speck, and the last, a few sparks, left out),
 * two ticks each, so it is over in 8 ticks (100 ms), before Fomor's next spit (every ~9 ticks, 112 ms, at every
 * level).
 */
export const LAUNCH_FRAMES: readonly number[] = [1, 2, 3, 4];
export const LAUNCH_FRAME_TICKS = 2;
export const LAUNCH_TICKS = LAUNCH_FRAMES.length * LAUNCH_FRAME_TICKS;

/** The impact burst: all six frames at 30 a second (200 ms, 16 ticks) from the tick the shot lands. */
export const IMPACT_FRAME_MS = 1000 / 30;
const IMPACT_FRAMES = 6;
export const IMPACT_TICKS = Math.round((IMPACT_FRAMES * IMPACT_FRAME_MS) / MS_PER_TICK);

/** Ticks a shot is drawn in all: its flight, then its burst. */
export const boltLasts = (flight = PROJECTILE_TICKS): number => flight + IMPACT_TICKS;

/* ── Size and colour ───────────────────────────────────────────────────── */

/**
 * World px at 100% zoom each part's fitted extent spans. neon r2 (2 Dec 2026): orb and burst ~15% smaller than
 * first cut, so quick spits breathe and the burst does not swallow the roof.
 */
export const DRAWN_PX: Readonly<Record<BoltPart, number>> = { bolt: 44, launch: 30, impact: 54 };

/**
 * The sizes above are for his level-6 drawing (the one the owner picked the orb on). Smaller Fomors spit a smaller
 * orb, in step with the size of the drawing (owner asked how it looks on a level-1 Fomor, 2 Dec 2026: at full size
 * the orb hid the 53 px level-1 Fomor behind it). {@link boltSize} is the share of these sizes a level draws.
 */
export const FULL_SIZE_CELL = { width: 124, height: 105 } as const;
/** No smaller than this share, so the orb still reads as the void orb on the smallest Fomor. */
export const MIN_BOLT_SIZE = 0.45;

/**
 * The share of {@link DRAWN_PX} a Fomor drawn in `cell` spits: his sheet cell's size (the square root of its area)
 * over his level-6 cell's, from {@link MIN_BOLT_SIZE} up to 1. Level 1 0.45, level 3 0.78, levels 5 and 6 1.
 */
export const boltSize = (cell: { readonly frameWidth: number; readonly frameHeight: number }): number => {
  const share = Math.sqrt((cell.frameWidth * cell.frameHeight) / (FULL_SIZE_CELL.width * FULL_SIZE_CELL.height));
  return Number.isFinite(share) ? Math.max(MIN_BOLT_SIZE, Math.min(1, share)) : 1;
};

/** How one look is laid: its own painting, untinted, over a dark copy of itself. */
interface LookStyle {
  /** The dark under-copy's tint and strength, so the piece reads on bright sand and stone roofs. */
  readonly ink: number;
  readonly inkAlpha: number;
  /** The under-copy is this much larger than the painting: along the piece, across it. */
  readonly inkScale: { readonly along: number; readonly across: number };
  /** Modern only: the painting again as added light, this tint and strength (off on low effects). */
  readonly glow?: { readonly tint: number; readonly alpha: number };
  /** World px between his mouth and the launch flash's root, so the flash sits in front of his mouth. */
  readonly launchLead: number;
}

export const LOOKS: Readonly<Record<BoltLook, LookStyle>> = {
  modern: { ink: 0x14031c, inkAlpha: 0.6, inkScale: { along: 1.06, across: 1.12 }, glow: { tint: 0xd94cff, alpha: 0.2 }, launchLead: 9 },
  classic: { ink: 0x24102a, inkAlpha: 0.5, inkScale: { along: 1.05, across: 1.1 }, launchLead: 9 },
};

/* ── The pieces at one moment (pure: tests read this) ─────────────────── */

export interface BoltPiece {
  readonly part: BoltPart;
  /** Column in the part's row. */
  readonly frame: number;
  readonly layer: "ink" | "core" | "glow";
  readonly x: number;
  readonly y: number;
  readonly rotation: number;
  readonly scaleX: number;
  readonly scaleY: number;
  readonly tint: number;
  readonly alpha: number;
  readonly add: boolean;
}

export interface BoltMoment {
  readonly look: BoltLook;
  /** His mouth, where the shot leaves. */
  readonly from: Point;
  /** Where it lands (fixed when he spat it, as today's orb). */
  readonly to: Point;
  /** Ticks since the swing (may be fractional). */
  readonly age: number;
  /** Ticks in the air. */
  readonly flight?: number;
  /** Low effects: no glow. */
  readonly low?: boolean;
  /** The share of the full sizes drawn ({@link boltSize}); 1, his level-6 size, when left out. */
  readonly size?: number;
}

/**
 * One piece: the dark under-copy, the painting itself (untinted), and in Modern the added glow. `at` is the
 * sprite's centre. A piece heading left is mirrored top to bottom, so its lit side stays the right way up.
 */
const lay = (
  out: BoltPiece[],
  style: LookStyle,
  low: boolean,
  part: BoltPart,
  frame: number,
  at: Point,
  rotation: number,
  k: number,
  along = 1,
): void => {
  const flip = Math.cos(rotation) < 0 ? -1 : 1;
  const base = { part, frame, x: at.x, y: at.y, rotation };
  out.push({
    ...base,
    layer: "ink",
    scaleX: k * along * style.inkScale.along,
    scaleY: k * style.inkScale.across * flip,
    tint: style.ink,
    alpha: style.inkAlpha,
    add: false,
  });
  out.push({ ...base, layer: "core", scaleX: k * along, scaleY: k * flip, tint: 0xffffff, alpha: 1, add: false });
  if (style.glow && !low) {
    out.push({ ...base, layer: "glow", scaleX: k * along, scaleY: k * flip, tint: style.glow.tint, alpha: style.glow.alpha, add: true });
  }
};

/**
 * Every piece one shot draws `age` ticks after the swing, bottom first. The cut lays every painting the same way:
 * the orb nose to the right with its nose at the fitted extent's right edge, the launch with its root (where it
 * leaves the mouth) at the extent's left edge, the impact centred. So the orb is anchored at its nose and the launch
 * at its root, and nothing is drawn behind his mouth.
 */
export const boltPieces = (moment: BoltMoment): BoltPiece[] => {
  const { look, from, to, age } = moment;
  const flight = moment.flight ?? PROJECTILE_TICKS;
  const low = moment.low === true;
  const style = LOOKS[look];
  const size = moment.size ?? 1;
  const drawn = { bolt: DRAWN_PX.bolt * size, launch: DRAWN_PX.launch * size, impact: DRAWN_PX.impact * size };
  const out: BoltPiece[] = [];
  if (age < 0 || age >= boltLasts(flight)) return out;
  const path = Math.atan2(to.y - from.y, to.x - from.x);
  const launch = Math.floor(age / LAUNCH_FRAME_TICKS);
  if (launch < LAUNCH_FRAMES.length) {
    // Root at the lead in front of his mouth, the flash reaching on along the path.
    const reach = style.launchLead * size + drawn.launch / 2;
    const at = { x: from.x + Math.cos(path) * reach, y: from.y + Math.sin(path) * reach };
    lay(out, style, low, "launch", LAUNCH_FRAMES[launch]!, at, path, drawn.launch / FIT);
  }
  if (age < flight) {
    // The nose flies the shot's arc from a little in front of his mouth (so the tail starts at the mouth, never
    // behind it) and lands on the target on the landing tick; the body trails it, squashed until it is clear
    // of the mouth.
    const length = drawn.bolt;
    const lead = Math.min(length * 0.6, Math.hypot(to.x - from.x, to.y - from.y) * 0.4);
    const start = { x: from.x + Math.cos(path) * lead, y: from.y + Math.sin(path) * lead };
    const nose = flightPoint(start, to, age, flight, ARC_HEIGHT);
    const back = flightPoint(start, to, age - 0.25, flight, ARC_HEIGHT);
    const ahead = flightPoint(start, to, age + 0.25, flight, ARC_HEIGHT);
    const heading = Math.atan2(ahead.y - back.y, ahead.x - back.x);
    const along = Math.max(0.05, Math.min(1, Math.hypot(nose.x - from.x, nose.y - from.y) / length));
    const half = (length * along) / 2;
    const at = { x: nose.x - Math.cos(heading) * half, y: nose.y - Math.sin(heading) * half };
    const frame = Math.floor((age * MS_PER_TICK) / BOLT_FRAME_MS) % BOLT_FRAMES;
    lay(out, style, low, "bolt", frame, at, heading, length / FIT, along);
    return out;
  }
  // The burst where it landed, upright.
  const impact = Math.floor(((age - flight) * MS_PER_TICK) / IMPACT_FRAME_MS);
  if (impact < IMPACT_FRAMES) lay(out, style, low, "impact", impact, to, 0, drawn.impact / FIT);
  return out;
};

/* ── The switch for filming ────────────────────────────────────────────── */

/** `?fomorbolt=old` draws today's orb instead (filming the before and after); anything else the painted bolt. */
export const paintedFomorBoltFrom = (search: string): boolean => {
  try {
    return new URLSearchParams(search).get("fomorbolt")?.toLowerCase() !== "old";
  } catch {
    return true;
  }
};

export const paintedFomorBolt = (): boolean => {
  try {
    return paintedFomorBoltFrom(window.location.search);
  } catch {
    return true;
  }
};

/* ── The player ────────────────────────────────────────────────────────── */

export interface FomorBoltHost {
  readonly classic: boolean;
  /** Low effects or reduced juice: no glow. */
  readonly low: boolean;
  /** The sheet; a test hands in its own. */
  readonly load?: (url: string) => Promise<Texture>;
}

interface Live {
  readonly tick: number;
  readonly from: Point;
  readonly to: Point;
  readonly flight: number;
  readonly size: number;
}

export class FomorBoltFx {
  private sheet: Texture | null = null;
  private loading = false;
  failed = false;
  private readonly textures = new Map<string, Texture>();
  private readonly shots: Live[] = [];
  private readonly sprites: Sprite[] = [];
  /** Every piece; the battle layer puts it in the overlay where today's orb is drawn, under the numbers. */
  readonly root = new Container();
  private used = 0;
  private readonly look: BoltLook;

  constructor(private readonly host: FomorBoltHost) {
    this.look = host.classic ? "classic" : "modern";
    this.root.eventMode = "none";
  }

  /** Whether the sheet is in; until then today's orb is drawn. */
  get ready(): boolean {
    return this.sheet !== null;
  }

  /** A Fomor joined the fight: load the sheet, ready for his first spit. */
  prepare(): void {
    if (this.sheet || this.loading || this.failed) return;
    this.loading = true;
    // Mipmaps: the 192 px cells are drawn at 30-54 px at 100% zoom (a quarter to a sixth of their size), and without them
    // the thin spikes break up and shimmer.
    const load =
      this.host.load ?? ((url: string) => Assets.load<Texture>({ src: url, data: { autoGenerateMipmaps: true } }));
    load(artUrl(sheetUrl(this.look))).then(
      (texture) => {
        this.sheet = texture;
      },
      (error: unknown) => {
        this.failed = true;
        console.warn("Fomor's bolt art did not load; today's orb is drawn.", error);
      },
    );
  }

  /**
   * A spit at battle tick `tick`, from his mouth to where it lands, `flight` ticks in the air, drawn at `size` of the
   * full sizes ({@link boltSize}).
   */
  shoot(tick: number, from: Point, to: Point, flight = PROJECTILE_TICKS, size = 1): void {
    this.shots.push({ tick, from, to, flight, size });
  }

  /** Draws every live shot at tick `shown` (the clock CreepFx lands them on). */
  update(shown: number): void {
    this.used = 0;
    if (this.shots.length === 0 && this.sprites.length === 0) return;
    let keep = 0;
    for (const shot of this.shots) {
      const age = shown - shot.tick;
      if (age >= boltLasts(shot.flight)) continue;
      this.shots[keep++] = shot;
      if (age < 0) continue;
      const pieces = boltPieces({
        look: this.look,
        from: shot.from,
        to: shot.to,
        age,
        flight: shot.flight,
        low: this.host.low,
        size: shot.size,
      });
      for (const piece of pieces) this.draw(piece);
    }
    this.shots.length = keep;
    for (let i = this.used; i < this.sprites.length; i += 1) this.sprites[i]!.visible = false;
  }

  /** Shots in flight or bursting (tests). */
  get live(): number {
    return this.shots.length;
  }

  private texture(part: BoltPart, frame: number): Texture | null {
    if (!this.sheet) return null;
    const key = `${part}:${frame}`;
    let texture = this.textures.get(key);
    if (!texture) {
      texture = new Texture({
        source: this.sheet.source,
        frame: new Rectangle(frame * CELL, ROW[part] * CELL, CELL, CELL),
      });
      this.textures.set(key, texture);
    }
    return texture;
  }

  private draw(piece: BoltPiece): void {
    const texture = this.texture(piece.part, piece.frame);
    if (!texture) return;
    let sprite = this.sprites[this.used];
    if (!sprite) {
      sprite = new Sprite(Texture.EMPTY);
      sprite.eventMode = "none";
      sprite.anchor.set(0.5);
      this.sprites.push(sprite);
    }
    this.used += 1;
    if (sprite.parent !== this.root) this.root.addChild(sprite);
    sprite.texture = texture;
    sprite.position.set(piece.x, piece.y);
    sprite.rotation = piece.rotation;
    sprite.scale.set(piece.scaleX, piece.scaleY);
    sprite.tint = piece.tint;
    sprite.alpha = piece.alpha;
    sprite.blendMode = piece.add ? "add" : "normal";
    sprite.visible = true;
  }

  /** Forgets every shot (a new battle, the end, or the layer going away). */
  clear(): void {
    this.shots.length = 0;
    for (const sprite of this.sprites) sprite.visible = false;
  }

  destroy(): void {
    for (const sprite of this.sprites) sprite.destroy();
    this.sprites.length = 0;
    this.root.destroy();
    for (const texture of this.textures.values()) texture.destroy(false);
    this.textures.clear();
  }
}
