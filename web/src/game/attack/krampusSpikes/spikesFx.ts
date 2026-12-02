import { Assets, Container, Rectangle, Sprite, Texture } from "pixi.js";
import type { Point } from "@/game/yard/YardGrid";
import { KRAMPUS_SHARD_HIT_TICKS } from "@/game/combat/rules/champions";
import { monsterSheetLevel, type Quality } from "@/game/quality";
import { artUrl } from "../../../artUrl";
import atlasData from "./spikesAtlas.json";
import { onSpikeOption, spikeOption } from "./spikeChoice";

/**
 * LOCAL TEST GAME ONLY: the "juicy ice spikes" look for Krampus's Ice Shards, Modern look (owner, 2 Dec 2026: round 2,
 * neon's Blender variant A "ground line", toned). Picked with the dev buttons or `?krampusspikes=spikes`
 * (`spikeChoice.ts`); "today" keeps the Glacier Volley (`iceShard/iceShardFx.ts`), and the Classic look always does.
 * The battle layer loads this module only in a dev build.
 *
 * The TikTok "How to make ice spikes juicy", step by step, at the shot's hit `H` (40 ticks, 500 ms):
 * 1. charge up at his hand; 2. dozens of spikes pop out of the ground along the line from his feet to the ground under
 * the flyer; 3. each one bigger toward the flyer; 4. smaller side spikes fan out, leaning outwards; 5. the floor cracks
 * under the flyer and chunks are kicked up; 6. a cluster of tall spires shoots up round the flyer and closes on it as
 * the hit lands (the flyer inside: spires behind it and in front of it); 7. every spike melts from the top and breaks
 * into shards; 8. light mist, snow and sparkles. All gone 1.3 s after the swing, before his next shard (1.4 s).
 *
 * neon (Antigravity) rendered every piece in Blender (`art-samples/krampus-spikes-3d/scripts/render_pieces.py`);
 * `art-samples/krampus-ridge/tools/build_atlas.py` packs them into one sheet per Quality
 * (`/assets/fx/krampusspikes/ridge.modern[@0.5x|@0.25x].webp`). This code only places, scales, turns, times and
 * blends them, so it works at any distance (0 to 185 px) and in any direction.
 *
 * Look only: the hit, its timing and its damage are the engine's.
 */

const MS_PER_TICK = 1000 / 80;

/** Ticks from the swing to the engine's hit, the moment the cluster closes round the flyer (Krampus's new pace, 2 Dec 2026). */
export const RIDGE_HIT_TICKS = KRAMPUS_SHARD_HIT_TICKS;
/** ms from the swing to the hit. */
export const RIDGE_HIT_MS = RIDGE_HIT_TICKS * MS_PER_TICK;
/** ms after the hit everything is gone. */
const TAIL_MS = 800;
/** How long a shot is drawn, ms: gone before his next shard 1.4 s later. */
export const RIDGE_LASTS_MS = RIDGE_HIT_MS + TAIL_MS;

/** The eight steps' windows (ms from the swing), for tests, films and the step sheet. */
export const RIDGE_STEPS = {
  charge: [0, 0.32 * RIDGE_HIT_MS],
  spikes: [0.16 * RIDGE_HIT_MS, 0.56 * RIDGE_HIT_MS],
  fan: [0.46 * RIDGE_HIT_MS, 0.72 * RIDGE_HIT_MS],
  crack: [0.78 * RIDGE_HIT_MS, 0.92 * RIDGE_HIT_MS],
  cluster: [RIDGE_HIT_MS - 55, RIDGE_HIT_MS],
  melt: [RIDGE_HIT_MS + 80, RIDGE_HIT_MS + 320],
  shatter: [RIDGE_HIT_MS + 220, RIDGE_HIT_MS + 500],
  frost: [RIDGE_HIT_MS + 340, RIDGE_LASTS_MS],
} as const;

/* ── Sizes (game px at 100% zoom) ─────────────────────────────────────── */

const BY_LEVEL: Readonly<Record<number, number>> = { 4: 0.9, 5: 1, 6: 1.08 };
const levelOf = (level: number): number => Math.min(6, Math.max(4, Math.round(level)));
const SIZE = {
  /** Spikes on the line: the first (by his feet) and the last (under the flyer), tall. */
  first: 8,
  last: 56,
  /** Spikes along the line, one per this many px (more toward the flyer). */
  spacing: 5,
  minSpikes: 7,
  maxSpikes: 36,
  /** The shortest line drawn: a flyer right over him still gets a line sweeping into the cluster. */
  minLine: 48,
  /** The cluster's ring round the ground under the flyer, and how far its spires reach above the flyer's middle. */
  ring: 20,
  above: 42,
  spires: { 4: 6, 5: 7, 6: 8 } as Readonly<Record<number, number>>,
  skirt: { 4: 8, 5: 9, 6: 10 } as Readonly<Record<number, number>>,
  charge: 58,
  crack: 128,
  chunks: 10,
  shards: 60,
  sparkles: 34,
  snow: 24,
} as const;

/** The bloom's colour: electric cyan, so added light reads as glowing ice and not white fog on the light yard. */
const GLOW_TINT = 0x7fdcff;

/* ── Atlas ──────────────────────────────────────────────────────────────── */

/** A cell: x, y, w, h and pivot x, y in the High sheet's px, and game px per High px. */
type Cell = readonly [number, number, number, number, number, number, number];
interface Atlas {
  readonly size: readonly [number, number];
  readonly cells: Readonly<Record<string, Cell>>;
}
const ATLAS = atlasData as unknown as Atlas;

