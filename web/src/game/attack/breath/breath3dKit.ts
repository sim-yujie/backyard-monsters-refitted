import { Assets, Container, Rectangle, Sprite, Texture } from "pixi.js";
import type { Point } from "@/game/yard/YardGrid";
import { monsterSheetLevel, type Quality } from "@/game/quality";
import { artUrl } from "../../../artUrl";
import { type BreathCaster, JET_HOLD_MS, JET_LANDS_MS, korathMouth } from "./breathJet";
import type { Breath3dTakeId } from "./breath3dPicker";

/**
 * The shared kit of Korath's Blender 3D Breath of Fire (neon, Dec 2026): the piece types, the drawing helpers,
 * and the Pixi player ({@link Breath3dFx}) that plays one take. Each take lives in its own module so a
 * production build carries only the one players get: Take C, the Inferno Plume (`breath3dC.ts`, owner 5 Dec
 * 2026: it replaces the painted jet in the Modern look). Takes A, B and D (`breath3d.ts`) are reached only
 * through the dev-only `?breath3d=` picker.
 */

const MS_PER_TICK = 1000 / 80;

/** Fast fade window when Korath starts a new breath while the previous tail still lingers. */
export const BREATH3D_CUT_MS = 110;

export type Breath3dCell = readonly [number, number, number, number, number, number, number];
export interface Breath3dAtlas {
  readonly size: readonly [number, number];
  readonly cells: Readonly<Record<string, Breath3dCell>>;
}


/** Quality-aware atlas URL wrapped in `artUrl()` so CDN routing and CI checks always pass. */
export const breath3dSheetUrl = (take: Breath3dTakeId, level: Quality): string =>
  artUrl(
    `/assets/fx/korath-breath3d/${take}.modern${level === "high" ? "" : level === "medium" ? "@0.5x" : "@0.25x"}.webp`,
  );

export type Breath3dLayer = "air" | "ground" | "underCaster" | "behindFlyer" | "frontFlyer";

export interface Breath3dPiece {
  readonly cell: string;
  readonly layer: Breath3dLayer;
  readonly x: number;
  readonly y: number;
  readonly rotation: number;
  readonly scaleX: number;
  readonly scaleY: number;
  readonly alpha: number;
  readonly add: boolean;
  readonly pivotX: number;
  readonly pivotY: number;
}

export interface Breath3dMoment {
  readonly level: number;
  readonly mouth: Point;
  readonly target: Point;
  /** Ground point directly beneath the flying target (for Take D's burning lava drips & puddles). */
  readonly targetGround?: Point;
  readonly ageMs: number;
  readonly hidden?: boolean;
  readonly low?: boolean;
  readonly seed?: number;
  readonly cutMs?: number;
  /** Optional pace multiplier (>1 stretches timing for slower preview films; 1.0 in game today). */
  readonly pace?: number;
}

/** One take: its atlas, its pieces at a moment, and its timing. */
export interface Breath3dTake {
  readonly id: Breath3dTakeId;
  readonly atlas: Breath3dAtlas;
  readonly pieces: (moment: Breath3dMoment) => Breath3dPiece[];
  /** Its whole visual life in real ms. */
  readonly lastsMs: number;
  /** Visual pace multiplier (1.0 = the jet's 120 ms reach). */
  readonly pace: number;
  /** Battle ticks from the swing until its impact reaches the flyer. */
  readonly hitTicks: number;
  /** Battle ticks Korath holds his breath pose, when not the jet's. */
  readonly beatTicks?: number;
  /** Past this many real ms a shot is no longer cut short by the next breath: only its tail is left. */
  readonly tailStartMs?: number;
}

export const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
export const smooth = (x: number): number => {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
};
export const backOut = (x: number, s = 1.4): number => {
  const t = clamp01(x);
  return 1 + (s + 1) * (t - 1) ** 3 + s * (t - 1) ** 2;
};
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const win = (t: number, a: number, ms: number): number => (t - a) / ms;
export const pulse = (t: number, a: number, b: number, fin: number, fout: number): number =>
  t < a || t > b ? 0 : Math.min(smooth(win(t, a, fin)), 1 - smooth(win(t, b - fout, fout)));
