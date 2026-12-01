import { Assets, type Container, Rectangle, Sprite, Texture } from "pixi.js";
import type { Point } from "@/game/yard/YardGrid";
import { artUrl } from "../../../artUrl";
import atlasData from "./breathAtlas.json";
import mouthData from "./korathMouth.json";

/**
 * Korath's Breath of Fire as a painted jet (owner, 1 Dec 2026: a breath jet, not a spat fireball): a heavy cone
 * of molten fire from his mouth to the flyer he swings at, one per swing. Two painted takes are on trial behind
 * the address switch `?breath=a|b` (a = Cinder-Wedge, b = Magma Furnace Torrent); without it the flyer-shot
 * placeholder ball is drawn as before.
 *
 * The pieces are colour paintings, one atlas per take and look (`/assets/fx/breath/<take>.<look>.webp`, cut by
 * `art-samples/breath-jet/kit/build_atlas.py`), drawn as they are: this code only places, turns, scales and fades
 * them, so they do not go through the Lab effects' tint system. The jet is rooted at Korath's mouth, measured per
 * level, look, heading and attack frame (`korathMouth.json`, art-samples/breath-jet/anchors/mouth-anchors.md),
 * and follows the frame he is drawn on. Drawing only: the hit, its timing and its damage are the engine's.
 */

export type BreathTake = "a" | "b";
export type BreathLook = "modern" | "classic";

const pageSearch = (): string => (typeof location === "undefined" ? "" : location.search);

/** The painted take the address asks for (`?breath=a` or `?breath=b`), or null for the placeholder. */
export const breathTake = (search: string = pageSearch()): BreathTake | null => {
  const value = new URLSearchParams(search).get("breath");
  return value === "a" || value === "b" ? value : null;
};

/* ── Timing (ms after the swing) ───────────────────────────────────────── */

/** The jet reaches the flyer: the flyer's number waits for this. */
export const JET_LANDS_MS = 120;
/** Everything holds at full strength until here, then thins and fades. */
export const JET_HOLD_MS = 300;
/** Gone (neon, in-game footage: a fade over 100 ms, not 150, so the jet does not outlast the breath pose). */
export const JET_DIES_MS = 400;
const MS_PER_TICK = 1000 / 80;
/** The same in battle ticks, for `FLYER_SHOT_LOOKS`-style looks. */
export const JET_LANDS_TICKS = Math.round(JET_LANDS_MS / MS_PER_TICK);
export const JET_LASTS_TICKS = Math.round(JET_DIES_MS / MS_PER_TICK);

/* ── Each take's numbers (neon's rounds b2 and b3, art-samples/breath-jet/neon) ── */

interface Tune {
  /** World px across the cone's far end, by level. */
  readonly far: Readonly<Record<number, number>>;
  /** The far width at a short (caged) span, as a share of `far`. */
  readonly cagedCap: number;
  /** Cone painting by level (the wedge has a smaller one for level 4). */
  readonly cone: Readonly<Record<number, string>>;
  readonly billows: Readonly<Record<number, number>>;
  readonly smoke: Readonly<Record<number, number>>;
  readonly smokeSize: number;
  readonly smokeAlpha: number;
  readonly embers: Readonly<Record<number, number>>;
  readonly splashes: readonly string[];
  readonly splashXY: readonly [number, number];
  readonly splashAlpha: number;
  /** World px the burst sits back from the flyer toward Korath. */
  readonly splashBack: number;
  /** World px the mouth flare sits inside his jaw, and its size. */
  readonly mouthIn: number;
  readonly mouthSize: number;
  /** The most a cone painting is squashed along its length at a short span. */
  readonly squashShort: number;
}