/** The sheet for a Quality: High as built, Medium half and Low a quarter of it (Pixi reads `@0.5x` as its resolution). */
export const ridgeSheetUrl = (level: Quality): string =>
  `/assets/fx/krampusspikes/ridge.modern${level === "high" ? "" : level === "medium" ? "@0.5x" : "@0.25x"}.webp`; // art path

/* ── The pieces at one moment (pure: tests read this) ─────────────────── */

export type RidgeLayer = "air" | "ground" | "depth";

export interface RidgePiece {
  readonly cell: string;
  readonly layer: RidgeLayer;
  /** World point the cell's pivot sits on. */
  readonly x: number;
  readonly y: number;
  readonly rotation: number;
  /** Game px per cell px (the cell's own density already in). */
  readonly scaleX: number;
  readonly scaleY: number;
  readonly alpha: number;
  readonly add: boolean;
  /** Colour multiplied in (e.g. a dark copy of a crack as its shadow); white when absent. */
  readonly tint?: number;
  /** A `depth` piece: the ground point it sorts by among the buildings and creeps. */
  readonly groundX?: number;
  readonly groundY?: number;
  /** A `depth` piece sorted against the flyer: just in front of it (1) or just behind it (-1). */
  readonly byFlyer?: 1 | -1;
  /** Which step drew it (tests, the step sheet). */
  readonly step: number;
}

/** Where the flyer was at `ms` after the swing: its ground point and its drawn point in the air. */
export interface TrackPoint {
  readonly ms: number;
  readonly ground: Point;
  readonly air: Point;
}

export interface RidgeMoment {
  readonly level: number;
  /** His drawn head and his feet. */
  readonly head: Point;
  readonly feet: Point;
  /** The flyer, followed until the hit (first sample at the swing), oldest first. */
  readonly track: readonly TrackPoint[];
  /** ms since the swing. */
  readonly ageMs: number;
  readonly seed?: number;
  /** Reduce effects: no chunks, mist or snow, fewer shards and sparkles. */
  readonly low?: boolean;
  /**
   * ms after the swing his next shard was thrown, if it came while this one still plays (Monster Speed: 76 ticks,
   * 0.95 s): this one's tail (shatter, frost) fades out over {@link CUT_MS} from then.
   */
  readonly cutMs?: number;
}

/** How fast a shot's tail fades when his next shard comes early. */
export const CUT_MS = 150;

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
const smooth = (x: number): number => {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
};
/** Pops past full and settles back. */
const backOut = (x: number, s = 1.7): number => {
  const t = clamp01(x);
  return 1 + (s + 1) * (t - 1) ** 3 + s * (t - 1) ** 2;
};
const noise = (seed: number): number => {
  const x = Math.sin(seed * 12.9898) * 43758.5453;
  return x - Math.floor(x);
};
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
/** 0..1 through the window from `a` lasting `ms` (may run outside). */
const win = (t: number, a: number, ms: number): number => (t - a) / ms;
/** Fades in over `fin` from `a`, holds, fades out over `fout` to `b`. */
const pulse = (t: number, a: number, b: number, fin: number, fout: number): number =>
  t < a || t > b ? 0 : Math.min(smooth(win(t, a, fin)), 1 - smooth(win(t, b - fout, fout)));

/** The flyer's sample at `ms` (the latest taken by then; the first before any). */
const trackAt = (track: readonly TrackPoint[], ms: number): TrackPoint => {
  let best = track[0]!;
  for (const point of track) {
    if (point.ms <= ms) best = point;
    else break;
  }
  return best;
};

class Painter {
  readonly out: RidgePiece[] = [];
  /** A cell's height (or width) in game px at scale 1. */
  h(cell: string): number {
    const c = ATLAS.cells[cell];
    return c ? c[3] * c[6] : 1;
  }
  w(cell: string): number {
    const c = ATLAS.cells[cell];
    return c ? c[2] * c[6] : 1;
  }
  has(cell: string): boolean {
    return ATLAS.cells[cell] !== undefined;
  }
  /** Puts `cell` so it is `sx` x `sy` times its own game size. */
  put(
    step: number,
    cell: string,
    layer: RidgeLayer,
    p: Point,
    rotation: number,
    sx: number,
    sy: number,
    alpha: number,
    extra: { ground?: Point; flyer?: 1 | -1; add?: boolean; tint?: number } = {},
  ): void {
    const c = ATLAS.cells[cell];
    if (!c || alpha <= 0.004 || sx === 0 || sy === 0) return;
    this.out.push({
      cell,
      layer,
      x: p.x,
      y: p.y,
      rotation,
      scaleX: sx * c[6],
      scaleY: sy * c[6],
      alpha: Math.min(1, alpha),
      add: extra.add ?? false,
      step,
      ...(extra.ground ? { groundX: extra.ground.x, groundY: extra.ground.y } : {}),
      ...(extra.flyer ? { byFlyer: extra.flyer } : {}),
      ...(extra.tint !== undefined ? { tint: extra.tint } : {}),
    });
  }
  /** Puts `cell` `px` game px tall (its width in proportion). */
  tall(step: number, cell: string, layer: RidgeLayer, p: Point, rotation: number, px: number, alpha: number, extra = {} as {
    ground?: Point;
    flyer?: 1 | -1;
    add?: boolean;
    mirror?: boolean;
    girth?: number;
  }): void {
    // a melt frame is trimmed shorter than its whole spike: sized by the whole one, so it melts in place
    const s = px / this.h(cell.replace(/_\d+(\.b)?$/, "_0$1"));
    this.put(step, cell, layer, p, rotation, s * (extra.girth ?? 1) * (extra.mirror ? -1 : 1), s, alpha, extra);
  }
}