export const noise = (seed: number): number => {
  const x = Math.sin(seed * 12.9898) * 43758.5453;
  return x - Math.floor(x);
};
export const levelOf = (level: number): number => Math.min(6, Math.max(4, Math.round(level)));

export const LEVEL_SCALE: Readonly<Record<number, number>> = { 4: 0.80, 5: 0.98, 6: 1.16 };

export class Painter {
  readonly out: Breath3dPiece[] = [];
  constructor(private readonly atlas: Breath3dAtlas) {}

  w(cell: string): number {
    const c = this.atlas.cells[cell];
    return c ? c[2] * c[6] : 1;
  }

  h(cell: string): number {
    const c = this.atlas.cells[cell];
    return c ? c[3] * c[6] : 1;
  }

  put(
    cell: string,
    layer: Breath3dLayer,
    p: Point,
    rotation: number,
    sx: number,
    sy: number,
    alpha: number,
    add = false,
  ): void {
    const c = this.atlas.cells[cell];
    if (!c || alpha <= 0.005 || sx === 0 || sy === 0) return;
    this.out.push({
      cell,
      layer,
      x: p.x,
      y: p.y,
      rotation,
      scaleX: sx * c[6],
      scaleY: sy * c[6],
      alpha: Math.min(1, alpha),
      add,
      pivotX: c[4],
      pivotY: c[5],
    });
  }

  /** Draws `cell` scaled so its longest dimension is `px` game pixels (preserving aspect ratio). */
  sized(
    cell: string,
    layer: Breath3dLayer,
    p: Point,
    rotation: number,
    px: number,
    alpha: number,
    opts: { add?: boolean; flipY?: boolean; aspectX?: number; aspectY?: number } = {},
  ): void {
    const base = Math.max(this.w(cell), this.h(cell));
    const s = px / Math.max(1, base);
    this.put(
      cell,
      layer,
      p,
      rotation,
      s * (opts.aspectX ?? 1),
      s * (opts.aspectY ?? 1) * (opts.flipY ? -1 : 1),
      alpha,
      opts.add ?? false,
    );
  }
}

export interface SpanGeom {
  dx: number;
  dy: number;
  span: number;
  ang: number;
  ux: number;
  uy: number;
  at: (along: number, side?: number) => Point;
}

export function spanGeometry(mouth: Point, target: Point, nearStop = 8): SpanGeom | null {
  let dx = target.x - mouth.x;
  let dy = target.y - mouth.y;
  const d0 = Math.hypot(dx, dy);
  if (d0 < 1) return null;
  const near = Math.min(nearStop, d0 * 0.18);
  dx -= (dx / d0) * near;
  dy -= (dy / d0) * near;
  const span = Math.hypot(dx, dy);
  const ux = dx / span;
  const uy = dy / span;
  const ang = Math.atan2(dy, dx);
  return {
    dx,
    dy,
    span,
    ang,
    ux,
    uy,
    at: (along: number, side = 0): Point => ({
      x: mouth.x + ux * along - uy * side,
      y: mouth.y + uy * along + ux * side,
    }),
  };
}

/** A take's pieces at `moment`, faded out over {@link BREATH3D_CUT_MS} once cut short by the next breath. */
export function takePieces(take: Breath3dTake, moment: Breath3dMoment): Breath3dPiece[] {
  const raw = take.pieces(moment);
  const cut = moment.cutMs;
  if (cut === undefined) return raw;
  const fade = 1 - smooth(win(moment.ageMs, cut, BREATH3D_CUT_MS));
  if (fade <= 0) return [];
  return raw.map((piece) => ({ ...piece, alpha: piece.alpha * fade })).filter((piece) => piece.alpha > 0.005);
}

/* ── Pixi player ───────────────────────────────────────────────────────── */

