import { Assets, Container, Rectangle, Sprite, Texture } from "pixi.js";
import type { Point } from "@/game/yard/YardGrid";
import { KRAMPUS_SHARD_HIT_TICKS } from "@/game/combat/rules/champions";
import { artUrl } from "../../../artUrl";
import type { FlyerShotLook } from "../creepFx";
import atlasData from "./iceShardAtlas.json";

/**
 * Krampus's Ice Shards, painted: the Glacier Volley (owner's pick, 1 Dec 2026, from neon's direction B; "for Krampus
 * ice shard, it should have the same wow factor as Korath's breath of fire"). A salvo of broad ice stalactites, 3 to 5
 * by level, flown straight from his head to the flyer (owner, 1 Dec 2026), each shattering on it.
 *
 * Codex sol painted the pieces on magenta (art-samples/ice-shard/sol), cut and packed by
 * `art-samples/ice-shard/kit/build_atlas.py` into one atlas per look (`/assets/fx/iceshard.<look>.webp`). This code
 * only places, turns, stretches and fades them. Drawing only: the hit, its timing and its damage are the engine's;
 * the engine lands the hit {@link KRAMPUS_SHARD_HIT_TICKS} after the shot (owner, 2 Dec 2026), and
 * {@link iceShardLook}`(level).lands` is that delay, so the flyer's number pops as it lands. Until the atlas is in (or if it fails), the
 * battle draws today's shard (`FrostBakeFx.shard`); its chill crystals land on the flyer either way.
 */

export type ShardLook = "modern" | "classic";

const MS_PER_TICK = 1000 / 80;
const ticksOf = (ms: number): number => Math.round(ms / MS_PER_TICK);

/* ── Timing (ms after the swing) ───────────────────────────────────────── */

/**
 * Each stalactite's flight, head to flyer, by level. Level 4's is slower (neon, round 3: its three finished too
 * fast, ~0.25 s in flight; 12% slower).
 */
export const VOLLEY_FLIGHT_MS: Readonly<Record<number, number>> = { 4: 193, 5: 180, 6: 170 };
/** One stalactite per this many ms, by level (neon, round 3: level 4's 70 -> 85, level 6's 55 -> 72). */
export const VOLLEY_STAGGER: Readonly<Record<number, number>> = { 4: 85, 5: 72, 6: 72 };
/** Stalactites in a volley, by level. */
export const VOLLEY_COUNT: Readonly<Record<number, number>> = { 4: 3, 5: 4, 6: 5 };
/** A shatter's flipbook. */
export const SHATTER_MS = 170;
/**
 * ms the volley waits on his head before the first stalactite flies, by level: it lands with the engine's hit,
 * {@link KRAMPUS_SHARD_HIT_TICKS} after the shot (owner, 2 Dec 2026), not on today's quick flight alone. The frost-burst
 * on his head charges meanwhile.
 */
export const volleyHoldMs = (level: number): number =>
  Math.max(0, KRAMPUS_SHARD_HIT_TICKS * MS_PER_TICK - VOLLEY_FLIGHT_MS[levelOf(level)]!);
const volleyDies = (level: number): number =>
  volleyHoldMs(level) + (VOLLEY_COUNT[level]! - 1) * VOLLEY_STAGGER[level]! + VOLLEY_FLIGHT_MS[level]! + SHATTER_MS + 20;

const levelOf = (level: number): number => Math.min(6, Math.max(4, Math.round(level)));

/** How long a volley at `level` is drawn, ms. */
export const shardLastsMs = (level: number): number => volleyDies(levelOf(level));

/**
 * How a volley at `level` is drawn as a flyer shot (`creepFx.ts` `FlyerShotLook`): `lands` is the engine's hit,
 * {@link KRAMPUS_SHARD_HIT_TICKS} after the shot (owner, 2 Dec 2026), when the flyer's number, tint and bar show.
 */
export const iceShardLook = (level: number): FlyerShotLook => {
  const l = levelOf(level);
  return { form: "travel", lands: KRAMPUS_SHARD_HIT_TICKS, lasts: ticksOf(volleyDies(l)), placeholder: "frostball" };
};

/* ── The tuned numbers ─────────────────────────────────────────────────── */