/** The frame of a melting spike: 0 whole, then 1..`frames - 1` as `m` runs 0..1; null once gone. */
const meltFrame = (m: number, frames: number): number | null => {
  if (m <= 0) return 0;
  if (m >= 1) return null;
  return 1 + Math.min(frames - 2, Math.floor(m * (frames - 1)));
};

/**
 * The fan pieces lean one of five ways on screen (left, up-left, down-left, up, down), mirrored for the right: the
 * cell and mirror for a lean along the ground direction `d` (screen px, the ground drawn on the 2:1 diamond).
 */
export const fanAzimuth = (d: Point): { readonly a: number; readonly mirror: boolean } => {
  // back onto the ground's own square, where the eight ways are 45 degrees apart
  const angle = Math.atan2(d.y * 2, d.x);
  const eighth = Math.round(angle / (Math.PI / 4));
  const way = ((eighth % 8) + 8) % 8; // 0 right, 1 down-right, 2 down, 3 down-left, 4 left, 5 up-left, 6 up, 7 up-right
  switch (way) {
    case 4:
      return { a: 0, mirror: false };
    case 5:
      return { a: 1, mirror: false };
    case 3:
      return { a: 2, mirror: false };
    case 6:
      return { a: 3, mirror: false };
    case 2:
      return { a: 4, mirror: false };
    case 0:
      return { a: 0, mirror: true };
    case 7:
      return { a: 1, mirror: true };
    default:
      return { a: 2, mirror: true };
  }
};

/** Every piece of a shot at `moment`. */
export function ridgePieces(moment: RidgeMoment): RidgePiece[] {
  const cut = moment.cutMs;
  if (cut === undefined) return piecesAt(moment);
  const fade = 1 - smooth(win(moment.ageMs, cut, CUT_MS));
  if (fade <= 0) return [];
  return piecesAt(moment)
    .map((p) => ({ ...p, alpha: p.alpha * fade }))
    .filter((p) => p.alpha > 0.004);
}