export interface Breath3dHost {
  air(): Container;
  ground(): Container;
  depth(): Container;
  caster(id: number): BreathCaster | null;
  target(id: number): Point | null;
  targetGround(id: number): Point | null;
  zFlyer(id: number): number | null;
  readonly classic: boolean;
  readonly low: boolean;
  readonly quality?: Quality;
  readonly load?: (url: string) => Promise<Texture>;
}

interface Live3d {
  readonly tick: number;
  readonly caster: number;
  readonly target: number;
  readonly level: number;
  readonly seed: number;
  lastMouth: Point | null;
  lastTarget: Point;
  lastTargetGround: Point | null;
  hidden: boolean;
  cutMs?: number;
}

export class Breath3dFx {
  private sheet: Texture | null = null;
  private loading = false;
  failed = false;
  private readonly textures = new Map<string, Texture>();
  private readonly shots: Live3d[] = [];
  private readonly airRoot = new Container();
  private readonly groundRoot = new Container();
  private readonly sprites: Sprite[] = [];
  private used = 0;
  private seed = 1;

  constructor(
    readonly def: Breath3dTake,
    private readonly host: Breath3dHost,
  ) {
    this.airRoot.eventMode = "none";
    this.groundRoot.eventMode = "none";
  }

  preload(): void {
    if (!this.host.classic) this.load();
  }

  get ready(): boolean {
    if (this.host.classic) return false;
    this.load();
    return this.sheet !== null;
  }

  /** Which take this plays. */
  get take(): Breath3dTakeId {
    return this.def.id;
  }

  /** Battle ticks from swing until this take's visual impact reaches the flyer. */
  get hitTicks(): number {
    return this.def.hitTicks;
  }

  /** Optional longer pose-hold ticks while active flame pours out of Korath's jaws (Take C slow pace). */
  get beatTicks(): number | undefined {
    return this.def.beatTicks;
  }

  private load(): void {
    if (this.sheet || this.loading || this.failed) return;
    this.loading = true;
    const load = this.host.load ?? ((url: string) => Assets.load<Texture>({ src: url, data: { autoGenerateMipmaps: true } }));
    load(breath3dSheetUrl(this.take, this.host.quality ?? monsterSheetLevel())).then(
      (texture) => {
        this.sheet = texture;
        this.loading = false;
      },
      (error: unknown) => {
        this.failed = true;
        this.loading = false;
        console.warn(`Korath breath3d (${this.take}) art did not load; falling back.`, error);
      },
    );
  }

  private texture(cell: string): Texture | null {
    if (!this.sheet) return null;
    let texture = this.textures.get(cell);
    if (!texture) {
      const c = this.def.atlas.cells[cell];
      if (!c) return null;
      texture = new Texture({ source: this.sheet.source, frame: new Rectangle(c[0], c[1], c[2], c[3]) });
      this.textures.set(cell, texture);
    }
    return texture;
  }

  breathe(tick: number, caster: number, target: number, level: number, to: Point): void {
    for (const shot of this.shots) {
      if (shot.caster === caster && shot.cutMs === undefined && tick > shot.tick) {
        const elapsedMs = (tick - shot.tick) * MS_PER_TICK;
        // For Take C's slow plume, once the throat flare has ended (>760 ms) only rising cooling ash
        // remains over the flyer; let that smoke tail finish dissipating naturally instead of clipping it
        // if the next breath comes before it is done (a sped-up Korath).
        if (this.def.tailStartMs === undefined || elapsedMs < this.def.tailStartMs) {
          shot.cutMs = elapsedMs;
        }
      }
    }
    this.shots.push({
      tick,
      caster,
      target,
      level,
      seed: this.seed++,
      lastMouth: null,
      lastTarget: to,
      lastTargetGround: this.host.targetGround(target),
      hidden: false,
    });
  }