const VOLLEY = {
  /** World px along a stalactite, by level (neon, round 3: level 6's 52 -> 46). */
  length: { 4: 44, 5: 48, 6: 46 } as Readonly<Record<number, number>>,
  /**
   * A stalactite is never longer than this share of the gap to the one before it, so at a short reach (a caged
   * Krampus, 120-150 px) they never touch nose to tail (neon, round 3).
   */
  spacing: 0.85,
  /** World px either side of the line the stalactites spread over at the flyer. */
  lane: 22,
  /**
   * Each stalactite's lane, a share of `lane`: strictly alternating sides (neon, round 3), the first one dead on; the
   * side it starts on flips from one volley to the next.
   */
  lanes: [0, 1, -1, 0.5, -0.5] as readonly number[],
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

type Cells = Readonly<Record<string, readonly number[]>>;
interface AtlasLook {
  readonly size: readonly number[];
  readonly cells: Cells;
  readonly pivots: Cells;
}
const ATLAS = atlasData as unknown as Readonly<Record<ShardLook, AtlasLook>>;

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

class Painter {
  readonly out: ShardPiece[] = [];
  constructor(private readonly atlas: AtlasLook) {}
  size(cell: string): number {
    const c = this.atlas.cells[cell];
    return c ? Math.max(c[2]!, c[3]!) : 1;
  }
  /** `cell` at `p`, turned, scaled by `sx`/`sy`. */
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

/** Every piece of the volley at `moment`, in draw order. */
export function shardPieces(moment: ShardMoment): ShardPiece[] {
  const { look, head, ageMs: age, low = false, seed = 1 } = moment;
  const level = levelOf(moment.level);
  const paint = new Painter(ATLAS[look]);
  if (age < 0 || age > volleyDies(level)) return paint.out;
  // the stalactites' own clock: the first leaves his head after the hold, so it lands with the engine's hit
  const hold = volleyHoldMs(level);
  const t = age - hold;
  const { span, ang, at: along } = line(head, moment.target);
  if (span < 4) return paint.out;
  const k = BY_LEVEL[level]!;
  const near = Math.max(0.55, Math.min(1, span / 90));
  const n = VOLLEY_COUNT[level]!;
  const stagger = VOLLEY_STAGGER[level]!;
  const flight = VOLLEY_FLIGHT_MS[level]!;
  const launch = Math.min(VOLLEY.launch, span * 0.2);
  // the gap along the line from one stalactite's tip to the next's
  const spacing = ((span - launch) * stagger) / flight;
  const len = Math.min(VOLLEY.length[level]! * near, VOLLEY.spacing * spacing);
  const side = seed % 2 === 0 ? 1 : -1;

  // the frost-burst on his head: three frames, held a little longer for a longer volley
  // (charging through the hold, then as before)
  const muzzleEnd = 150 + (n - 3) * stagger;
  if (t < muzzleEnd + 60) {
    const frame = 1 + Math.min(2, Math.floor(((t + hold) / (muzzleEnd + hold)) * 3));
    paint.sized(`muzzle${frame}`, head, ang, VOLLEY.muzzle * k * near, smooth(age / 20) * (1 - smooth((t - muzzleEnd) / 60)));
  }
  for (let i = 0; i < n; i += 1) {
    const s = i * stagger;
    if (t < s) continue;
    // each stalactite on its own lane: it leaves his head a little apart and hits the flyer a little apart
    const lane = side * VOLLEY.lanes[i % VOLLEY.lanes.length]! * VOLLEY.lane * near;
    const at = (f: number): Point => along(launch + (span - launch) * f, lane * (0.4 + 0.6 * f));
    const f = (t - s) / flight;
    const tilt = (noise(seed * 3 + i) - 0.5) * 0.2;
    if (f < 1) {
      // a rime wake: puffs dropped at 35% and 70% of the flight, fading where they were dropped
      if (!low) {
        for (const drop of [0.35, 0.7]) {
          if (f < drop) continue;
          const age = (t - (s + drop * flight)) / 180;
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
      const age = t - s - flight;
      if (age > SHATTER_MS) continue;
      // one shatter on the flyer at a time (neon: stacked ones buried it): the next stalactite's replaces it
      const replaced = i + 1 < n && t >= s + stagger + flight;
      const frame = 1 + Math.min(3, Math.floor((age / SHATTER_MS) * 4));
      const p = at(1);
      const size = VOLLEY.shatter * k * near * (0.9 + 0.2 * noise(seed + 11 * i));
      // upright: the crown of spikes erupts up from where it struck
      if (!replaced) {
        paint.sized(`shatter${frame}`, p, (noise(seed * 5 + i) - 0.5) * 0.4, size, frame < 4 ? 1 : 1 - smooth((age - SHATTER_MS * 0.75) / (SHATTER_MS * 0.25)));
      }
      if (!low) {
        const fly = smooth(age / 250);
        const q = along(span + 6 + 22 * fly, lane + (i % 2 === 0 ? 6 : -6) * fly);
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
  /** Whether a Krampus who throws shards is in the fight: only then is the atlas loaded. */
  wanted(): boolean;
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

  constructor(private readonly host: IceShardHost) {
    this.look = host.classic ? "classic" : "modern";
    this.root.eventMode = "none";
  }

  /** How a volley at `level` is drawn as a flyer shot. */
  shotLook(level: number): FlyerShotLook {
    return iceShardLook(level);
  }

  /** Whether the atlas is in (asking starts its load); until then today's shard is drawn. */
  get ready(): boolean {
    this.load();
    return this.sheet !== null;
  }

  private load(): void {
    if (this.sheet || this.loading) return;
    this.loading = true;
    Assets.load<Texture>(artUrl(`/assets/fx/iceshard.${this.look}.webp`)).then(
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
      const c = ATLAS[this.look].cells[cell];
      if (!c) return null;
      texture = new Texture({ source: this.sheet.source, frame: new Rectangle(c[0]!, c[1]!, c[2]!, c[3]!) });
      this.textures.set(cell, texture);
    }
    return texture;
  }

  /** A swing at a flyer at battle tick `tick`: one volley from `head` to `target` (its creep id). */
  shoot(tick: number, head: Point, target: number, level: number, to: Point): void {
    this.shots.push({ tick, target, level, head, seed: this.seed++, lastTarget: to });
  }

  /** Draws every live volley at tick `shown` (the clock the creeps are drawn on). */
  update(shown: number): void {
    // The atlas only once a Krampus who throws shards is in the fight, ready for his first one.
    if (!this.sheet && !this.loading && this.host.wanted()) this.load();
    this.used = 0;
    if (this.shots.length === 0 && this.sprites.length === 0) return;
    const air = this.host.air();
    if (this.root.parent !== air || air.children[air.children.length - 1] !== this.root) air.addChild(this.root);
    let keep = 0;
    for (const shot of this.shots) {
      const ageMs = (shown - shot.tick) * MS_PER_TICK;
      if (ageMs > shardLastsMs(shot.level)) continue;
      this.shots[keep++] = shot;
      if (ageMs < 0) continue;
      const to = this.host.target(shot.target);
      if (to) shot.lastTarget = to;
      const pieces = shardPieces({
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
