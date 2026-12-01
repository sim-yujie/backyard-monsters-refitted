import { Assets, Container, Rectangle, Sprite, Texture } from "pixi.js";
import type { Point } from "@/game/yard/YardGrid";
import { artUrl } from "../../../artUrl";
import type { FlyerShotLook } from "../creepFx";
import atlasData from "./iceShardAtlas.json";

/**
 * Krampus's Ice Shards as painted pieces (owner, 1 Dec 2026: "for Krampus ice shard, it should have the same wow
 * factor as Korath's breath of fire"): two takes for the owner to pick from in game, behind `?shard=a|b`; without
 * it, today's shard (`FrostBakeFx.shard`) is drawn.
 *
 * - `a`, the Permafrost Lance (neon's direction A, art-samples/ice-shard/neon/d1): a thick cone of glacier ice and
 *   freezing gale stretched from his head to the flyer, a spiked frost crescent clamping on it, then frost fog.
 * - `b`, the Glacier Volley (neon's direction B): a salvo of broad ice stalactites, 3 to 5 by level, flown straight
 *   from his head and each shattering on the flyer.
 *
 * Codex sol painted the pieces on magenta (art-samples/ice-shard/sol), cut and packed by
 * `art-samples/ice-shard/kit/build_atlas.py` into one atlas per take and look
 * (`/assets/fx/iceshard-<take>.<look>.webp`). This code only places, turns, stretches and fades them. Straight
 * from his head to the flyer (owner, 1 Dec 2026). Drawing only: the hit, its timing and its damage are the engine's;
 * the flyer's number waits for {@link ICE_SHARD_LOOKS}`[take].lands`.
 */

export type ShardTake = "a" | "b";
export type ShardLook = "modern" | "classic";

/** The take `?shard=` asks for, or undefined for today's shard. */
export const shardTakeRequested = (search: string): ShardTake | undefined => {
  const asked = new URLSearchParams(search).get("shard")?.trim().toLowerCase();
  return asked === "a" || asked === "b" ? asked : undefined;
};

/** The take this page asks for (any build: drawing only). */
export const pageShardTake = (): ShardTake | undefined =>
  typeof location === "undefined" ? undefined : shardTakeRequested(location.search);

const MS_PER_TICK = 1000 / 80;
const ticksOf = (ms: number): number => Math.round(ms / MS_PER_TICK);

/* ── Timing (ms after the swing) ───────────────────────────────────────── */

/** Take a: the lance's front reaches the flyer. */
export const LANCE_LANDS_MS = 90;
/** Take a: full strength until here, then it breaks up into fog. */
export const LANCE_HOLD_MS = 340;
export const LANCE_DIES_MS = 500;

/** Take b: each stalactite's flight, head to flyer. */
export const VOLLEY_FLIGHT_MS = 170;
/** Take b: one stalactite per this many ms, by level. */
export const VOLLEY_STAGGER: Readonly<Record<number, number>> = { 4: 70, 5: 62, 6: 55 };
/** Take b: stalactites in a volley, by level. */
export const VOLLEY_COUNT: Readonly<Record<number, number>> = { 4: 3, 5: 4, 6: 5 };
/** Take b: a shatter's flipbook. */
export const SHATTER_MS = 170;
const volleyDies = (level: number): number => (VOLLEY_COUNT[level]! - 1) * VOLLEY_STAGGER[level]! + VOLLEY_FLIGHT_MS + SHATTER_MS + 20;

/**
 * How each take is drawn as a flyer shot (`creepFx.ts` `FlyerShotLook`): the flyer's number, tint and bar wait for
 * `lands` (the lance's front, the volley's first stalactite).
 */
export const ICE_SHARD_LOOKS: Readonly<Record<ShardTake, FlyerShotLook>> = {
  a: { form: "jet", lands: ticksOf(LANCE_LANDS_MS), lasts: ticksOf(LANCE_DIES_MS), placeholder: "frostball" },
  b: { form: "travel", lands: ticksOf(VOLLEY_FLIGHT_MS), lasts: ticksOf(volleyDies(6)), placeholder: "frostball" },
};

/* ── The tuned numbers ─────────────────────────────────────────────────── */

