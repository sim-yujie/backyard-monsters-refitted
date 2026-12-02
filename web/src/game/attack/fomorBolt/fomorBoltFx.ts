import { Assets, Container, Rectangle, Sprite, Texture } from "pixi.js";
import type { Point } from "@/game/yard/YardGrid";
import { artUrl } from "../../../artUrl";
import { tintAt } from "../blastFx";
import { ARC_HEIGHT, PROJECTILE_TICKS, flightPoint } from "../creepFx";

/**
 * Fomor's bolt, painted: a spiky magenta streak in flight, a flash at his mouth as he spits it and a burst where it
 * lands. The same at every level, in both looks (one light painting, tinted per look).
 *
 * Codex sol painted the pieces in white light on transparency (art-samples/fomor-bolt, `takes/r2`), cut into one
 * 6 x 3 sheet of 192 px cells (`/assets/fx/fomorbolt.webp`): row 0 the bolt's flight loop, row 1 the launch flash,
 * row 2 the impact burst. Each piece is laid as the take-B light pieces are (`docs/labfx-style-b.md`): a dark ink
 * copy a little larger under it, the stroke tinted on top, and in Modern only a faint added glow. Modern follows the
 * art branch's `sheet.json`; Classic's colours, ink and launch were retuned in game by neon ({@link BOLT_PALETTES}),
 * so `art-samples/fomor-bolt/classic/sheet.json` no longer matches it. This code only places, turns, tints and fades
 * them.
 *
 * Drawing only: the shot still flies {@link PROJECTILE_TICKS} and lands its number, flash and building damage in
 * `CreepFx` (the battle layer hands it the shot as style `none`). Until the sheet is in (or if it fails), CreepFx
 * draws today's orb.
 */

export type BoltLook = "modern" | "classic";

const MS_PER_TICK = 1000 / 80;

/* ── The sheet ─────────────────────────────────────────────────────────── */

/** px of one cell. */
export const CELL = 192;
/** px of a cell the painted extent fills; the drawn sizes below are this extent. */
const FIT = 176;

export type BoltPart = "bolt" | "launch" | "impact";
const ROW: Readonly<Record<BoltPart, number>> = { bolt: 0, launch: 1, impact: 2 };

/** World px at 100% zoom the painting is drawn across: the bolt's length, the launch's and impact's widest side. */
export const DRAWN_PX: Readonly<Record<BoltPart, number>> = { bolt: 28, launch: 18, impact: 32 };

/* ── Timing ────────────────────────────────────────────────────────────── */

/** The bolt's flight loop: six frames at 30 a second. */
export const BOLT_FRAME_MS = 1000 / 30;
const BOLT_FRAMES = 6;

/**
 * The launch flash: four of the six painted frames (the first, a speck, and the last, a few sparks, left out),
 * two ticks each, so it is over in 8 ticks (100 ms), before Fomor's next spit (every ~9 ticks, 112 ms, at every
 * level). All six at the painter's 42 a second took 143 ms and piled up over the next shot's.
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

/* ── Colours ───────────────────────────────────────────────────────────── */

interface Palette {
  /** The dark under-paint, so the stroke reads on bright ground. */
  readonly ink: readonly number[];
  readonly core: readonly number[];
  /** The added glow's tint (Modern only). */
  readonly main?: readonly number[];
  /** The ink copy is this much larger than the stroke: along the piece, across it. */
  readonly inkScale: { readonly along: number; readonly across: number };
  /** World px the launch flash is drawn ahead of the mouth along the path, so it does not cover his face. */
  readonly launchLead: number;
  /** The launch flash's ink strength. */
  readonly launchInk: number;
}

/**
 * Colour ramps over each piece's life (the bolt over its flight, the launch and impact over their frames).
 * Modern: Fomor's own hot magenta, kept off Bandito's lilac (neon, art rounds 1-2), the launch 0.2 of its size
 * ahead of the mouth. Classic, no glow (neon, in-game round 1, 2 Dec 2026): a chalky blush-rose core warmed toward
 * berry so it parts from Fomor's purple body, a thinner ink so it frames the stroke instead of choking it, and the
 * launch pushed off his face with a softer ink.
 */
export const BOLT_PALETTES: Readonly<Record<BoltLook, Palette>> = {
  modern: {
    ink: [0x220220, 0x3e063b],
    core: [0xf064d0, 0xc428b4],
    main: [0xd926b8, 0x8f1fe6],
    inkScale: { along: 1.12, across: 1.25 },
    launchLead: 3.6,
    launchInk: 1,
  },
  classic: {
    ink: [0x2e091e, 0x4a1432],
    core: [0xf5c4da, 0xcf6b9a],
    inkScale: { along: 1.08, across: 1.15 },
    launchLead: 9,
    launchInk: 0.6,
  },
};

