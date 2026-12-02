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

/**
 * Which painted bolt: `streak` is round 1 (the light painting above, the default); the others are round 2's
 * champion designs (2 Dec 2026), each a full-colour painting per look, chosen with `?fomorbolt=<design>` while the
 * owner picks one. See {@link DESIGNS}.
 */
export const BOLT_DESIGNS = ["streak", "lance", "void", "shard", "maw"] as const;
export type BoltDesign = (typeof BOLT_DESIGNS)[number];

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

/* ── Round 2: full-colour designs ──────────────────────────────────────── */

/** How one look of a round-2 design is laid: its own painting, untinted, over a dark copy of itself. */
interface SolidLook {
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

interface SolidDesign {
  /** World px at 100% zoom the painting's fitted extent spans (the cut fits each part's widest side to FIT). */
  readonly drawn: Readonly<Record<BoltPart, number>>;
  /** Painted launch columns played, two ticks each (over before his next spit). */
  readonly launchFrames: readonly number[];
  readonly looks: Readonly<Record<BoltLook, SolidLook>>;
}

/**
 * Round 2's designs. The cut (`art-samples/fomor-bolt2/tools/cut2.py`) lays every painting the same way: the bolt
 * nose to the right with its nose at the fitted extent's right edge, the launch with its root (where it leaves the
 * mouth) at the extent's left edge, the impact centred. So the code anchors the bolt at its nose and the launch at
 * its root, and nothing is drawn behind his mouth.
 */
export const DESIGNS: Readonly<Record<Exclude<BoltDesign, "streak">, SolidDesign>> = {
  lance: {
    // neon r2 + r3 (2 Dec 2026): bolt ~17% shorter so quick spits do not chain tail to tip; burst ~10% smaller.
    drawn: { bolt: 48, launch: 30, impact: 54 },
    launchFrames: [1, 2, 3, 4],
    looks: {
      modern: { ink: 0x1a0420, inkAlpha: 0.7, inkScale: { along: 1.06, across: 1.2 }, glow: { tint: 0xff4fd8, alpha: 0.22 }, launchLead: 9 },
      classic: { ink: 0x2a0c24, inkAlpha: 0.55, inkScale: { along: 1.05, across: 1.15 }, launchLead: 9 },
    },
  },
  void: {
    // neon r2 (2 Dec 2026): orb and burst ~15% smaller so quick spits breathe and the burst does not swallow the roof.
    drawn: { bolt: 44, launch: 30, impact: 54 },
    launchFrames: [1, 2, 3, 4],
    looks: {
      modern: { ink: 0x14031c, inkAlpha: 0.6, inkScale: { along: 1.06, across: 1.12 }, glow: { tint: 0xd94cff, alpha: 0.2 }, launchLead: 9 },
      classic: { ink: 0x24102a, inkAlpha: 0.5, inkScale: { along: 1.05, across: 1.1 }, launchLead: 9 },
    },
  },
  shard: {
    // neon r3 (2 Dec 2026): bolt and burst ~10% smaller so quick spits separate.
    drawn: { bolt: 52, launch: 30, impact: 54 },
    launchFrames: [1, 2, 3, 4],
    looks: {
      modern: { ink: 0x1a0420, inkAlpha: 0.65, inkScale: { along: 1.06, across: 1.18 }, glow: { tint: 0xc060ff, alpha: 0.22 }, launchLead: 9 },
      classic: { ink: 0x2a0c24, inkAlpha: 0.5, inkScale: { along: 1.05, across: 1.12 }, launchLead: 9 },
    },
  },
  maw: {
    // neon r3 (2 Dec 2026): bite burst and launch crescent ~17% smaller so the bite does not swallow the roof.
    drawn: { bolt: 54, launch: 25, impact: 52 },
    launchFrames: [1, 2, 3, 4],
    looks: {
      modern: { ink: 0x1a0420, inkAlpha: 0.65, inkScale: { along: 1.05, across: 1.12 }, glow: { tint: 0xff4fd8, alpha: 0.2 }, launchLead: 9 },
      classic: { ink: 0x2a0c24, inkAlpha: 0.5, inkScale: { along: 1.04, across: 1.1 }, launchLead: 9 },
    },
  },
};

/** The sheet a design draws in a look: an art path, fetched through `artUrl` where the sheet loads. */
export const sheetUrl = (design: BoltDesign, look: BoltLook): string =>
  design === "streak"
    ? "/assets/fx/fomorbolt.webp" // art path, not fetched
    : `/assets/fx/fomorbolt-${design}-${look}.webp`; // art path, not fetched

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
  /** Which painting (round 1's streak when left out). */
  readonly design?: BoltDesign;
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
  if (moment.design && moment.design !== "streak") return solidPieces(moment, DESIGNS[moment.design]);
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

/**
 * One round-2 piece: the dark under-copy, the painting itself (untinted), and in Modern the added glow. `at` is
 * the sprite's centre. A piece heading left is mirrored top to bottom, so its lit side and a maw's fangs stay
 * the right way up.
 */
const laySolid = (
  out: BoltPiece[],
  style: SolidLook,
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

const solidPieces = (moment: BoltMoment, design: SolidDesign): BoltPiece[] => {
  const { look, from, to, age } = moment;
  const flight = moment.flight ?? PROJECTILE_TICKS;
  const low = moment.low === true;
  const style = design.looks[look];
  const out: BoltPiece[] = [];
  if (age < 0 || age >= boltLasts(flight)) return out;
  const path = Math.atan2(to.y - from.y, to.x - from.x);
  const launch = Math.floor(age / LAUNCH_FRAME_TICKS);
  if (launch < design.launchFrames.length) {
    // Root at the lead in front of his mouth, the flash reaching on along the path.
    const reach = style.launchLead + design.drawn.launch / 2;
    const at = { x: from.x + Math.cos(path) * reach, y: from.y + Math.sin(path) * reach };
    laySolid(out, style, low, "launch", design.launchFrames[launch]!, at, path, design.drawn.launch / FIT);
  }
  if (age < flight) {
    // The nose flies the shot's arc from a little in front of his mouth (so the tail starts at the mouth, never
    // behind it) and lands on the target on the landing tick; the body trails it, squashed until it is clear
    // of the mouth.
    const length = design.drawn.bolt;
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
    laySolid(out, style, low, "bolt", frame, at, heading, length / FIT, along);
    return out;
  }
  const impact = Math.floor(((age - flight) * MS_PER_TICK) / IMPACT_FRAME_MS);
  if (impact < IMPACT_FRAMES) laySolid(out, style, low, "impact", impact, to, 0, design.drawn.impact / FIT);
  return out;
};

/* ── The switch for filming ────────────────────────────────────────────── */

/**
 * `?fomorbolt=old` draws today's orb instead (filming the before and after); `?fomorbolt=lance|void|shard|maw` one
 * of round 2's designs; anything else round 1's streak.
 */
export const fomorBoltDesignFrom = (search: string): BoltDesign | null => {
  try {
    const asked = new URLSearchParams(search).get("fomorbolt")?.toLowerCase();
    if (asked === "old") return null;
    return BOLT_DESIGNS.find((design) => design === asked) ?? "streak";
  } catch {
    return "streak";
  }
};

export const fomorBoltDesign = (): BoltDesign | null => {
  try {
    return fomorBoltDesignFrom(window.location.search);
  } catch {
    return "streak";
  }
};

export const paintedFomorBoltFrom = (search: string): boolean => fomorBoltDesignFrom(search) !== null;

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
  /** Which painting (round 1's streak when left out). */
  readonly design?: BoltDesign;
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
  private readonly design: BoltDesign;

  constructor(private readonly host: FomorBoltHost) {
    this.look = host.classic ? "classic" : "modern";
    this.design = host.design ?? "streak";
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
    load(artUrl(sheetUrl(this.design, this.look))).then(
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
      const pieces = boltPieces({
        look: this.look,
        from: shot.from,
        to: shot.to,
        age,
        flight: shot.flight,
        low: this.host.low,
        design: this.design,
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