const TUNES: Readonly<Record<BreathTake, Tune>> = {
  a: {
    // neon, in-game footage (neon/c1): thicker, it read as a thin torch beam; thinner again at short spans
    far: { 4: 32, 5: 46, 6: 62 },
    cagedCap: 0.7,
    cone: { 4: "cone4", 5: "cone6", 6: "cone6" },
    billows: { 4: 0, 5: 0, 6: 0 },
    smoke: { 4: 0, 5: 2, 6: 3 },
    smokeSize: 0.62,
    smokeAlpha: 0.48,
    embers: { 4: 1, 5: 1, 6: 2 },
    splashes: ["splash-a"],
    splashXY: [0.75, 0.75],
    splashAlpha: 0.72,
    splashBack: 10,
    mouthIn: 6,
    mouthSize: 0.85,
    squashShort: 1.6,
  },
  b: {
    // neon, in-game footage: a little narrower, and a smaller, fainter burst set further back, so a side-on
    // defending shot no longer buries Fomor's face
    far: { 4: 24, 5: 33, 6: 44 },
    cagedCap: 0.72,
    cone: { 4: "cone", 5: "cone", 6: "cone" },
    billows: { 4: 0, 5: 1, 6: 2 },
    smoke: { 4: 0, 5: 2, 6: 3 },
    smokeSize: 0.72,
    smokeAlpha: 0.22,
    embers: { 4: 1, 5: 2, 6: 2 },
    splashes: ["splash-a", "splash-b"],
    splashXY: [0.66, 0.76],
    splashAlpha: 0.65,
    splashBack: 20,
    mouthIn: 2,
    mouthSize: 1,
    squashShort: 1.4,
  },
};
const MOUTH_BY_LEVEL: Readonly<Record<number, number>> = { 4: 0.9, 5: 1, 6: 1.2 };
const SPLASH_BY_LEVEL: Readonly<Record<number, number>> = { 4: 0.85, 5: 1, 6: 1.18 };
const EMBER_BY_LEVEL: Readonly<Record<number, number>> = { 4: 0.8, 5: 1, 6: 1.2 };
/** Below this span (world px) the jet is a short one: a thinner cone, a smaller burst, a bigger mouth flare. */
export const SHORT_SPAN = 65;
/** The most a cone is squashed along its length at a longer span. */
export const MAX_SQUASH = 1.6;
/** The cone crops stored in the atlas: the share of the painting's length each keeps, from its wide front. */
const KEEPS = [30, 45, 65, 100] as const;
/** The jet stops this far short of the flyer's middle, on its near side (world px, at most a fifth of the span). */
const NEAR_SIDE = 10;

type Cells = Readonly<Record<string, readonly number[]>>;
interface AtlasLook {
  readonly size: readonly number[];
  readonly cells: Cells;
  readonly pivots: Cells;
}
const ATLAS = atlasData as unknown as Readonly<Record<BreathTake, Readonly<Record<BreathLook, AtlasLook>>>>;

/* ── Korath's mouth ─────────────────────────────────────────────────────── */

type MouthTable = Readonly<
  Record<string, Readonly<Record<string, Readonly<Record<string, { hidden: boolean; frames: readonly (readonly number[])[] }>>>>>
>;
const MOUTH = mouthData as unknown as MouthTable;

/**
 * Where Korath's mouth is, from his feet (world px), at `level` (4-6), in `look`, facing sheet `column` (0-15),
 * on attack frame `frame` (0-9; anything else, as when he walks, reads his rest pose), and whether it is hidden
 * (he faces away, so the jet's root is drawn behind him).
 */
export function korathMouth(level: number, look: BreathLook, column: number, frame: number): { x: number; y: number; hidden: boolean } {
  const byLevel = MOUTH[String(Math.min(6, Math.max(4, Math.round(level))))]!;
  const row = byLevel[look]![String(((Math.round(column) % 16) + 16) % 16)]!;
  const f = frame >= 0 && frame < row.frames.length ? Math.floor(frame) : 0;
  const p = row.frames[f]!;
  return { x: p[0]!, y: p[1]!, hidden: row.hidden };
}

/* ── The jet's pieces at one moment (pure: tests read this) ─────────────── */

export interface JetPiece {
  /** Atlas cell. */
  readonly cell: string;
  /** World point the cell's pivot sits on. */
  readonly x: number;
  readonly y: number;
  readonly rotation: number;
  /** Scale along the cell's x (the jet's length) and across it. */
  readonly scaleX: number;
  readonly scaleY: number;
  readonly alpha: number;
  readonly blend: "normal" | "add";
  /** Drawn behind Korath (the mouth flare and cone when his mouth is hidden). */
  readonly under: boolean;
  /** The pivot inside the cell, px. */
  readonly pivotX: number;
  readonly pivotY: number;
}

const smooth = (x: number): number => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};
const noise = (seed: number): number => {
  const x = Math.sin(seed * 12.9898) * 43758.5453;
  return x - Math.floor(x);
};

export interface JetMoment {
  readonly take: BreathTake;
  readonly look: BreathLook;
  readonly level: number;
  readonly mouth: Point;
  readonly target: Point;
  /** ms since the swing. */
  readonly ageMs: number;
  /** Behind his body (the mouth is hidden on this heading). */
  readonly hidden?: boolean;
  /** Reduce effects: the cone, mouth flare and burst only. */
  readonly low?: boolean;
}