function piecesAt(moment: RidgeMoment): RidgePiece[] {
  const { ageMs: t, low = false, seed = 1 } = moment;
  const paint = new Painter();
  if (t < 0 || t > RIDGE_LASTS_MS || moment.track.length === 0) return paint.out;
  const H = RIDGE_HIT_MS;
  const level = levelOf(moment.level);
  const k = BY_LEVEL[level]!;
  const r = (n: number): number => noise(seed * 101 + n);
  const T = RIDGE_STEPS;

  // The line runs from his feet toward the ground under the flyer, where it was when each spike was born.
  const start = moment.track[0]!;
  const lineDir = (to: Point): { from: Point; ux: number; uy: number; span: number } => {
    let dx = to.x - moment.feet.x;
    let dy = to.y - moment.feet.y;
    let span = Math.hypot(dx, dy);
    if (span < 1) {
      // right over him: the line comes in from his side toward the flyer's drawn side
      const side = start.air.x >= moment.head.x ? 1 : -1;
      dx = side * 2;
      dy = -1;
      span = Math.hypot(dx, dy);
    }
    const ux = dx / span;
    const uy = dy / span;
    const length = Math.max(SIZE.minLine, span);
    return { from: { x: to.x - ux * length, y: to.y - uy * length }, ux, uy, span: length };
  };
  const first = lineDir(start.ground);
  const n = Math.round(Math.min(SIZE.maxSpikes, Math.max(SIZE.minSpikes, first.span / SIZE.spacing)));

  // 1. Charge: a star, an aura and sparks drawn in at his hand, bursting as the spikes start.
  {
    const u = win(t, T.charge[0], T.charge[1] - T.charge[0]);
    if (u >= 0 && u < 1) {
      const hand = {
        x: lerp(moment.feet.x, moment.head.x, 0.6) + first.ux * 28,
        y: lerp(moment.feet.y, moment.head.y, 0.6) + first.uy * 14,
      };
      const frame = 1 + Math.min(5, Math.floor(u * 6));
      const cell = `charge_${frame - 1}.b`;
      const size = SIZE.charge * k * (0.8 + 0.3 * smooth(u * 1.5));
      const s = size / paint.w(cell);
      const a = smooth(u * 6) * (1 - smooth((u - 0.85) / 0.15));
      // drawn once plainly (so it reads on the light yard) and once as added light
      paint.put(1, cell, "air", hand, t * 0.002, s, s, 0.08 * a, { tint: GLOW_TINT });
      paint.put(1, cell, "air", hand, t * 0.002, s, s, 0.95 * a, { add: true });
      // fine sparks pulled in to his hand, then a crisp glint as it bursts
      for (let c = 0; c < 6; c += 1) {
        const pull = smooth(u / 0.75);
        if (u >= 0.75) break;
        const ang = r(c + 1000) * Math.PI * 2;
        const far = 26 * k * (1 - pull) + 3;
        const q = { x: hand.x + Math.cos(ang) * far, y: hand.y + Math.sin(ang) * far * 0.8 };
        paint.tall(1, `sparkle_${c % 2}.b`, "air", q, 0, (7 + 3 * r(c + 1010)) * k, smooth(u * 5), { add: true });
      }
      const glint = win(u, 0.7, 0.3);
      if (glint >= 0 && glint < 1) paint.tall(1, "sparkle_2.b", "air", hand, 0, 28 * k, Math.sin(glint * Math.PI), { add: true });
    }
  }

  // 2-4. The ridge: dozens of spikes popping out of the ground along the line, growing toward the flyer, with side
  // spikes fanned out on its far part. Melts from the top after the hit (7).
  const spots: { p: Point; f: number; tall: number }[] = [];
  const stop = 8;
  for (let i = 0; i < n; i += 1) {
    const f = n === 1 ? 1 : i / (n - 1);
    const born = T.spikes[0] + f * (T.spikes[1] - T.spikes[0]);
    if (t < born) continue;
    const at = lineDir(trackAt(moment.track, born).ground);
    const px = -2 * at.uy;
    const py = at.ux / 2;
    const pl = Math.hypot(px, py) || 1;
    // the perpendicular's length on the ground itself (the yard's 2:1 diamond), so offsets stay foreshortened
    const gl = Math.hypot(2 * at.uy, at.ux) || 1;
    const along = (at.span - stop) * (0.12 + 0.88 * f);
    const lane = (r(i) - 0.5) * 5;
    const p = { x: at.from.x + at.ux * along + (px / pl) * lane, y: at.from.y + at.uy * along + (py / pl) * lane };
    const tall = lerp(SIZE.first, SIZE.last, f ** 1.55) * k * (0.88 + 0.24 * r(i + 50));
    spots.push({ p, f, tall });
    const grow = backOut(win(t, born, 50)) * (0.78 + 0.22 * smooth(win(t, born + 50, 140)));
    const melt = win(t, T.melt[0] + (1 - f) * 40, 200);
    const frame = meltFrame(melt, 4);
    if (frame !== null) {
      const v = 1 + Math.floor(r(i + 7) * 8);
      // leaning a little toward the flyer, jagged
      const turn = at.ux * 0.34 + (r(i + 9) - 0.5) * 0.22;
      const thin = 1 - 0.35 * clamp01(melt);
      const fadeMelt = 1 - 0.55 * smooth(melt);
      paint.tall(2, `ridge_v${v}_${frame}`, "depth", p, turn, tall * grow, fadeMelt, {
        ground: p,
        mirror: r(i + 3) < 0.5,
        girth: thin,
      });
      // white-hot: the whole spike again as added light
      const hot = 0.22 * (1 - 0.8 * clamp01(melt));
      if (hot > 0.02) paint.tall(2, `ridge_v${v}_${frame}`, "depth", p, turn, tall * grow, hot, { ground: p, mirror: r(i + 3) < 0.5, girth: thin, add: true });
      // a smaller filler beside it, so the ridge reads dense
      if (i > 0) {
        const fp = { x: p.x - at.ux * SIZE.spacing * 0.5 + (px / pl) * -lane * 0.8, y: p.y - at.uy * SIZE.spacing * 0.5 - (py / pl) * lane * 0.8 };
        const fgrow = backOut(win(t, born + 25, 50));
        const fv = 1 + Math.floor(r(i + 17) * 8);
        paint.tall(2, `ridge_v${fv}_${frame}`, "depth", fp, at.ux * 0.28 + (r(i + 19) - 0.5) * 0.3, tall * 0.65 * fgrow, fadeMelt, {
          ground: fp,
          mirror: r(i + 13) < 0.5,
          girth: thin,
        });
      }
    }
    // 4. Side spikes on the far part of the line, leaning outwards.
    if (f >= 0.22) {
      const fborn = T.fan[0] + ((f - 0.22) / 0.78) * (T.fan[1] - T.fan[0]);
      if (t >= fborn) {
        const fmelt = win(t, T.melt[0] + 20 + (1 - f) * 40, 180);
        const fframe = meltFrame(fmelt, 3);
        if (fframe !== null) {
          for (const side of [-1, 1]) {
            const d = { x: (px / gl) * side, y: (py / gl) * side };
            const gap = 4 + tall * 0.22;
            const q = { x: p.x + d.x * gap, y: p.y + d.y * gap };
            const { a, mirror } = fanAzimuth(d);
            const g = backOut(win(t, fborn + (side > 0 ? 0 : 18), 50));
            const fv = 1 + Math.floor(r(i * 3 + side + 200) * 2);
            // every lean sized against the upright one, so a lean toward the camera is not blown up
            const fs = (tall * (i % 2 === 0 ? 0.72 : 0.58) * g) / paint.h("fan_v1_a3_0");
            paint.put(4, `fan_v${fv}_a${a}_${fframe}`, "depth", q, 0, fs * (mirror ? -1 : 1), fs, 1 - 0.5 * smooth(fmelt), { ground: q });
          }
        }
      }
    }
  }

  // Bloom under the ridge: long halos along the born part of the line (added light).
  {
    const glow = pulse(t, T.spikes[0], T.melt[0] + 220, 80, 220);
    if (glow > 0 && spots.length > 1) {
      const step = 3;
      for (let j = 0; j + 1 < spots.length; j += step) {
        const a = spots[j]!;
        const b = spots[Math.min(spots.length - 1, j + step)]!;
        const mid = { x: (a.p.x + b.p.x) / 2, y: (a.p.y + b.p.y) / 2 - a.tall * 0.35 };
        const len = Math.hypot(b.p.x - a.p.x, b.p.y - a.p.y) + 6;
        const s = len / paint.w("glow_long_0.b");
        const thick = (a.tall * 1.35) / paint.h("glow_long_0.b");
        const turn = Math.atan2(b.p.y - a.p.y, b.p.x - a.p.x);
        paint.put(3, "glow_long_0.b", "ground", mid, turn, s, thick, 0.32 * glow, { add: true, tint: GLOW_TINT });
        // and over the spikes, so the ridge itself glows
        paint.put(3, "glow_long_0.b", "air", { x: mid.x, y: mid.y - a.tall * 0.1 }, turn, s, thick * 0.8, 0.18 * glow, { add: true, tint: GLOW_TINT });
      }
    }
  }

  // The flyer at the hit: the cluster closes round it there and stays planted.
  const atHit = trackAt(moment.track, Math.min(t, H));
  const G = atHit.ground;
  const A = atHit.air;
  const flipped = r(0) < 0.5;

  // 5. The floor cracks round the ground under the flyer, chunks kicked up.
  {
    const crackAt = trackAt(moment.track, T.crack[0]).ground;
    const u = win(t, T.crack[0], T.crack[1] - T.crack[0]);
    const fade = 1 - smooth(win(t, H + 260, 220));
    if (u >= 0 && fade > 0) {
      const frame = 1 + Math.min(3, Math.floor(u * 4));
      const cell = `crack_${frame - 1}`;
      const s = (SIZE.crack * k) / paint.w(cell);
      // a dark copy first, as the fissures' shadow on the light yard, then the glowing cracks
      paint.put(5, cell, "ground", { x: crackAt.x, y: crackAt.y + 1.5 }, 0, s * (flipped ? -1 : 1), s * 0.5, 0.75 * fade, { tint: 0x0b1f33 });
      paint.put(5, cell, "ground", crackAt, 0, s * (flipped ? -1 : 1), s * 0.5, fade);
    }
    if (!low) {
      for (let c = 0; c < SIZE.chunks; c += 1) {
        const thrown = T.crack[0] + r(c + 300) * 35;
        const age = (t - thrown) / 1000;
        if (age < 0 || age > 0.42) continue;
        const dir = r(c + 310) * Math.PI * 2;
        const out = 80 + 70 * r(c + 320);
        const rim = 18 + 26 * r(c + 315);
        const up = 160 + 90 * r(c + 330);
        const q = {
          x: crackAt.x + Math.cos(dir) * (rim + out * age),
          y: crackAt.y + Math.sin(dir) * 0.5 * (rim + out * age) - (up * age - 0.5 * 1100 * age * age),
        };
        const v = 1 + (c % 4);
        const size = (9 + 6 * r(c + 340)) * k;
        paint.tall(5, `chunk_v${v}_0`, "air", q, age * (6 + 6 * r(c + 350)), size, 1 - smooth((age - 0.32) / 0.1));
      }
    }
  }

  // 6. The big finish: spires shoot up from the ground round the flyer and close on it as the hit lands, a skirt of
  // side spikes bursting out at their foot. Behind the flyer's middle they sort behind it, in front in front.
  const lift = Math.max(40, G.y - A.y);
  const reach = lift + SIZE.above * k;
  const spires = SIZE.spires[level]!;
  const ringX = SIZE.ring * k;
  for (let j = 0; j < spires; j += 1) {
    // round the ring, leaving the front open so the flyer shows: angles from just right of front, round the back
    const phi = Math.PI / 2 + 0.6 + (j / Math.max(1, spires - 1)) * (2 * Math.PI - 1.2) + (r(j + 400) - 0.5) * 0.2;
    const cx = Math.cos(phi);
    const cy = Math.sin(phi);
    const q = { x: G.x + cx * ringX * (0.8 + 0.4 * r(j + 410)), y: G.y + cy * ringX * 0.5 };
    const hero = j % 2 === 0;
    // behind the flyer they reach past it; in front only to its belly, so it shows inside the crown
    const front = cy > 0.2;
    const tall = front ? lift * (0.55 + 0.2 * r(j + 425)) : reach * (hero ? 0.95 + 0.12 * r(j + 420) : 0.78 + 0.14 * r(j + 430));
    const born = T.cluster[0] + 10 + r(j + 440) * 15;
    if (t < born) continue;
    const rise = backOut(win(t, born, H - born), 1.2);
    const melt = win(t, T.melt[0] + 40 + r(j + 450) * 40, 180);
    const frame = meltFrame(melt, 4);
    if (frame === null) continue;
    // splayed outwards as they shoot up, closing in to a crown as they land
    const lean = Math.sign(cx || 1) * (0.14 + 0.18 * Math.abs(cx)) + Math.sign(cx || 1) * 0.14 * (1 - smooth(win(t, born, H - born)));
    const v = 1 + Math.floor(r(j + 460) * 3);
    const flyer = cy < 0 ? -1 : 1;
    const girth = (1.1 + 0.35 * smooth(win(t, born, 60))) * (1 - 0.35 * clamp01(melt));
    const mirror = r(j + 470) < 0.5;
    paint.tall(6, `spire_v${v}_${frame}`, "depth", q, lean, tall * rise, 1 - 0.55 * smooth(melt), { ground: q, flyer, mirror, girth });
    // white-hot while whole
    const hot = 0.22 * (1 - 0.8 * clamp01(melt));
    if (hot > 0.02) paint.tall(6, `spire_v${v}_${frame}`, "depth", q, lean, tall * rise, hot, { ground: q, flyer, mirror, girth, add: true });
  }
  {
    const skirt = SIZE.skirt[level]!;
    for (let j = 0; j < skirt; j += 1) {
      const phi = (j / skirt) * Math.PI * 2 + r(j + 500) * 0.5;
      const d = { x: Math.cos(phi), y: Math.sin(phi) * 0.5 };
      const q = { x: G.x + d.x * ringX, y: G.y + d.y * ringX };
      const born = T.cluster[0] + r(j + 510) * 20;
      if (t < born) continue;
      const g = backOut(win(t, born, 60));
      const frame = meltFrame(win(t, T.melt[0] + 30 + r(j + 520) * 40, 160), 3);
      if (frame === null) continue;
      const { a, mirror } = fanAzimuth(d);
      const ss = (reach * 0.28 * (0.8 + 0.4 * r(j + 530)) * g) / paint.h("fan_v1_a3_0");
      paint.put(6, `fan_v${1 + (j % 2)}_a${a}_${frame}`, "depth", q, 0, ss * (mirror ? -1 : 1), ss, 1, { ground: q, flyer: d.y < 0 ? -1 : 1 });
    }
  }
  // the cluster's bloom, round the flyer and on the ground, and the flash as it closes
  {
    const b = pulse(t, T.cluster[0], H + 420, 60, 320);
    if (b > 0) {
      const sg = (ringX * 4.2) / paint.w("glow_round_0.b");
      paint.put(6, "glow_round_0.b", "ground", G, 0, sg, sg * 0.5, 0.4 * b, { add: true, tint: GLOW_TINT });
      const sa = (ringX * 3.2) / paint.w("glow_round_0.b");
      paint.put(6, "glow_round_0.b", "air", { x: A.x, y: lerp(G.y, A.y, 0.6) }, 0, sa * 0.8, sa * 1.3, 0.25 * b, { add: true, tint: GLOW_TINT });
    }
    const f = win(t, H - 10, 170);
    if (f >= 0 && f < 1) {
      const s = ((55 * k) / paint.w("sparkle_2.b")) * (0.6 + 0.5 * smooth(f * 3));
      paint.put(6, "sparkle_2.b", "air", A, r(5) * 0.5, s, s, smooth(f * 8) * (1 - smooth((f - 0.3) / 0.7)), { add: true });
      const g = ((70 * k) / paint.w("glow_round_0.b")) * (0.7 + 0.4 * f);
      paint.put(6, "glow_round_0.b", "air", A, 0, g, g, 0.4 * (1 - smooth(f)), { add: true, tint: GLOW_TINT });
    }
  }

  // 7. Shatter: as the spikes melt away they break into shards, flung out and falling.
  {
    const shards = low ? SIZE.shards / 2 : SIZE.shards;
    for (let s = 0; s < shards; s += 1) {
      const onCluster = s < shards * 0.45;
      const born = T.shatter[0] + r(s + 600) * 100;
      const age = (t - born) / 1000;
      if (age < 0 || age > 0.3) continue;
      let from: Point;
      if (onCluster) {
        const phi = r(s + 610) * Math.PI * 2;
        from = { x: G.x + Math.cos(phi) * ringX, y: G.y + Math.sin(phi) * ringX * 0.5 - reach * (0.15 + 0.7 * r(s + 620)) };
      } else {
        const spot = spots[Math.floor(r(s + 630) * spots.length)];
        if (!spot) continue;
        from = { x: spot.p.x, y: spot.p.y - spot.tall * 0.5 };
      }
      const dir = r(s + 640) * Math.PI * 2;
      const speed = (onCluster ? 120 : 70) + 80 * r(s + 650);
      const q = {
        x: from.x + Math.cos(dir) * speed * age,
        y: from.y + Math.sin(dir) * speed * 0.6 * age - 60 * age + 0.5 * 700 * age * age,
      };
      const v = 1 + Math.floor(r(s + 660) * 6);
      // sized by its longest side, the plain and the glowing copy at one scale
      const base = `shard_v${v}_0`;
      const size = (onCluster ? 8 : 6) * k * (0.75 + 0.5 * r(s + 670));
      const sc = size / Math.max(paint.w(base), paint.h(base));
      const a = 1 - smooth((age - 0.18) / 0.12);
      const spin = age * (10 + 10 * r(s + 680)) * (s % 2 === 0 ? 1 : -1);
      paint.put(7, base, "air", q, spin, sc, sc, 0.85 * a, { tint: 0xa6e8ff });
      paint.put(7, `${base}.b`, "air", q, spin, sc * 1.15, sc * 1.15, 0.85 * a, { add: true, tint: GLOW_TINT });
    }
  }

  // 8. Frost: light mist rolling off the cluster and the line, snow falling, sparkles twinkling.
  if (!low) {
    const wisps: Point[] = [
      { x: G.x - ringX * 1.2, y: G.y - 6 },
      { x: G.x + ringX * 1.2, y: G.y - 4 },
      { x: G.x, y: G.y - reach * 0.45 },
      { x: G.x + ringX * 0.5, y: G.y - reach * 0.85 },
    ];
    for (const at of [0.3, 0.7]) {
      const spot = spots[Math.floor(spots.length * at)];
      if (spot) wisps.push({ x: spot.p.x, y: spot.p.y - 8 });
    }
    wisps.forEach((w, i) => {
      const a = pulse(t, T.frost[0] + i * 40, RIDGE_LASTS_MS, 160, 260);
      if (a <= 0) return;
      const m = win(t, T.frost[0], RIDGE_LASTS_MS - T.frost[0]);
      const cell = `mist_v${1 + (i % 2)}_0`;
      const s = ((70 * k * (0.8 + 0.5 * m)) / paint.w(cell)) * (0.9 + 0.2 * r(i + 700));
      const q = { x: w.x + (r(i + 710) - 0.5) * 20 * m, y: w.y - 14 * m };
      const sx = s * (i % 2 === 0 ? 1 : -1);
      paint.put(8, cell, "air", q, 0, sx, s, 0.85 * a, { tint: 0xd0f2ff });
      paint.put(8, cell, "air", q, 0, sx, s, 0.45 * a, { add: true, tint: GLOW_TINT });
    });
    for (let s = 0; s < SIZE.snow; s += 1) {
      const born = T.frost[0] + r(s + 800) * 300;
      const age = (t - born) / 1000;
      const life = Math.min(0.45 + 0.2 * r(s + 810), (RIDGE_LASTS_MS - 20 - born) / 1000);
      if (age < 0 || age > life) continue;
      const q = {
        x: G.x + (r(s + 820) - 0.5) * ringX * 5 + Math.sin(age * 6 + s) * 4,
        y: G.y - reach * (0.2 + 0.9 * r(s + 830)) + 40 * age,
      };
      const cell = `snow_v${1 + (s % 2)}_0.b`;
      const size = (3 + 2 * r(s + 840)) * k;
      paint.tall(8, cell, "air", q, 0, size, pulse(age, 0, life, 0.08, 0.15), { add: true });
    }
  }
  {
    const count = low ? SIZE.sparkles / 2 : SIZE.sparkles;
    for (let s = 0; s < count; s += 1) {
      const born = T.frost[0] - 20 + r(s + 900) * (RIDGE_LASTS_MS - 240 - T.frost[0]);
      const u = win(t, born, 220);
      if (u < 0 || u >= 1) continue;
      const onLine = s % 2 === 1 && spots.length > 0;
      const spot = onLine ? spots[Math.floor(r(s + 910) * spots.length)]! : null;
      const q = spot
        ? { x: spot.p.x + (r(s + 920) - 0.5) * 16, y: spot.p.y - spot.tall * (0.3 + r(s + 930)) }
        : { x: G.x + (r(s + 940) - 0.5) * ringX * 4, y: G.y - reach * (0.1 + 0.95 * r(s + 950)) };
      const frame = u < 0.25 ? 1 : u < 0.55 ? 2 : u < 0.8 ? 3 : 1;
      const cell = `sparkle_${frame - 1}.b`;
      const size = (5 + 5 * r(s + 960)) * k;
      const a = 1 - smooth((u - 0.75) / 0.25);
      paint.tall(8, cell, "air", q, 0, size, 0.25 * a);
      paint.tall(8, cell, "air", q, 0, size, 0.95 * a, { add: true });
    }
  }
  return paint.out;
}