const LANCE = {
  /** World px across the cone's far end, by level. */
  far: { 4: 52, 5: 56, 6: 62 } as Readonly<Record<number, number>>,
  /** Below this span the cone is thinner (a share of `far`). */
  shortCap: 0.7,
  /** The most a cone painting is squashed along its length. */
  squash: 1.6,
  /** Flipbook frame length. */
  frameMs: 55,
  muzzle: 30,
  crescent: 40,
  /** World px the crescent sits back from the flyer toward Krampus. */
  crescentBack: 8,
  puffs: { 4: 2, 5: 3, 6: 3 } as Readonly<Record<number, number>>,
  puffSize: 0.75,
  puffAlpha: 0.8,
  splinters: { 4: 1, 5: 1, 6: 2 } as Readonly<Record<number, number>>,
  splinterSize: 26,
};

const VOLLEY = {
  /** World px along a stalactite, by level. */
  length: { 4: 44, 5: 48, 6: 52 } as Readonly<Record<number, number>>,
  /** World px either side of the line the stalactites spread over at the flyer. */
  lane: 22,
  /** World px the stalactites leave from, in front of his head (they spawned over it). */
  launch: 14,
  /** Level 4's stalactites are drawn this much thicker across (neon: three thin ones read weak). */
  l4Thick: 1.25,
  muzzle: 34,
  shatter: 42,
  puffSize: 0.45,
  puffAlpha: 0.55,
  chips: 26,
};

const BY_LEVEL: Readonly<Record<number, number>> = { 4: 0.88, 5: 1, 6: 1.15 };
/** The cone crops stored in the atlas: the share of the painting's length each keeps, from its wide front. */
const KEEPS = [30, 45, 65, 100] as const;
/** Below this span (world px) the shot is a short one, drawn smaller. */
export const SHORT_SPAN = 70;

type Cells = Readonly<Record<string, readonly number[]>>;
interface AtlasLook {
  readonly size: readonly number[];
  readonly cells: Cells;
  readonly pivots: Cells;
}
const ATLAS = atlasData as unknown as Readonly<Record<ShardTake, Readonly<Record<ShardLook, AtlasLook>>>>;

/* ── The pieces at one moment (pure: tests read this) ─────────────────── */

export interface ShardPiece {
  readonly cell: string;
  /** World point the cell's pivot sits on. */
  readonly x: number;
  readonly y: number;
  readonly rotation: number;
  readonly scaleX: number;
  readonly scaleY: number;
  readonly alpha: number;
  readonly pivotX: number;
  readonly pivotY: number;
}

export interface ShardMoment {
  readonly take: ShardTake;
  readonly look: ShardLook;
  readonly level: number;
  /** His drawn head, where the shot leaves. */
  readonly head: Point;
  /** The flyer in the air, where it is drawn. */
  readonly target: Point;
  /** ms since the swing. */
  readonly ageMs: number;
  /** Varies the volley's lanes and the bits' turns from one shot to the next. */
  readonly seed?: number;
  /** Reduce effects: the main pieces only. */
  readonly low?: boolean;
}

const smooth = (x: number): number => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};
const noise = (seed: number): number => {
  const x = Math.sin(seed * 12.9898) * 43758.5453;
  return x - Math.floor(x);
};
const levelOf = (level: number): number => Math.min(6, Math.max(4, Math.round(level)));

/** How long a shot of `take` at `level` is drawn, ms. */
export const shardLastsMs = (take: ShardTake, level: number): number =>
  take === "a" ? LANCE_DIES_MS : volleyDies(levelOf(level));