/** The cone crop to draw for a drawn length : far width of `want`, squashed no more than `squash`. */
export function coneCrop(take: BreathTake, look: BreathLook, base: string, want: number, squash: number): { cell: string; w: number; h: number } {
  const cells = ATLAS[take][look].cells;
  const full = cells[`${base}@100`]!;
  const fullW = full[2]!;
  const h = full[3]!;
  // The longest crop that is squashed no more than `squash` (a shorter one is squashed more); the shortest
  // crop when even it is too long.
  const need = Math.min(fullW, squash * want * h);
  let best = `${base}@${KEEPS[0]}`;
  for (const keep of [...KEEPS].reverse()) {
    const cell = cells[`${base}@${keep}`];
    if (cell && cell[2]! <= need * 1.02) {
      best = `${base}@${keep}`;
      break;
    }
  }
  const c = cells[best]!;
  return { cell: best, w: c[2]!, h: c[3]! };
}

/** Every piece of the jet at `moment`, in draw order. */
export function jetPieces(moment: JetMoment): JetPiece[] {
  const { take, look, mouth, ageMs: t, hidden = false, low = false } = moment;
  const level = Math.min(6, Math.max(4, Math.round(moment.level)));
  const U = TUNES[take];
  const atlas = ATLAS[take][look];
  const out: JetPiece[] = [];
  if (t < 0 || t > JET_DIES_MS) return out;
  let dx = moment.target.x - mouth.x;
  let dy = moment.target.y - mouth.y;
  const d0 = Math.hypot(dx, dy);
  if (d0 < 1) return out;
  const near = Math.min(NEAR_SIDE, d0 * 0.2);
  dx -= (dx / d0) * near;
  dy -= (dy / d0) * near;
  const span = Math.hypot(dx, dy);
  const ang = Math.atan2(dy, dx);
  const ux = dx / span;
  const uy = dy / span;
  const at = (along: number, side = 0): Point => ({ x: mouth.x + ux * along - uy * side, y: mouth.y + uy * along + ux * side });
  const short = span < SHORT_SPAN;
  const far = U.far[level]! * (short ? U.cagedCap : 1);
  const front = smooth(t / JET_LANDS_MS);
  const grow = 0.65 + 0.35 * smooth(t / 130);
  const death = 1 - smooth((t - JET_HOLD_MS) / (JET_DIES_MS - JET_HOLD_MS));
  const thin = 1 - 0.6 * smooth((t - JET_HOLD_MS) / (JET_DIES_MS - JET_HOLD_MS));
  const flick = Math.floor(t / 60) % 2;
  const piece = (cell: string, p: Point, rotation: number, sx: number, sy: number, alpha: number, extra: Partial<JetPiece> = {}): void => {
    const pv = atlas.pivots[cell];
    if (!pv || alpha <= 0.003) return;
    out.push({ cell, x: p.x, y: p.y, rotation, scaleX: sx, scaleY: sy, alpha, blend: "normal", under: false, pivotX: pv[0]!, pivotY: pv[1]!, ...extra });
  };
  const size = (cell: string): number => {
    const c = atlas.cells[cell];
    return c ? Math.max(c[2]!, c[3]!) : 1;
  };

  // billows behind the cone (the torrent)
  if (!low) {
    const n = U.billows[level]!;
    for (let i = 0; i < n; i += 1) {
      const f = 0.5 + (0.4 * (i + 0.5)) / n;
      if (f > front) break;
      const cell = i % 2 === (flick ? 1 : 0) ? "billow-a" : "billow-b";
      const k = (far * (0.45 + 0.3 * f)) / size(cell);
      piece(cell, at(span * f, i % 2 === 0 ? 8 : -8), ang, k, k, 0.65 * death);
    }
  }
  // the cone, from the mouth to the front: never squashed more than the take allows
  const reach = Math.max(4, span * front);
  const crop = coneCrop(take, look, `${U.cone[level]}-${flick ? "b" : "a"}`, reach / far, short ? U.squashShort : MAX_SQUASH);
  const coneScaleY = (far / crop.h) * thin * grow;
  piece(crop.cell, mouth, ang, reach / crop.w, coneScaleY, death, { under: hidden });
  if (level >= 6 && look === "modern" && !low) {
    piece(crop.cell, mouth, ang, reach / crop.w, coneScaleY, 0.18 * death, { under: hidden, blend: "add" });
  }
  // the mouth flare over the cone's root
  if (t < JET_HOLD_MS + 60) {
    const boost = (t < JET_LANDS_MS ? 1.1 : 1) * (short ? 1.15 : 1);
    const k = (22 * MOUTH_BY_LEVEL[level]! * U.mouthSize * boost * Math.min(1, 0.6 + span / 110)) / size("mouth");
    piece("mouth", at(-U.mouthIn), ang, k, k, smooth(t / 20) * (1 - smooth((t - JET_HOLD_MS) / 60)), { under: hidden });
  }
  // smoke: a few puffs from the landing, turned, drifting up, gone by 390 ms
  if (!low) {
    const n = U.smoke[level]!;
    for (let i = 0; i < n; i += 1) {
      const t0 = JET_LANDS_MS + 10 + [0, 40, 90][i % 3]!;
      if (t < t0) continue;
      const cell = i % 2 === 0 ? "smoke-a" : "smoke-b";
      const age = smooth((t - t0) / (390 - t0));
      const f = 0.45 + (0.45 * (i + 0.5)) / n;
      const side = (i % 2 === 0 ? 1 : -1) * 0.45 * far * (0.5 + f);
      const k = (far * U.smokeSize * (0.6 + 0.3 * f) * (1 + 0.35 * age)) / size(cell);
      const p = at(span * f, side);
      const alpha = U.smokeAlpha * smooth((t - t0) / 50) * (1 - smooth((t - 300) / 90));
      piece(cell, { x: p.x, y: p.y - 18 * age }, (noise(i * 5 + 1) - 0.5) * 0.98, i % 2 === 0 ? k : -k, k, alpha);
    }
  }
  // the burst on the flyer's near side, and the embers flung past it
  if (t >= JET_LANDS_MS - 10) {
    const cell = U.splashes[flick % U.splashes.length]!;
    const pop = 1.1 - 0.1 * smooth((t - JET_LANDS_MS) / 40);
    const k = (30 * SPLASH_BY_LEVEL[level]! * (short ? 0.75 : 1) * pop) / size(cell);
    const p = at(span - U.splashBack * (short ? 0.6 : 1));
    const alpha = U.splashAlpha * smooth((t - JET_LANDS_MS + 10) / 25) * (1 - smooth((t - JET_HOLD_MS) / 100));
    piece(cell, p, ang, k * U.splashXY[0], k * U.splashXY[1], alpha);
    const flash = 0.45 * (1 - smooth((t - JET_LANDS_MS) / 70));
    if (look === "modern" && !low && flash > 0.01) piece(cell, p, ang, k * U.splashXY[0], k * U.splashXY[1], flash, { blend: "add" });
    if (!low) {
      const fly = smooth((t - JET_LANDS_MS) / 250);
      for (let i = 0; i < U.embers[level]!; i += 1) {
        const ke = ((16 + 4 * i) * EMBER_BY_LEVEL[level]!) / size("embers");
        const side = (6 + 6 * i) * (i % 2 === 0 ? 1 : -1) * (0.6 + fly);
        const emberAlpha = take === "b" ? 0.75 : 1;
        piece("embers", at(span + 4 + 26 * fly, side), ang + (i % 2 === 0 ? 0.3 : -0.3), ke * (take === "b" ? 0.7 : 1), ke, emberAlpha * (1 - smooth((t - JET_LANDS_MS - 160) / 160)));
      }
    }
  }
  return out;
}