/* ── The player ─────────────────────────────────────────────────────────── */

export interface SpikesHost {
  air(): Container;
  ground(): Container;
  /** The yard's depth-sorted layer (buildings and creeps). */
  depth(): Container;
  /** A creep's ground point, or null once it is gone. */
  feet(id: number): Point | null;
  /** A flyer's drawn point in the air, or null once it is gone. */
  target(id: number): Point | null;
  /** The depth key of a ground point. */
  zAt(x: number, y: number): number;
  /** The depth key of a creep's body, or null once it is gone. */
  zFlyer(id: number): number | null;
  /** Whether a Krampus who throws shards is in the fight: only then is the sheet loaded. */
  wanted(): boolean;
  readonly classic: boolean;
  readonly low: boolean;
  /** The Quality copy to load (default: the one monster sheets use, never above Medium on a phone). */
  readonly quality?: Quality;
  /** For tests: how a sheet is fetched. */
  readonly load?: (url: string) => Promise<Texture>;
}

interface Live {
  readonly tick: number;
  readonly caster: number;
  readonly target: number;
  readonly level: number;
  readonly head: Point;
  readonly feet: Point;
  readonly seed: number;
  readonly track: TrackPoint[];
  cutMs?: number;
}

export class KrampusSpikesFx {
  private sheet: Texture | null = null;
  private loading = false;
  private failedLoad = false;
  private readonly textures = new Map<string, Texture>();
  private readonly shots: Live[] = [];
  private readonly airRoot = new Container();
  private readonly groundRoot = new Container();
  private readonly airSprites: Sprite[] = [];
  private readonly groundSprites: Sprite[] = [];
  private readonly depthSprites: Sprite[] = [];
  private used = { air: 0, ground: 0, depth: 0 };
  private seed = 1;
  private readonly stop: () => void;
  /** Ages (ms) of the live shots at the last draw: films label their stills with these. */
  ages: number[] = [];