/** The cone crop to draw for a drawn length : far width of `want`, squashed no more than `squash`. */
export function coneCrop(look: ShardLook, base: string, want: number, squash: number): { cell: string; w: number; h: number } {
  const cells = ATLAS.a[look].cells;
  const full = cells[`${base}@100`]!;
  const need = Math.min(full[2]!, squash * want * full[3]!);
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

class Painter {
  readonly out: ShardPiece[] = [];
  constructor(private readonly atlas: AtlasLook) {}
  size(cell: string): number {
    const c = this.atlas.cells[cell];
    return c ? Math.max(c[2]!, c[3]!) : 1;
  }
  /** `cell` at `p`, turned, its long side `px` world px (or scaled by `sx`/`sy` when `px` is null). */
  put(cell: string, p: Point, rotation: number, sx: number, sy: number, alpha: number): void {
    const pv = this.atlas.pivots[cell];
    if (!pv || alpha <= 0.003) return;
    this.out.push({ cell, x: p.x, y: p.y, rotation, scaleX: sx, scaleY: sy, alpha: Math.min(1, alpha), pivotX: pv[0]!, pivotY: pv[1]! });
  }
  /** `cell` with its long side `px` world px. */
  sized(cell: string, p: Point, rotation: number, px: number, alpha: number, flip = false): void {
    const k = px / this.size(cell);
    this.put(cell, p, rotation, flip ? -k : k, k, alpha);
  }
}

/** Every piece of the shot at `moment`, in draw order. */
export function shardPieces(moment: ShardMoment): ShardPiece[] {
  return moment.take === "a" ? lancePieces(moment) : volleyPieces(moment);
}

function line(head: Point, target: Point): { span: number; ang: number; at: (along: number, side?: number) => Point } {
  const dx = target.x - head.x;
  const dy = target.y - head.y;
  const span = Math.max(1, Math.hypot(dx, dy));
  const ux = dx / span;
  const uy = dy / span;
  return {
    span,
    ang: Math.atan2(dy, dx),
    at: (along, side = 0) => ({ x: head.x + ux * along - uy * side, y: head.y + uy * along + ux * side }),
  };
}

/** Take a, the Permafrost Lance. */
function lancePieces(moment: ShardMoment): ShardPiece[] {
  const { look, head, ageMs: t, low = false, seed = 1 } = moment;
  const level = levelOf(moment.level);
  const paint = new Painter(ATLAS.a[look]);
  if (t < 0 || t > LANCE_DIES_MS) return paint.out;
  const { span, ang, at } = line(head, moment.target);
  if (span < 4) return paint.out;
  const k = BY_LEVEL[level]!;
  const short = span < SHORT_SPAN;
  const far = LANCE.far[level]! * (short ? LANCE.shortCap : 1);
  const front = smooth(t / LANCE_LANDS_MS);
  const grow = 0.6 + 0.4 * smooth(t / 120);
  const fade = smooth((t - LANCE_HOLD_MS) / (LANCE_DIES_MS - LANCE_HOLD_MS));
  const frame = 1 + (Math.floor(t / LANCE.frameMs) % 4);

  // the cone, head to flyer: thins and fades as it breaks up
  const reach = Math.max(4, (span - 2) * front);
  const crop = coneCrop(look, `cone${frame}`, reach / far, LANCE.squash);
  // fades on a curve (neon, round 2: the last mist frame dulled over dirt)
  paint.put(crop.cell, head, ang, reach / crop.w, (far / crop.h) * grow * (1 - 0.45 * fade), (1 - fade) ** 1.6);
  // the ice collar on his head
  if (t < LANCE_HOLD_MS + 60) {
    const s = LANCE.muzzle * k * (t < LANCE_LANDS_MS ? 1.1 : 1) * (short ? 0.8 : 1);
    paint.sized("muzzle", at(-4), ang, s, smooth(t / 20) * (1 - smooth((t - LANCE_HOLD_MS) / 60)));
  }
  // frost fog as it breaks up: puffs along the cone, drifting and swelling
  if (!low) {
    const n = LANCE.puffs[level]!;
    for (let i = 0; i < n; i += 1) {
      const t0 = LANCE_HOLD_MS - 50 + 30 * i;
      if (t < t0) continue;
      const age = smooth((t - t0) / (LANCE_DIES_MS - t0));
      const f = 0.3 + (0.55 * (i + 0.5)) / n;
      const side = (i % 2 === 0 ? 1 : -1) * 0.25 * far;
      const p = at(span * f, side);
      const alpha = LANCE.puffAlpha * smooth((t - t0) / 40) * (1 - age * age);
      paint.sized(i % 2 === 0 ? "puff-a" : "puff-b", { x: p.x, y: p.y - 10 * age }, (noise(seed + i) - 0.5) * 0.8, far * LANCE.puffSize * (0.8 + 0.4 * age), alpha, i % 2 === 1);
    }
  }
  // the crescent clamping on the flyer's near side, and splinters flung past it
  if (t >= LANCE_LANDS_MS - 10) {
    const pop = 1.15 - 0.15 * smooth((t - LANCE_LANDS_MS) / 50);
    const back = Math.min(LANCE.crescentBack, span * 0.2);
    const alpha = smooth((t - LANCE_LANDS_MS + 10) / 25) * (1 - smooth((t - LANCE_HOLD_MS) / 120));
    paint.sized("crescent", at(span - back), ang, LANCE.crescent * k * (short ? 0.75 : 1) * pop, alpha);
    if (!low) {
      const fly = smooth((t - LANCE_LANDS_MS) / 260);
      for (let i = 0; i < LANCE.splinters[level]!; i += 1) {
        const side = (8 + 8 * i) * (i % 2 === 0 ? 1 : -1) * (0.5 + fly);
        const spin = (i % 2 === 0 ? 1 : -1) * 1.2 * fly;
        paint.sized("splinters", at(span + 4 + 30 * fly, side), ang + spin, LANCE.splinterSize * k, 1 - smooth((t - LANCE_HOLD_MS) / 140));
      }
    }
  }
  return paint.out;
}

/** Take b, the Glacier Volley. */
function volleyPieces(moment: ShardMoment): ShardPiece[] {
  const { look, head, ageMs: t, low = false, seed = 1 } = moment;
  const level = levelOf(moment.level);
  const paint = new Painter(ATLAS.b[look]);
  if (t < 0 || t > volleyDies(level)) return paint.out;
  const { span, ang } = line(head, moment.target);
  if (span < 4) return paint.out;
  const k = BY_LEVEL[level]!;
  const near = Math.max(0.55, Math.min(1, span / 90));
  const n = VOLLEY_COUNT[level]!;
  const stagger = VOLLEY_STAGGER[level]!;
  const len = VOLLEY.length[level]! * near;

  // the frost-burst on his head: three frames, held a little longer for a longer volley
  const muzzleEnd = 150 + (n - 3) * stagger;
  if (t < muzzleEnd + 60) {
    const frame = 1 + Math.min(2, Math.floor((t / muzzleEnd) * 3));
    paint.sized(`muzzle${frame}`, head, ang, VOLLEY.muzzle * k * near, smooth(t / 20) * (1 - smooth((t - muzzleEnd) / 60)));
  }
  for (let i = 0; i < n; i += 1) {
    const s = i * stagger;
    if (t < s) continue;
    // each stalactite on its own lane: it leaves his head a little apart and hits the flyer a little apart
    const lane = (i === 0 ? 0 : (noise(seed * 7 + i) * 2 - 1)) * VOLLEY.lane * near;
    const launch = Math.min(VOLLEY.launch, span * 0.2);
    const at = (f: number): Point => line(head, moment.target).at(launch + (span - launch) * f, lane * (0.4 + 0.6 * f));
    const f = (t - s) / VOLLEY_FLIGHT_MS;
    const tilt = (noise(seed * 3 + i) - 0.5) * 0.2;
    if (f < 1) {
      // a rime wake: puffs dropped at 35% and 70% of the flight, fading where they were dropped
      if (!low) {
        for (const drop of [0.35, 0.7]) {
          if (f < drop) continue;
          const age = (t - (s + drop * VOLLEY_FLIGHT_MS)) / 180;
          if (age > 1) continue;
          const p = at(drop - 0.05);
          paint.sized(drop < 0.5 ? "puff-a" : "puff-b", { x: p.x, y: p.y - 6 * age }, ang + tilt, len * VOLLEY.puffSize * (0.8 + 0.5 * age), VOLLEY.puffAlpha * (1 - age), i % 2 === 1);
        }
      }
      const grow = 0.4 + 0.6 * smooth((t - s) / 50);
      // the point reaches the flyer at f = 1: the stalactite's pivot is its tip
      const cell = `harpoon${1 + (i % 3)}`;
      const kx = (len * grow) / paint.size(cell);
      paint.put(cell, at(f), ang + tilt * (1 - 0.5 * f), kx, kx * (level === 4 ? VOLLEY.l4Thick : 1), smooth((t - s) / 25));
    } else {
      // the shatter on the flyer, a four-frame flipbook, and chips flung past
      const age = t - s - VOLLEY_FLIGHT_MS;
      if (age > SHATTER_MS) continue;
      // one shatter on the flyer at a time (neon: stacked ones buried it): the next stalactite's replaces it
      const replaced = i + 1 < n && t >= s + stagger + VOLLEY_FLIGHT_MS;
      const frame = 1 + Math.min(3, Math.floor((age / SHATTER_MS) * 4));
      const p = at(1);
      const size = VOLLEY.shatter * k * near * (0.9 + 0.2 * noise(seed + 11 * i));
      // upright: the crown of spikes erupts up from where it struck
      if (!replaced) {
        paint.sized(`shatter${frame}`, p, (noise(seed * 5 + i) - 0.5) * 0.4, size, frame < 4 ? 1 : 1 - smooth((age - SHATTER_MS * 0.75) / (SHATTER_MS * 0.25)));
      }
      if (!low) {
        const fly = smooth(age / 250);
        const q = line(head, moment.target).at(span + 6 + 22 * fly, lane + (i % 2 === 0 ? 6 : -6) * fly);
        paint.sized("chips", q, ang + (i % 2 === 0 ? 1 : -1) * 1.5 * fly, VOLLEY.chips * k * near, 1 - smooth((age - 100) / 70));
      }
    }
  }
  return paint.out;
}

/* ── The player ─────────────────────────────────────────────────────────── */

export interface IceShardHost {
  air(): Container;
  /** The flyer's drawn point in the air, or null once it is gone. */
  target(id: number): Point | null;
  readonly classic: boolean;
  readonly low: boolean;
}

interface Live {
  readonly tick: number;
  readonly target: number;
  readonly level: number;
  readonly head: Point;
  readonly seed: number;
  lastTarget: Point;
}

export class IceShardFx {
  private sheet: Texture | null = null;
  private loading = false;
  failed = false;
  private readonly textures = new Map<string, Texture>();
  private readonly shots: Live[] = [];
  private readonly sprites: Sprite[] = [];
  /** Every piece, kept over the air layer's other effects (the chill crown on the flyer stays under the shatter). */
  private readonly root = new Container();
  private used = 0;
  private seed = 1;
  private readonly look: ShardLook;

  constructor(
    readonly take: ShardTake,
    private readonly host: IceShardHost,
  ) {
    this.look = host.classic ? "classic" : "modern";
    this.root.eventMode = "none";
    // Load at once, so his first shard is already painted.
    this.load();
  }

  /** How this take is drawn as a flyer shot. */
  get shotLook(): FlyerShotLook {
    return ICE_SHARD_LOOKS[this.take];
  }

  /** Whether the atlas is in (asking starts its load); until then today's shard is drawn. */
  get ready(): boolean {
    this.load();
    return this.sheet !== null;
  }

  private load(): void {
    if (this.sheet || this.loading) return;
    this.loading = true;
    Assets.load<Texture>(artUrl(`/assets/fx/iceshard-${this.take}.${this.look}.webp`)).then(
      (texture) => {
        this.sheet = texture;
      },
      (error: unknown) => {
        this.failed = true;
        console.warn("Ice Shards art did not load; today's shard is drawn.", error);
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

  /** A swing at a flyer at battle tick `tick`: one shot from `head` to `target` (its creep id). */
  shoot(tick: number, head: Point, target: number, level: number, to: Point): void {
    this.shots.push({ tick, target, level, head, seed: this.seed++, lastTarget: to });
  }

  /** Draws every live shot at tick `shown` (the clock the creeps are drawn on). */
  update(shown: number): void {
    this.used = 0;
    const air = this.host.air();
    if (this.root.parent !== air || air.children[air.children.length - 1] !== this.root) air.addChild(this.root);
    let keep = 0;
    for (const shot of this.shots) {
      const ageMs = (shown - shot.tick) * MS_PER_TICK;
      if (ageMs > shardLastsMs(this.take, shot.level)) continue;
      this.shots[keep++] = shot;
      if (ageMs < 0) continue;
      const to = this.host.target(shot.target);
      if (to) shot.lastTarget = to;
      const pieces = shardPieces({
        take: this.take,
        look: this.look,
        level: shot.level,
        head: shot.head,
        target: shot.lastTarget,
        ageMs,
        seed: shot.seed,
        low: this.host.low,
      });
      for (const p of pieces) this.draw(p);
    }
    this.shots.length = keep;
    for (let i = this.used; i < this.sprites.length; i += 1) this.sprites[i]!.visible = false;
  }

  private draw(p: ShardPiece): void {
    const texture = this.texture(p.cell);
    if (!texture) return;
    let sprite = this.sprites[this.used];
    if (!sprite) {
      sprite = new Sprite(Texture.EMPTY);
      sprite.eventMode = "none";
      this.sprites.push(sprite);
    }
    this.used += 1;
    if (sprite.parent !== this.root) this.root.addChild(sprite);
    sprite.texture = texture;
    sprite.anchor.set(p.pivotX / texture.frame.width, p.pivotY / texture.frame.height);
    sprite.position.set(p.x, p.y);
    sprite.rotation = p.rotation;
    sprite.scale.set(p.scaleX, p.scaleY);
    sprite.alpha = p.alpha;
    sprite.visible = true;
  }

  /** Forgets every shot (a new battle, or the layer going away). */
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