/* ── The player ─────────────────────────────────────────────────────────── */

export interface BreathCaster {
  readonly feet: Point;
  /** The sheet column he is drawn facing, and the attack frame shown (0-9), or -1 off the attack cycle. */
  readonly column: number;
  readonly frame: number;
  readonly level: number;
  /** His drawn body, for drawing the jet's root behind him when his mouth is hidden. */
  readonly body: Container | null;
}

export interface BreathHost {
  air(): Container;
  caster(id: number): BreathCaster | null;
  /** The flyer's drawn point in the air, or null once it is gone. */
  target(id: number): Point | null;
  readonly classic: boolean;
  readonly low: boolean;
}

interface Live {
  readonly tick: number;
  readonly caster: number;
  readonly target: number;
  readonly level: number;
  lastMouth: Point | null;
  lastTarget: Point;
  hidden: boolean;
}

export class BreathJetFx {
  private sheet: Texture | null = null;
  private loading = false;
  failed = false;
  private readonly textures = new Map<string, Texture>();
  private readonly jets: Live[] = [];
  private readonly sprites: Sprite[] = [];
  private used = 0;
  private readonly look: BreathLook;

  constructor(
    private readonly take: BreathTake,
    private readonly host: BreathHost,
  ) {
    this.look = host.classic ? "classic" : "modern";
    // Load at once, so his first breath is already painted (a load started on the first swing missed it).
    this.load();
  }