  constructor(private readonly host: SpikesHost) {
    this.airRoot.eventMode = "none";
    this.groundRoot.eventMode = "none";
    // A pick starts the sheet's load at once, so it is in for his next shot.
    this.stop = onSpikeOption((option) => {
      if (option !== "today" && !this.host.classic && this.host.wanted()) this.load();
    });
  }

  /** Whether the spikes are the look in use (dev pick, Modern only). */
  get on(): boolean {
    return spikeOption() === "spikes" && !this.host.classic;
  }

  private load(): void {
    if (this.sheet || this.loading || this.failedLoad) return;
    this.loading = true;
    const load = this.host.load ?? ((url: string) => Assets.load<Texture>({ src: url, data: { autoGenerateMipmaps: true } }));
    load(artUrl(ridgeSheetUrl(this.host.quality ?? monsterSheetLevel()))).then(
      (texture) => {
        this.sheet = texture;
        this.loading = false;
      },
      (error: unknown) => {
        this.failedLoad = true;
        this.loading = false;
        console.warn("Krampus spikes did not load; today's volley is drawn.", error);
      },
    );
  }

  /**
   * A swing at a flyer: drawn here when the spikes are picked and the sheet is in (true); otherwise false, and the
   * battle draws today's volley. A swing while his last shot still plays (Monster Speed) fades that one's tail out.
   */
  shoot(tick: number, caster: number, head: Point, target: number, level: number, to: Point): boolean {
    if (!this.on) return false;
    this.load();
    if (!this.sheet) return false;
    for (const shot of this.shots) {
      if (shot.caster === caster && shot.cutMs === undefined && tick > shot.tick) shot.cutMs = (tick - shot.tick) * MS_PER_TICK;
    }
    const feet = this.host.feet(caster) ?? { x: head.x, y: head.y + 45 };
    const ground = this.host.feet(target) ?? { x: to.x, y: to.y + 100 };
    this.shots.push({ tick, caster, target, level, head, feet, seed: this.seed++, track: [{ ms: 0, ground, air: to }] });
    return true;
  }