  update(shown: number): void {
    this.used = 0;
    if (this.shots.length > 0 || this.sprites.length > 0) {
      const air = this.host.air();
      if (this.airRoot.parent !== air || air.children[air.children.length - 1] !== this.airRoot) air.addChild(this.airRoot);
      const ground = this.host.ground();
      if (this.groundRoot.parent !== ground) ground.addChild(this.groundRoot);
    }
    const maxMs = this.def.lastsMs;
    const pace = this.def.pace;
    const mouthHoldMs = JET_HOLD_MS * pace;
    const targetTrackMs = (JET_LANDS_MS + 40) * pace;
    let keep = 0;
    for (const shot of this.shots) {
      const ageMs = (shown - shot.tick) * MS_PER_TICK;
      if (ageMs > maxMs || (shot.cutMs !== undefined && ageMs > shot.cutMs + BREATH3D_CUT_MS)) continue;
      this.shots[keep++] = shot;
      if (ageMs < 0) continue;

      const caster = this.host.caster(shot.caster);
      let body: Container | null = null;
      if (caster && (ageMs <= mouthHoldMs || !shot.lastMouth)) {
        const m = korathMouth(caster.level, "modern", caster.column, caster.frame);
        shot.lastMouth = { x: caster.feet.x + m.x, y: caster.feet.y + m.y };
        shot.hidden = m.hidden;
        body = caster.body;
      }
      if (ageMs <= targetTrackMs) {
        const to = this.host.target(shot.target);
        if (to) shot.lastTarget = to;
        const tg = this.host.targetGround(shot.target);
        if (tg) shot.lastTargetGround = tg;
      }
      if (!shot.lastMouth) continue;
      const zFlyer = this.host.zFlyer(shot.target);

      const pieces = takePieces(this.def, {
        level: shot.level,
        mouth: shot.lastMouth,
        target: shot.lastTarget,
        ...(shot.lastTargetGround ? { targetGround: shot.lastTargetGround } : {}),
        ageMs,
        hidden: shot.hidden && body !== null,
        low: this.host.low,
        seed: shot.seed,
        ...(shot.cutMs !== undefined ? { cutMs: shot.cutMs } : {}),
      });
      for (const p of pieces) this.draw(p, body, zFlyer);
    }
    this.shots.length = keep;
    for (let i = this.used; i < this.sprites.length; i += 1) this.sprites[i]!.visible = false;
  }

  private draw(p: Breath3dPiece, body: Container | null, zFlyer: number | null): void {
    const texture = this.texture(p.cell);
    if (!texture) return;
    let sprite = this.sprites[this.used];
    if (!sprite) {
      sprite = new Sprite(Texture.EMPTY);
      sprite.eventMode = "none";
      this.sprites.push(sprite);
    }
    this.used += 1;

    let parent: Container = this.airRoot;
    let z = 0;
    if (p.layer === "ground") {
      parent = this.groundRoot;
    } else if (p.layer === "underCaster" && body?.parent) {
      parent = body.parent;
      z = body.zIndex - 0.5;
    } else if ((p.layer === "behindFlyer" || p.layer === "frontFlyer") && zFlyer !== null) {
      parent = this.host.depth();
      z = p.layer === "behindFlyer" ? zFlyer - 0.4 : zFlyer + 0.4;
    }

    if (sprite.parent !== parent) parent.addChild(sprite);
    sprite.zIndex = z;
    sprite.texture = texture;
    sprite.anchor.set(p.pivotX / texture.frame.width, p.pivotY / texture.frame.height);
    sprite.position.set(p.x, p.y);
    sprite.rotation = p.rotation;
    sprite.scale.set(p.scaleX, p.scaleY);
    sprite.alpha = p.alpha;
    sprite.blendMode = p.add ? "add" : "normal";
    sprite.visible = true;
  }

  clear(): void {
    this.shots.length = 0;
    for (const sprite of this.sprites) sprite.visible = false;
  }

  destroy(): void {
    for (const sprite of this.sprites) sprite.destroy();
    this.sprites.length = 0;
    this.airRoot.destroy();
    this.groundRoot.destroy();
    for (const texture of this.textures.values()) texture.destroy(false);
    this.textures.clear();
  }
}