  /** Whether the atlas is in (asking starts its load); until then the placeholder ball is drawn. */
  get ready(): boolean {
    this.load();
    return this.sheet !== null;
  }

  private load(): void {
    if (this.sheet || this.loading) return;
    this.loading = true;
    Assets.load<Texture>(artUrl(`/assets/fx/breath/${this.take}.${this.look}.webp`)).then(
      (texture) => {
        this.sheet = texture;
      },
      (error: unknown) => {
        this.failed = true;
        console.warn("Breath of Fire art did not load; the plain fireball is drawn.", error);
      },
    );
  }

  private texture(cell: string): Texture | null {
    if (!this.sheet) return null;
    let texture = this.textures.get(cell);
    if (!texture) {
      const c = ATLAS[this.take][this.look].cells[cell];
      if (!c) return null;
      texture = new Texture({ source: this.sheet.source, frame: new Rectangle(c[0]!, c[1]!, c[2]!, c[3]!) });
      this.textures.set(cell, texture);
    }
    return texture;
  }

  /** A swing at a flyer at battle tick `tick`: one jet from `caster`'s mouth to `target`. */
  breathe(tick: number, caster: number, target: number, level: number, to: Point): void {
    this.jets.push({ tick, caster, target, level, lastMouth: null, lastTarget: to, hidden: false });
  }

  /** Draws every live jet at tick `shown` (the clock the creeps are drawn on). */
  update(shown: number): void {
    this.used = 0;
    let keep = 0;
    for (const jet of this.jets) {
      const ageMs = (shown - jet.tick) * MS_PER_TICK;
      if (ageMs > JET_DIES_MS) continue;
      this.jets[keep++] = jet;
      if (ageMs < 0) continue;
      const caster = this.host.caster(jet.caster);
      let body: Container | null = null;
      if (caster && (ageMs <= JET_HOLD_MS || !jet.lastMouth)) {
        // The root follows his drawn mouth while he breathes; once the jet fades it stays put.
        const m = korathMouth(caster.level, this.look, caster.column, caster.frame);
        jet.lastMouth = { x: caster.feet.x + m.x, y: caster.feet.y + m.y };
        jet.hidden = m.hidden;
        body = caster.body;
      }
      const to = this.host.target(jet.target);
      if (to) jet.lastTarget = to;
      if (!jet.lastMouth) continue;
      const pieces = jetPieces({
        take: this.take,
        look: this.look,
        level: jet.level,
        mouth: jet.lastMouth,
        target: jet.lastTarget,
        ageMs,
        hidden: jet.hidden && body !== null,
        low: this.host.low,
      });
      for (const p of pieces) this.draw(p, body);
    }
    this.jets.length = keep;
    for (let i = this.used; i < this.sprites.length; i += 1) this.sprites[i]!.visible = false;
  }

  private draw(p: JetPiece, body: Container | null): void {
    const texture = this.texture(p.cell);
    if (!texture) return;
    let sprite = this.sprites[this.used];
    if (!sprite) {
      sprite = new Sprite(Texture.EMPTY);
      sprite.eventMode = "none";
      this.sprites.push(sprite);
    }
    this.used += 1;
    const parent = p.under && body?.parent ? body.parent : this.host.air();
    if (sprite.parent !== parent) parent.addChild(sprite);
    sprite.zIndex = p.under && body ? body.zIndex - 0.5 : 0;
    sprite.texture = texture;
    sprite.anchor.set(p.pivotX / texture.frame.width, p.pivotY / texture.frame.height);
    sprite.position.set(p.x, p.y);
    sprite.rotation = p.rotation;
    sprite.scale.set(p.scaleX, p.scaleY);
    sprite.alpha = p.alpha;
    sprite.blendMode = p.blend === "add" && !this.host.classic ? "add" : "normal";
    sprite.visible = true;
  }

  /** Forgets every jet (a new battle, or the layer going away). */
  clear(): void {
    this.jets.length = 0;
    for (const sprite of this.sprites) sprite.visible = false;
  }

  destroy(): void {
    for (const sprite of this.sprites) sprite.destroy();
    this.sprites.length = 0;
    for (const texture of this.textures.values()) texture.destroy(false);
    this.textures.clear();
  }
}