  /** Live shots (tests, films). */
  get live(): number {
    return this.shots.length;
  }

  /** Draws every live shot at tick `shown` (the clock the creeps are drawn on). */
  update(shown: number): void {
    if (this.on && this.host.wanted()) this.load();
    this.used = { air: 0, ground: 0, depth: 0 };
    this.ages = [];
    if (this.shots.length > 0 || this.airSprites.length + this.groundSprites.length + this.depthSprites.length > 0) {
      const air = this.host.air();
      if (this.airRoot.parent !== air || air.children[air.children.length - 1] !== this.airRoot) air.addChild(this.airRoot);
      const ground = this.host.ground();
      if (this.groundRoot.parent !== ground) ground.addChild(this.groundRoot);
    }
    let keep = 0;
    for (const shot of this.shots) {
      const ageMs = (shown - shot.tick) * MS_PER_TICK;
      if (ageMs > RIDGE_LASTS_MS || (shot.cutMs !== undefined && ageMs > shot.cutMs + CUT_MS)) continue;
      this.shots[keep++] = shot;
      if (ageMs < 0) continue;
      // The flyer is followed until the hit; the cluster then stays planted where it struck.
      const last = shot.track[shot.track.length - 1]!;
      if (ageMs <= RIDGE_HIT_MS && ageMs > last.ms) {
        const air = this.host.target(shot.target);
        const ground = this.host.feet(shot.target);
        if (air && ground) shot.track.push({ ms: ageMs, ground, air });
      }
      this.ages.push(Math.round(ageMs));
      const pieces = ridgePieces({
        level: shot.level,
        head: shot.head,
        feet: shot.feet,
        track: shot.track,
        ageMs,
        seed: shot.seed,
        low: this.host.low,
        ...(shot.cutMs !== undefined ? { cutMs: shot.cutMs } : {}),
      });
      for (const p of pieces) this.draw(shot, p);
    }
    this.shots.length = keep;
    for (let i = this.used.air; i < this.airSprites.length; i += 1) this.airSprites[i]!.visible = false;
    for (let i = this.used.ground; i < this.groundSprites.length; i += 1) this.groundSprites[i]!.visible = false;
    for (let i = this.used.depth; i < this.depthSprites.length; i += 1) this.depthSprites[i]!.visible = false;
  }