/** The Modern glow's strength (added light). */
const GLOW_ALPHA = 0.25;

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
}

const lay = (
  out: BoltPiece[],
  look: BoltLook,
  low: boolean,
  part: BoltPart,
  frame: number,
  at: Point,
  rotation: number,
  t: number,
): void => {
  const palette = BOLT_PALETTES[look];
  const k = DRAWN_PX[part] / FIT;
  const base = { part, frame, x: at.x, y: at.y, rotation, alpha: 1 };
  out.push({
    ...base,
    layer: "ink",
    alpha: part === "launch" ? palette.launchInk : 1,
    scaleX: k * palette.inkScale.along,
    scaleY: k * palette.inkScale.across,
    tint: tintAt(palette.ink, t),
    add: false,
  });
  out.push({ ...base, layer: "core", scaleX: k, scaleY: k, tint: tintAt(palette.core, t), add: false });
  if (palette.main && !low) {
    out.push({ ...base, layer: "glow", scaleX: k, scaleY: k, tint: tintAt(palette.main, t), alpha: GLOW_ALPHA, add: true });
  }
};

/** Every piece one shot draws `age` ticks after the swing, bottom first. */
export const boltPieces = (moment: BoltMoment): BoltPiece[] => {
  const { look, from, to, age } = moment;
  const flight = moment.flight ?? PROJECTILE_TICKS;
  const low = moment.low === true;
  const out: BoltPiece[] = [];
  if (age < 0 || age >= boltLasts(flight)) return out;
  const path = Math.atan2(to.y - from.y, to.x - from.x);
  // The launch flash at his mouth, pointing along the path.
  const launch = Math.floor(age / LAUNCH_FRAME_TICKS);
  if (launch < LAUNCH_FRAMES.length) {
    const lead = BOLT_PALETTES[look].launchLead;
    const at = { x: from.x + Math.cos(path) * lead, y: from.y + Math.sin(path) * lead };
    lay(out, look, low, "launch", LAUNCH_FRAMES[launch]!, at, path, launch / (LAUNCH_FRAMES.length - 1));
  }
  if (age < flight) {
    // The bolt, nose first along its arc.
    const at = flightPoint(from, to, age, flight, ARC_HEIGHT);
    const back = flightPoint(from, to, age - 0.25, flight, ARC_HEIGHT);
    const ahead = flightPoint(from, to, age + 0.25, flight, ARC_HEIGHT);
    const heading = Math.atan2(ahead.y - back.y, ahead.x - back.x);
    const frame = Math.floor((age * MS_PER_TICK) / BOLT_FRAME_MS) % BOLT_FRAMES;
    lay(out, look, low, "bolt", frame, at, heading, age / flight);
    return out;
  }
  // The burst where it landed, upright.
  const impact = Math.floor(((age - flight) * MS_PER_TICK) / IMPACT_FRAME_MS);
  if (impact < IMPACT_FRAMES) lay(out, look, low, "impact", impact, to, 0, impact / (IMPACT_FRAMES - 1));
  return out;
};

/* ── The switch for filming ────────────────────────────────────────────── */

/** `?fomorbolt=old` draws today's orb instead (filming the before and after; the painted bolt otherwise). */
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
    // Mipmaps: the 192 px cells are drawn at 18-32 px at 100% zoom (a sixth of their size), and without them
    // the thin spikes break up and shimmer.
    const load =
      this.host.load ?? ((url: string) => Assets.load<Texture>({ src: url, data: { autoGenerateMipmaps: true } }));
    load(artUrl("/assets/fx/fomorbolt.webp")).then(
      (texture) => {
        this.sheet = texture;
      },
      (error: unknown) => {
        this.failed = true;
        console.warn("Fomor's bolt art did not load; today's orb is drawn.", error);
      },
    );
  }

  /** A spit at battle tick `tick`, from his mouth to where it lands, `flight` ticks in the air. */
  shoot(tick: number, from: Point, to: Point, flight = PROJECTILE_TICKS): void {
    this.shots.push({ tick, from, to, flight });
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
      const pieces = boltPieces({ look: this.look, from: shot.from, to: shot.to, age, flight: shot.flight, low: this.host.low });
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