  private texture(cell: string): Texture | null {
    if (!this.sheet) return null;
    let texture = this.textures.get(cell);
    if (!texture) {
      const c = ATLAS.cells[cell];
      if (!c) return null;
      texture = new Texture({ source: this.sheet.source, frame: new Rectangle(c[0], c[1], c[2], c[3]) });
      this.textures.set(cell, texture);
    }
    return texture;
  }

  private sprite(layer: RidgeLayer): Sprite {
    const pool = layer === "air" ? this.airSprites : layer === "ground" ? this.groundSprites : this.depthSprites;
    let sprite = pool[this.used[layer]];
    if (!sprite) {
      sprite = new Sprite(Texture.EMPTY);
      sprite.eventMode = "none";
      pool.push(sprite);
    }
    this.used[layer] += 1;
    const parent = layer === "air" ? this.airRoot : layer === "ground" ? this.groundRoot : this.host.depth();
    if (sprite.parent !== parent) parent.addChild(sprite);
    return sprite;
  }

  private draw(shot: Live, p: RidgePiece): void {
    const texture = this.texture(p.cell);
    const c = ATLAS.cells[p.cell];
    if (!texture || !c) return;
    const sprite = this.sprite(p.layer);
    sprite.texture = texture;
    sprite.anchor.set(c[4] / c[2], c[5] / c[3]);
    sprite.position.set(p.x, p.y);
    sprite.rotation = p.rotation;
    sprite.scale.set(p.scaleX, p.scaleY);
    sprite.alpha = p.alpha;
    sprite.blendMode = p.add ? "add" : "normal";
    sprite.tint = p.tint ?? 0xffffff;
    if (p.layer === "depth") {
      const body = p.byFlyer ? this.host.zFlyer(shot.target) : null;
      const z = body !== null ? body + p.byFlyer! * 0.5 : this.host.zAt(p.groundX ?? p.x, p.groundY ?? p.y);
      if (sprite.zIndex !== z) sprite.zIndex = z;
    }
    sprite.visible = true;
  }

  /** Forgets every shot (a new battle, or the layer going away). */
  clear(): void {
    this.shots.length = 0;
    for (const sprite of [...this.airSprites, ...this.groundSprites, ...this.depthSprites]) sprite.visible = false;
  }

  destroy(): void {
    this.stop();
    for (const sprite of [...this.airSprites, ...this.groundSprites, ...this.depthSprites]) sprite.destroy();
    this.airSprites.length = 0;
    this.groundSprites.length = 0;
    this.depthSprites.length = 0;
    this.airRoot.destroy();
    this.groundRoot.destroy();
    for (const texture of this.textures.values()) texture.destroy(false);
    this.textures.clear();
  }
}
