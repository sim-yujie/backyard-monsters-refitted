import { Assets, Container, Rectangle, Sprite, Texture } from "pixi.js";
import type { Point } from "@/game/yard/YardGrid";
import { monsterSheetLevel, type Quality } from "@/game/quality";
import { artUrl } from "../../../artUrl";
import { type BreathCaster, JET_HOLD_MS, JET_LANDS_MS, korathMouth } from "./breathJet";
import type { Breath3dTakeId } from "./breath3dPicker";
import atlasA from "./breath3d_a_atlas.json";
import atlasB from "./breath3d_b_atlas.json";
import atlasC from "./breath3d_c_atlas.json";
import atlasD from "./breath3d_d_atlas.json";

/**
 * Korath's Breath of Fire in Blender 3D — 4 distinct takes behind the dev-only picker
 * (`?breath3d=a|b|c|d`, Modern look only):
 *   - a: Furnace Torrent — pressurized helical flame stream with shock rings & deflection crown
 *   - b: Fireball Barrage — tumbling 3D fireball train with smoke rings & rapid detonations
 *   - c: Inferno Plume — wide volumetric dragon-fire cloud cone wrapping around the flyer + heat arcs
 *   - d: Molten Slag Gout — glossy obsidian-crusted liquid lava spit, splash crown & gravity drips to ground puddles
 *
 * Drawing only: hit timing (`JET_LANDS_MS = 120 ms`) and damage remain the engine's.
 */

const MS_PER_TICK = 1000 / 80;
const TAKE_C_BASE_LASTS_MS = 580;

/**
 * Round 2 (owner: Take C, slower pace now): stretches Take C's dragon plume 2.3x so the leading
 * billow wall engulfs the flyer at ~275 ms (`BREATH3D_C_HIT_TICKS = 22` ticks) and the full
 * cloud bloom + volcanic ash dissipation plays out over ~1.33 s (`1334 ms`), designed for a
 * ~1.6 s cadence. Takes A, B, and D stay at today's 1.0x pace.
 */
export const BREATH3D_C_PACE = 2.3;
/** Battle ticks until Take C's slowed plume reaches the flyer (22 ticks = 275 ms at 80 ticks/s). */
export const BREATH3D_C_HIT_TICKS = 22;
/** Battle ticks Korath holds his braced breath pose while Take C's throat flare pours out (700 ms). */
export const BREATH3D_C_BEAT_TICKS = 56;
/** Once Take C's throat flare has gone out (759 ms), only rising ash/soot remains — let it finish fading naturally. */
const BREATH3D_C_TAIL_START_MS = 760;

/** Visual pace multiplier per take (1.0 = today's 120 ms hit; 2.3 = Take C's ~275 ms hit / ~1.33 s bloom). */
export const BREATH3D_PACE: Readonly<Record<Breath3dTakeId, number>> = {
  a: 1,
  b: 1,
  c: BREATH3D_C_PACE,
  d: 1,
};

/** Total visual lifetime per take in real ms (A/B/D at today's pace; C at its 2.3x slow pace = 1334 ms). */
export const BREATH3D_LASTS_MS: Readonly<Record<Breath3dTakeId, number>> = {
  a: 520,
  b: 580,
  c: Math.round(TAKE_C_BASE_LASTS_MS * BREATH3D_C_PACE),
  d: 620,
};

/** Fast fade window when Korath starts a new breath while the previous tail still lingers. */
export const BREATH3D_CUT_MS = 110;

type Cell = readonly [number, number, number, number, number, number, number];
interface Atlas {
  readonly size: readonly [number, number];
  readonly cells: Readonly<Record<string, Cell>>;
}

const ATLASES: Readonly<Record<Breath3dTakeId, Atlas>> = {
  a: atlasA as unknown as Atlas,
  b: atlasB as unknown as Atlas,
  c: atlasC as unknown as Atlas,
  d: atlasD as unknown as Atlas,
};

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

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
const smooth = (x: number): number => {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
};
const backOut = (x: number, s = 1.4): number => {
  const t = clamp01(x);
  return 1 + (s + 1) * (t - 1) ** 3 + s * (t - 1) ** 2;
};
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const win = (t: number, a: number, ms: number): number => (t - a) / ms;
const pulse = (t: number, a: number, b: number, fin: number, fout: number): number =>
  t < a || t > b ? 0 : Math.min(smooth(win(t, a, fin)), 1 - smooth(win(t, b - fout, fout)));
const noise = (seed: number): number => {
  const x = Math.sin(seed * 12.9898) * 43758.5453;
  return x - Math.floor(x);
};
const levelOf = (level: number): number => Math.min(6, Math.max(4, Math.round(level)));

const LEVEL_SCALE: Readonly<Record<number, number>> = { 4: 0.80, 5: 0.98, 6: 1.16 };

class Painter {
  readonly out: Breath3dPiece[] = [];
  constructor(private readonly atlas: Atlas) {}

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

interface SpanGeom {
  dx: number;
  dy: number;
  span: number;
  ang: number;
  ux: number;
  uy: number;
  at: (along: number, side?: number) => Point;
}

function spanGeometry(mouth: Point, target: Point, nearStop = 8): SpanGeom | null {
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

/* ── Take A: Furnace Torrent ───────────────────────────────────────────── */

function takeAPieces(moment: Breath3dMoment): Breath3dPiece[] {
  const paint = new Painter(ATLASES.a);
  const pace = moment.pace ?? 1;
  const t = moment.ageMs / pace;
  if (t < 0 || t > BREATH3D_LASTS_MS.a) return paint.out;
  const g = spanGeometry(moment.mouth, moment.target, 8);
  if (!g) return paint.out;

  const level = levelOf(moment.level);
  const k = LEVEL_SCALE[level]!;
  const seed = moment.seed ?? 1;
  const r = (n: number): number => noise(seed * 97 + n);
  const rootLayer: Breath3dLayer = moment.hidden ? "underCaster" : "air";
  const shortFactor = g.span < 65 ? 0.78 : 1.0;

  // Front reaches target right at JET_LANDS_MS (120 ms)
  const front = smooth(t / JET_LANDS_MS);
  const reach = Math.max(8, g.span * front);
  const holdFade = 1 - smooth(win(t, 285, 135));
  const thin = 1 - 0.55 * smooth(win(t, 285, 135));
  const frame3 = Math.floor(t / 42) % 3;

  // 1. Soft atmospheric fiery glow beam beneath/behind the stream
  if (!moment.low && holdFade > 0.02) {
    const mid = g.at(reach * 0.52);
    const sx = (reach * 1.15) / paint.w("glow_beam_0.b");
    const sy = (44 * k * shortFactor * thin) / paint.h("glow_beam_0.b");
    paint.put("glow_beam_0.b", rootLayer, mid, g.ang, sx, sy, 0.48 * holdFade, true);
  }

  // 2. Chained sculpted helical flame ribbon segments along the torrent
  if (holdFade > 0.01) {
    const segLen = 52 * k * shortFactor;
    const count = Math.max(2, Math.min(6, Math.ceil(g.span / (segLen * 0.62))));
    const baseGirth = (26 + (level - 4) * 7) * shortFactor * thin;
    for (let i = 0; i < count; i += 1) {
      const f0 = i / count;
      const along = f0 * g.span;
      if (along > reach) break;
      const segReach = Math.min(segLen * (1.05 + 0.25 * f0), Math.max(14, reach - along + 16));
      const v = (i + (Math.floor(t / 95) % 2)) % 2 === 0 ? 1 : 2;
      const f = (frame3 + i) % 3;
      const cell = `ribbon_v${v}_${f}`;
      const girth = baseGirth * (0.72 + 0.52 * f0);
      const sx = segReach / paint.w(cell);
      const sy = (girth / paint.h(cell)) * (i % 2 === 0 ? 1 : -1);
      const layer: Breath3dLayer = i === 0 ? rootLayer : "air";
      const segAlpha = holdFade * smooth((reach - along) / 14);
      paint.put(cell, layer, g.at(along), g.ang, sx, sy, segAlpha, false);
      if (!moment.low) {
        paint.put(`${cell}.b`, layer, g.at(along), g.ang, sx * 1.03, sy * 1.06, (0.35 + 0.10 * (level - 4)) * segAlpha, true);
      }
    }

    // Leading spearhead flame lance tip rushing to target
    const tipF = frame3;
    const tipCell = `tip_${tipF}`;
    const tipAlpha = holdFade * (t < 155 ? 1 : 1 - smooth(win(t, 155, 110)));
    if (tipAlpha > 0.01) {
      const tipSize = (42 + (level - 4) * 8) * shortFactor;
      paint.sized(tipCell, "air", g.at(reach), g.ang, tipSize, tipAlpha);
      if (!moment.low) paint.sized(`${tipCell}.b`, "air", g.at(reach), g.ang, tipSize * 1.12, 0.55 * tipAlpha, { add: true });
    }
  }

  // 3. Blazing star-flare furnace nozzle anchored inside Korath's jaws
  if (t < 360) {
    const a = smooth(t / 22) * (1 - smooth(win(t, 270, 90)));
    const nf = Math.floor(t / 38) % 3;
    const size = (34 + (level - 4) * 6) * (t < JET_LANDS_MS ? 1.12 : 1.0);
    paint.sized(`nozzle_${nf}`, rootLayer, g.at(-5), g.ang, size, a);
    if (!moment.low) {
      paint.sized(`nozzle_${nf}.b`, rootLayer, g.at(-5), g.ang, size * 1.15, 0.65 * a, { add: true });
    }
  }

  // 4. Pulsing 3D tilted pressure shock-rings racing down the stream
  const ringCount = level === 4 ? 3 : level === 5 ? 4 : 5;
  for (let i = 0; i < ringCount; i += 1) {
    const born = 12 + i * 52;
    const travelMs = 130;
    const u = win(t, born, travelMs);
    if (u < 0 || u > 1) continue;
    const along = lerp(10, g.span * 0.94, u);
    if (along > reach + 8) continue;
    const sf = Math.min(2, Math.floor(u * 3));
    const size = lerp(18, 40 + (level - 4) * 7, u) * shortFactor;
    const a = smooth(u * 5) * (1 - smooth((u - 0.68) / 0.32));
    paint.sized(`shock_${sf}`, "air", g.at(along), g.ang, size, 0.92 * a);
    if (!moment.low) paint.sized(`shock_${sf}.b`, "air", g.at(along), g.ang, size * 1.12, 0.60 * a, { add: true });
  }

  // 5. Impact deflection crown splash at the flyer (starting right at 110 ms)
  if (t >= JET_LANDS_MS - 12 && t <= 390) {
    const cf = Math.floor((t - 108) / 48) % 3;
    const pop = backOut(win(t, JET_LANDS_MS - 12, 48), 1.3);
    const a = smooth(win(t, JET_LANDS_MS - 12, 24)) * (1 - smooth(win(t, 280, 110)));
    const size = (44 + (level - 4) * 9) * shortFactor * pop;
    const pos = g.at(g.span - 6);
    paint.sized(`crown_${cf}`, "frontFlyer", pos, g.ang, size, a);
    if (!moment.low) {
      paint.sized(`crown_${cf}.b`, "frontFlyer", pos, g.ang, size * 1.12, 0.68 * a, { add: true });
      const flash = 0.65 * (1 - smooth(win(t, JET_LANDS_MS, 90)));
      if (flash > 0.01) paint.sized("glow_core_0.b", "frontFlyer", pos, 0, size * 1.25, flash, { add: true });
    }
  }

  // 6. High-velocity spark streaks flung past the flyer
  if (!moment.low && t >= JET_LANDS_MS - 5) {
    const sparkN = level === 4 ? 5 : level === 5 ? 8 : 11;
    for (let i = 0; i < sparkN; i += 1) {
      const born = JET_LANDS_MS - 5 + r(i + 20) * 140;
      const u = win(t, born, 220 + r(i + 40) * 90);
      if (u < 0 || u > 1) continue;
      const spread = (r(i + 60) - 0.5) * 0.72;
      const speed = 38 + r(i + 80) * 44;
      const along = g.span - 4 + speed * u;
      const side = Math.sin(spread) * speed * u * 0.9 + (r(i + 90) - 0.5) * 14;
      const sv = 1 + (i % 3);
      const a = smooth(u * 8) * (1 - smooth((u - 0.55) / 0.45));
      paint.sized(`spark_v${sv}_0.b`, "air", g.at(along, side), g.ang + spread * 0.6, (14 + r(i + 95) * 10) * k, a, { add: true });
    }
  }

  // 7. Rising dark under-lit volcanic soot plumes lingering cleanly until 520 ms
  if (!moment.low && t >= 150) {
    const sootN = level === 4 ? 3 : level === 5 ? 4 : 6;
    for (let i = 0; i < sootN; i += 1) {
      const born = 150 + i * 28;
      const u = win(t, born, BREATH3D_LASTS_MS.a - born);
      if (u < 0 || u > 1) continue;
      const f = 0.32 + (i / Math.max(1, sootN - 1)) * 0.66;
      const side = (i % 2 === 0 ? 1 : -1) * (8 + 16 * f) * shortFactor;
      const p0 = g.at(g.span * f, side);
      const p = { x: p0.x + (r(i + 150) - 0.5) * 10 * u, y: p0.y - (18 + 14 * r(i + 160)) * u };
      const size = (24 + 14 * f) * k * (0.7 + 0.55 * u);
      const a = 0.68 * smooth(u * 4) * (1 - smooth((u - 0.48) / 0.52));
      paint.sized(`soot_v${1 + (i % 2)}_0`, "air", p, (r(i + 170) - 0.5) * 0.9, size, a, { flipY: i % 2 === 1 });
    }
  }

  return paint.out;
}

/* ── Take B: Fireball Barrage ──────────────────────────────────────────── */

function takeBPieces(moment: Breath3dMoment): Breath3dPiece[] {
  const paint = new Painter(ATLASES.b);
  const pace = moment.pace ?? 1;
  const t = moment.ageMs / pace;
  if (t < 0 || t > BREATH3D_LASTS_MS.b) return paint.out;
  const g = spanGeometry(moment.mouth, moment.target, 4);
  if (!g) return paint.out;

  const level = levelOf(moment.level);
  const k = LEVEL_SCALE[level]!;
  const seed = moment.seed ?? 1;
  const r = (n: number): number => noise(seed * 113 + n);
  const rootLayer: Breath3dLayer = moment.hidden ? "underCaster" : "air";

  const orbCount = level === 4 ? 3 : level === 5 ? 4 : 5;
  const flightMs = JET_LANDS_MS; // Lead fireball lands RIGHT at 120 ms!
  const staggerMs = 38;

  for (let i = 0; i < orbCount; i += 1) {
    const launch = i * staggerMs;
    const arrive = launch + flightMs;
    const age = t - launch;
    if (age < 0) continue;

    // 1. Explosive muzzle belch puff when each fireball exits Korath's jaws
    if (age < 90) {
      const mu = age / 90;
      const mf = Math.min(2, Math.floor(mu * 3));
      const mSize = (28 + (level - 4) * 5) * (0.8 + 0.35 * mu);
      const ma = smooth(mu * 5) * (1 - smooth((mu - 0.5) / 0.5));
      paint.sized(`muzzle_puff_${mf}`, rootLayer, g.at(-2), g.ang, mSize, ma);
      if (!moment.low) paint.sized(`muzzle_puff_${mf}.b`, rootLayer, g.at(-2), g.ang, mSize * 1.15, 0.55 * ma, { add: true });
    }

    // 2. Expanding 3D volcanic smoke rings left in the air behind the salvo
    if (!moment.low && age >= 25 && age <= 260) {
      const ru = (age - 25) / 235;
      const rf = Math.min(2, Math.floor(ru * 3));
      const along = lerp(10, g.span * 0.42, (i + 0.4) / orbCount);
      const rSize = lerp(16, 36 * k, ru);
      const ra = 0.62 * smooth(ru * 5) * (1 - smooth((ru - 0.45) / 0.55));
      paint.sized(`smoke_ring_${rf}`, "air", g.at(along), g.ang, rSize, ra);
    }

    // 3. Tumbling 3D fireball in flight
    if (age <= flightMs + 10) {
      const u = clamp01(age / flightMs);
      // Alternating sinusoidal weave so the barrage reads as a rolling helical train of fireballs!
      const sideAmp = Math.min(14, g.span * 0.09) * (i === 0 ? 0.35 : 1.0);
      const side = Math.sin(u * Math.PI * 1.5 + i * 2.1) * sideAmp * Math.sin(u * Math.PI);
      const pos = g.at(g.span * u, side);
      const ov = (i % 2) + 1;
      const of = Math.floor(age / 28) % 4;
      const orbSize = (i === 0 ? 45 : 37) * k * (0.74 + 0.36 * smooth(u * 2.5));
      const layer: Breath3dLayer = u < 0.18 ? rootLayer : "air";
      paint.sized(`orb_v${ov}_${of}`, layer, pos, g.ang, orbSize, 1.0);
      if (!moment.low) {
        paint.sized(`orb_v${ov}_${of}.b`, layer, pos, g.ang, orbSize * 1.14, 0.65, { add: true });
        paint.sized("glow_orb_0.b", layer, pos, 0, orbSize * 1.25, 0.38, { add: true });
      }
      // Trailing soot puff behind orb
      if (!moment.low && u > 0.15) {
        const tp = g.at(Math.max(0, g.span * u - 18), side * 0.7);
        paint.sized(`trail_puff_v${ov}_0`, "air", { x: tp.x, y: tp.y - 4 }, r(i + 12) * 6, orbSize * 0.58, 0.52 * (1 - u * 0.3));
      }
    }

    // 4. Staggered spherical fireball detonation on impact (lead orb at 120 ms!)
    const hitAge = t - arrive;
    if (hitAge >= -8 && hitAge <= 230) {
      const bu = clamp01((hitAge + 8) / 238);
      const bf = Math.min(3, Math.floor(bu * 4));
      const jitterX = i === 0 ? 0 : (r(i + 200) - 0.5) * 22;
      const jitterY = i === 0 ? 0 : (r(i + 210) - 0.5) * 18;
      const pos = { x: moment.target.x + jitterX, y: moment.target.y + jitterY - 6 * bu };
      const bSize = (i === 0 ? 54 : 42) * k * (0.65 + 0.55 * backOut(bu * 2.2, 1.1));
      const ba = smooth(bu * 9) * (1 - smooth((bu - 0.62) / 0.38));
      const layer: Breath3dLayer = i % 2 === 1 ? "behindFlyer" : "frontFlyer";
      paint.sized(`blast_${bf}`, layer, pos, r(i + 220) * 6.28, bSize, ba);
      if (!moment.low && bf <= 2) {
        paint.sized(`blast_${bf}.b`, layer, pos, r(i + 220) * 6.28, bSize * 1.12, 0.62 * ba, { add: true });
      }
      // Expanding shockwave ring on lead + final detonations
      if (!moment.low && (i === 0 || i === orbCount - 1) && hitAge >= 0 && hitAge < 150) {
        const wu = hitAge / 150;
        const wf = wu < 0.45 ? 0 : 1;
        const wSize = lerp(24, 68 * k, wu);
        paint.sized(`wave_${wf}.b`, "frontFlyer", pos, r(i + 230), wSize, 0.85 * (1 - smooth(wu)), { add: true });
      }
    }
  }

  // 5. Spinning burning cinders flung out from the barrage impacts
  if (!moment.low && t >= JET_LANDS_MS) {
    const cinderN = level === 4 ? 6 : level === 5 ? 9 : 12;
    for (let c = 0; c < cinderN; c += 1) {
      const born = JET_LANDS_MS + r(c + 300) * 140;
      const age = (t - born) / 1000;
      if (age < 0 || age > 0.34) continue;
      const dir = r(c + 310) * Math.PI * 2;
      const speed = 75 + r(c + 320) * 95;
      const q = {
        x: moment.target.x + Math.cos(dir) * speed * age,
        y: moment.target.y + Math.sin(dir) * speed * 0.75 * age - 40 * age + 280 * age * age,
      };
      const cv = 1 + (c % 3);
      const size = (7 + 4 * r(c + 330)) * k;
      const a = 1 - smooth((age - 0.18) / 0.16);
      const rot = age * (10 + 8 * r(c + 340)) * (c % 2 === 0 ? 1 : -1);
      paint.sized(`cinder_v${cv}_0`, "air", q, rot, size, 0.9 * a);
      paint.sized(`cinder_v${cv}_0.b`, "air", q, rot, size * 1.25, 0.75 * a, { add: true });
    }
  }

  return paint.out;
}

/* ── Take C: Inferno Plume ─────────────────────────────────────────────── */

function takeCPieces(moment: Breath3dMoment): Breath3dPiece[] {
  const paint = new Painter(ATLASES.c);
  const pace = moment.pace ?? BREATH3D_C_PACE;
  const t = moment.ageMs / pace;
  if (t < 0 || t > TAKE_C_BASE_LASTS_MS) return paint.out;
  const g = spanGeometry(moment.mouth, moment.target, 2);
  if (!g) return paint.out;

  const level = levelOf(moment.level);
  const k = LEVEL_SCALE[level]!;
  const seed = moment.seed ?? 1;
  const r = (n: number): number => noise(seed * 131 + n);
  const rootLayer: Breath3dLayer = moment.hidden ? "underCaster" : "air";
  const shortFactor = g.span < 65 ? 0.76 : 1.0;

  // 1. Broad warm atmospheric cloud glow
  if (!moment.low) {
    const ga = pulse(t, 0, 420, 45, 190);
    if (ga > 0.01) {
      const front = smooth(t / JET_LANDS_MS);
      const mid = g.at(g.span * front * 0.62);
      const sx = Math.max(40, g.span * front * 1.15) / paint.w("glow_cloud_0.b");
      const sy = (78 * k * shortFactor) / paint.h("glow_cloud_0.b");
      paint.put("glow_cloud_0.b", rootLayer, mid, g.ang, sx, sy, 0.40 * ga, true);
    }
  }

  // 2. Furnace throat flare anchoring the cone's narrow apex at Korath's jaws
  if (t < 330) {
    const tf = Math.floor(t / 55) % 2;
    const ta = smooth(t / 24) * (1 - smooth(win(t, 240, 90)));
    const size = (34 + (level - 4) * 6) * (t < JET_LANDS_MS ? 1.1 : 1.0);
    paint.sized(`throat_glow_${tf}`, rootLayer, g.at(-4), g.ang, size, ta);
    if (!moment.low) paint.sized(`throat_glow_${tf}.b`, rootLayer, g.at(-4), g.ang, size * 1.15, 0.62 * ta, { add: true });
  }

  // 3. Expanding dragon-cone of sculpted 3D cumulus billows aging across 4 heat-to-ash stages!
  const billowN = moment.low ? 9 : level === 4 ? 13 : level === 5 ? 17 : 21;
  const farSpread = (36 + (level - 4) * 11) * shortFactor;
  for (let i = 0; i < billowN; i += 1) {
    // Fraction along the cone (0.08 = near jaws, 1.06 = engulfing far side of flyer)
    const f = 0.08 + (i / Math.max(1, billowN - 1)) * 0.98;
    // Lead wave reaches flyer (f ~ 0.92) right at JET_LANDS_MS (120 ms)!
    const born = f * (JET_LANDS_MS * 0.92) + (r(i + 10) - 0.5) * 18;
    const life = lerp(310, 440, f);
    const age = t - born;
    if (age < 0 || age > life) continue;
    const u = age / life;

    // Billow drifts forward & expands outward into a wide dragon cone, then rises as hot smoke!
    const travel = g.span * (f * 0.74 + f * 0.30 * smooth(u * 1.6));
    const coneHalf = lerp(4, farSpread, f ** 0.9);
    const lane = ((i % 3) - 1) * 0.72 + (r(i + 25) - 0.5) * 0.55;
    const side = lane * coneHalf * (0.65 + 0.55 * u);
    const p0 = g.at(travel, side);
    const riseY = -22 * (u ** 1.35) * (0.5 + 0.5 * f);
    const pos = { x: p0.x, y: p0.y + riseY };

    // 4 heat-to-ash stages: 0 incandescent heart -> 1 roaring flame -> 2 ember-cracked ash -> 3 dark soot.
    // Smoothly crossfade adjacent stages across a narrow band so the 2.3x slower bloom (and 0.5x review)
    // cools fluidly without abrupt frame pops.
    const stage = u < 0.22 ? 0 : u < 0.48 ? 1 : u < 0.78 ? 2 : 3;
    const v = 1 + (i % 3);
    const size = lerp(22, 48 + (level - 4) * 7, f ** 0.8) * shortFactor * backOut(u * 4.5, 1.0) * (0.85 + 0.45 * u);
    const baseAlpha = smooth(u * 7) * (1 - smooth((u - 0.65) / 0.35));
    const rot = (r(i + 40) - 0.5) * 2.2 + (i % 2 === 0 ? 1 : -1) * 0.45 * u;

    // Depth wrap around the flyer: billows near the flyer alternate behind and in front of it!
    let layer: Breath3dLayer = "air";
    if (f < 0.22) layer = rootLayer;
    else if (f > 0.74) layer = i % 2 === 0 ? "behindFlyer" : "frontFlyer";

    const drawStage = (st: number, weight: number): void => {
      const a = baseAlpha * (st === 3 ? 0.78 : 0.96) * weight;
      if (a <= 0.005) return;
      paint.sized(`billow_v${v}_${st}`, layer, pos, rot, size, a, { flipY: i % 2 === 1 });
      if (!moment.low && st <= 1) {
        paint.sized(`billow_glow_v${v}_${st}.b`, layer, pos, rot, size * 1.12, (st === 0 ? 0.56 : 0.34) * a, {
          add: true,
          flipY: i % 2 === 1,
        });
      }
    };

    if (moment.low) {
      drawStage(stage, 1);
    } else {
      const cuts = [0.22, 0.48, 0.78] as const;
      const band = 0.055;
      let blended = false;
      for (let c = 0; c < cuts.length; c += 1) {
        const edge = cuts[c]!;
        if (Math.abs(u - edge) < band) {
          const blend = smooth((u - (edge - band)) / (2 * band));
          drawStage(c, 1 - blend);
          drawStage(c + 1, blend);
          blended = true;
          break;
        }
      }
      if (!blended) drawStage(stage, 1);
    }
  }

  // 4. Licking curved dragon-flame tongues hugging the cone edges & wrapping the flyer
  const tongueN = moment.low ? 2 : level === 4 ? 4 : level === 5 ? 5 : 7;
  for (let i = 0; i < tongueN; i += 1) {
    const f = 0.32 + (i / Math.max(1, tongueN - 1)) * 0.60;
    const born = f * JET_LANDS_MS * 0.92;
    const u = win(t, born, 220);
    if (u < 0 || u > 1) continue;
    const side = (i % 2 === 0 ? 1 : -1) * lerp(6, farSpread * 0.62, f);
    const pos = g.at(g.span * f, side);
    const tv = 1 + (i % 2);
    const tf = Math.floor(t / 55 + i) % 2;
    const size = (23 + (level - 4) * 5) * shortFactor * (0.7 + 0.40 * smooth(u * 2.5));
    const a = 0.88 * smooth(u * 6) * (1 - smooth((u - 0.55) / 0.45));
    const layer: Breath3dLayer = f > 0.78 ? "frontFlyer" : "air";
    paint.sized(`tongue_v${tv}_${tf}`, layer, pos, g.ang + (i % 2 === 0 ? 0.22 : -0.22), size, a);
    if (!moment.low) {
      paint.sized(`tongue_v${tv}_${tf}.b`, layer, pos, g.ang + (i % 2 === 0 ? 0.22 : -0.22), size * 1.12, 0.50 * a, { add: true });
    }
  }

  // 5. Shimmering golden heat-haze wave crescents rippling down the expanding dragon cone
  if (!moment.low) {
    const arcN = level === 4 ? 3 : level === 5 ? 4 : 5;
    for (let i = 0; i < arcN; i += 1) {
      const born = 15 + i * 52;
      const u = win(t, born, 175);
      if (u < 0 || u > 1) continue;
      const along = lerp(12, g.span * 1.06, u);
      const af = Math.min(2, Math.floor(u * 3));
      const size = lerp(22, (62 + (level - 4) * 12) * shortFactor, u);
      const a = 0.72 * smooth(u * 5) * (1 - smooth((u - 0.55) / 0.45));
      paint.sized(`heat_arc_${af}.b`, "air", g.at(along), g.ang, size, a, { add: true });
    }
  }

  // 6. Drifting glowing ash flakes rising from the firestorm
  if (!moment.low && t >= JET_LANDS_MS) {
    const ashN = level === 4 ? 6 : level === 5 ? 9 : 12;
    for (let i = 0; i < ashN; i += 1) {
      const born = JET_LANDS_MS + r(i + 400) * 160;
      const u = win(t, born, 290);
      if (u < 0 || u > 1) continue;
      const f = 0.45 + r(i + 410) * 0.65;
      const side = (r(i + 420) - 0.5) * farSpread * 2.0;
      const p0 = g.at(g.span * f, side);
      const pos = { x: p0.x + Math.sin(u * 5 + i) * 7, y: p0.y - (24 + r(i + 430) * 20) * u };
      const av = 1 + (i % 3);
      const size = (5 + r(i + 440) * 4) * k;
      const a = smooth(u * 6) * (1 - smooth((u - 0.5) / 0.5));
      paint.sized(`ash_v${av}_0`, "air", pos, u * 4 + i, size, 0.85 * a);
      paint.sized(`ash_v${av}_0.b`, "air", pos, u * 4 + i, size * 1.3, 0.65 * a, { add: true });
    }
  }

  return paint.out;
}

/* ── Take D: Molten Slag Gout ──────────────────────────────────────────── */

function takeDPieces(moment: Breath3dMoment): Breath3dPiece[] {
  const paint = new Painter(ATLASES.d);
  const pace = moment.pace ?? 1;
  const t = moment.ageMs / pace;
  if (t < 0 || t > BREATH3D_LASTS_MS.d) return paint.out;
  const g = spanGeometry(moment.mouth, moment.target, 4);
  if (!g) return paint.out;

  const level = levelOf(moment.level);
  const k = LEVEL_SCALE[level]!;
  const seed = moment.seed ?? 1;
  const r = (n: number): number => noise(seed * 149 + n);
  const rootLayer: Breath3dLayer = moment.hidden ? "underCaster" : "air";
  const groundPt = moment.targetGround ?? { x: moment.target.x, y: moment.target.y + 72 };
  const dropHeight = Math.max(28, groundPt.y - moment.target.y);

  // Subtle heavy ballistic lob arch (higher at longer spans, so the molten spit feels HEAVY!)
  const archH = Math.min(26, g.span * 0.16);
  const lobAt = (u: number): { p: Point; ang: number } => {
    const p0 = g.at(g.span * u);
    const yOff = -archH * 4 * u * (1 - u);
    const dyDu = -archH * 4 * (1 - 2 * u);
    const ang = Math.atan2(g.dy + dyDu, g.dx);
    return { p: { x: p0.x, y: p0.y + yOff }, ang };
  };

  // 1. Stretching viscous molten magma tendril bridges linking the flying lava globs
  if (t <= 240) {
    const uFront = clamp01(t / JET_LANDS_MS);
    const uTail = clamp01((t - 85) / 140);
    if (uFront > uTail + 0.04) {
      const segs = 2;
      for (let s = 0; s < segs; s += 1) {
        const ua = lerp(uTail, uFront, s / segs);
        const ub = lerp(uTail, uFront, (s + 1) / segs);
        const pa = lobAt(ua).p;
        const pb = lobAt(ub).p;
        const len = Math.hypot(pb.x - pa.x, pb.y - pa.y);
        if (len < 6) continue;
        const ang = Math.atan2(pb.y - pa.y, pb.x - pa.x);
        const tf = (Math.floor(t / 45) + s) % 3;
        const cell = `tendril_${tf}`;
        const sx = (len * 1.12) / paint.w(cell);
        const sy = (15 * k * (1 - 0.35 * uTail)) / paint.h(cell);
        const a = 1 - smooth(win(t, 165, 75));
        const layer: Breath3dLayer = s === 0 && ua < 0.25 ? rootLayer : "air";
        paint.put(cell, layer, pa, ang, sx, sy, a);
        if (!moment.low) paint.put(`${cell}.b`, layer, pa, ang, sx, sy * 1.15, 0.55 * a, true);
      }
    }
  }

  // 2. Heavy viscous obsidian-crusted molten lava globs flying along the lob
  const globCount = level === 4 ? 3 : level === 5 ? 4 : 5;
  for (let i = 0; i < globCount; i += 1) {
    const launch = i * 32;
    const arrive = launch + JET_LANDS_MS;
    const age = t - launch;
    if (age < 0 || age > JET_LANDS_MS + 8) continue;
    const u = clamp01(age / JET_LANDS_MS);
    const { p, ang } = lobAt(u);
    const side = i === 0 ? 0 : (i % 2 === 0 ? 1 : -1) * (5 + 3 * i) * Math.sin(u * Math.PI);
    const pos = { x: p.x - g.uy * side, y: p.y + g.ux * side };
    const gv = (i % 2) + 1;
    const gf = Math.floor(age / 38) % 3;
    const size = (i === 0 ? 52 : 38 - i * 1.5) * k * (0.78 + 0.30 * smooth(u * 2));
    const layer: Breath3dLayer = u < 0.2 ? rootLayer : "air";
    paint.sized(`glob_v${gv}_${gf}`, layer, pos, ang, size, 1.0);
    if (!moment.low) {
      paint.sized(`glob_v${gv}_${gf}.b`, layer, pos, ang, size * 1.12, 0.62, { add: true });
      if (i === 0) paint.sized("glow_magma_0.b", layer, pos, 0, size * 1.3, 0.42, { add: true });
    }

    // Secondary mini-splat for trailing globs
    if (i > 0 && t >= arrive - 6 && t <= arrive + 150) {
      const su = (t - (arrive - 6)) / 156;
      const sf = Math.min(3, Math.floor(su * 4));
      const jx = (r(i + 50) - 0.5) * 18;
      const jy = (r(i + 60) - 0.5) * 14;
      paint.sized(`splat_${sf}`, "frontFlyer", { x: moment.target.x + jx, y: moment.target.y + jy }, r(i + 70) * 6.28, 34 * k * backOut(su * 2.5, 1.1), 0.85 * (1 - smooth((su - 0.6) / 0.4)));
    }
  }

  // 3. Dramatic liquid lava star-splash crown on lead impact at 120 ms!
  if (t >= JET_LANDS_MS - 8 && t <= 375) {
    const su = (t - (JET_LANDS_MS - 8)) / (375 - (JET_LANDS_MS - 8));
    const sf = Math.min(3, Math.floor(su * 4));
    const size = (58 + (level - 4) * 10) * backOut(su * 2.6, 1.25);
    const a = smooth(su * 8) * (1 - smooth((su - 0.65) / 0.35));
    paint.sized(`splat_${sf}`, "frontFlyer", moment.target, r(5) * 6.28, size, a);
    if (!moment.low) {
      paint.sized(`splat_${sf}.b`, "frontFlyer", moment.target, r(5) * 6.28, size * 1.1, 0.64 * a, { add: true });
      const flash = 0.58 * (1 - smooth(su * 2.8));
      if (flash > 0.01) paint.sized("glow_magma_0.b", "frontFlyer", moment.target, 0, size * 1.25, flash, { add: true });
    }
  }

  // 4. Jagged flying dark-obsidian volcanic rock chunks blasted off on impact
  if (!moment.low && t >= JET_LANDS_MS) {
    const chunkN = level === 4 ? 5 : level === 5 ? 7 : 9;
    for (let c = 0; c < chunkN; c += 1) {
      const born = JET_LANDS_MS + r(c + 100) * 40;
      const age = (t - born) / 1000;
      if (age < 0 || age > 0.38) continue;
      const dir = r(c + 110) * Math.PI * 2;
      const spd = 65 + r(c + 120) * 85;
      const q = {
        x: moment.target.x + Math.cos(dir) * spd * age,
        y: moment.target.y + Math.sin(dir) * spd * 0.65 * age - 55 * age + 520 * age * age,
      };
      const cv = 1 + (c % 3);
      const size = (8 + 5 * r(c + 130)) * k;
      const a = 1 - smooth((age - 0.24) / 0.14);
      paint.sized(`slag_chunk_v${cv}_0`, "air", q, age * (8 + 8 * r(c + 140)), size, a);
    }
  }

  // 5. SIGNATURE: Gravity-falling burning lava teardrops + sizzling 23° ground puddles below the flyer!
  const dripN = moment.low ? 3 : level === 4 ? 4 : level === 5 ? 6 : 8;
  for (let d = 0; d < dripN; d += 1) {
    const born = JET_LANDS_MS + 8 + d * 24 + r(d + 200) * 18;
    const fallMs = 155 + r(d + 210) * 55;
    const landAt = born + fallMs;
    const dxOff = (r(d + 220) - 0.5) * (28 + (level - 4) * 8);
    const dyOff = (r(d + 230) - 0.5) * 10;

    // Falling vertical molten teardrop (accelerates under gravity: y = y0 + H * u^2)
    if (t >= born && t <= landAt) {
      const u = (t - born) / fallMs;
      const q = {
        x: moment.target.x + dxOff * (0.45 + 0.55 * u),
        y: lerp(moment.target.y + 4, groundPt.y + dyOff, u * u),
      };
      const dv = 1 + (d % 2);
      const df = u < 0.5 ? 0 : 1;
      const size = (24 + 7 * r(d + 240)) * k;
      paint.sized(`drip_v${dv}_${df}`, "air", q, 0, size, 1.0);
      if (!moment.low) paint.sized(`drip_v${dv}_${df}.b`, "air", q, 0, size * 1.15, 0.62, { add: true });
    }

    // Sizzling isometric molten lava puddle on the ground layer right where the drip lands!
    if (t >= landAt - 6 && t <= BREATH3D_LASTS_MS.d) {
      const pu = clamp01((t - (landAt - 6)) / Math.max(90, BREATH3D_LASTS_MS.d - (landAt - 6)));
      const pf = pu < 0.22 ? 0 : pu < 0.64 ? 1 : 2;
      const gp = { x: groundPt.x + dxOff, y: groundPt.y + dyOff };
      const pSize = (d < 2 ? 48 : 34) * k * backOut(pu * 3.5, 1.1);
      const pa = smooth(pu * 10) * (1 - smooth((pu - 0.68) / 0.32));
      paint.sized(`puddle_${pf}`, "ground", gp, 0, pSize, pa);
      if (!moment.low && pf <= 1) {
        paint.sized(`puddle_${pf}.b`, "ground", gp, 0, pSize * 1.15, 0.58 * pa, { add: true });
      }
      // Rising volcanic sulfur-black fume wisp off the hottest ground puddles
      if (!moment.low && d < 3 && pu > 0.12) {
        const fu = (pu - 0.12) / 0.88;
        const fp = { x: gp.x + (r(d + 260) - 0.5) * 8 * fu, y: gp.y - 6 - 24 * fu };
        paint.sized(`fume_v${1 + (d % 2)}_0`, "air", fp, (r(d + 270) - 0.5) * 0.7, (18 + 10 * fu) * k, 0.58 * smooth(fu * 4) * (1 - smooth((fu - 0.45) / 0.55)));
      }
    }
  }

  // 6. Dark volcanic fumes rising from the splashed flyer itself
  if (!moment.low && t >= JET_LANDS_MS + 35 && dropHeight > 0) {
    const fumeN = level === 4 ? 2 : 3;
    for (let i = 0; i < fumeN; i += 1) {
      const born = JET_LANDS_MS + 35 + i * 35;
      const u = win(t, born, BREATH3D_LASTS_MS.d - born);
      if (u < 0 || u > 1) continue;
      const pos = {
        x: moment.target.x + (i - 1) * 14 + (r(i + 300) - 0.5) * 10 * u,
        y: moment.target.y - 6 - 24 * u,
      };
      paint.sized(`fume_v${1 + (i % 2)}_0`, "air", pos, (r(i + 310) - 0.5) * 0.8, (22 + 12 * u) * k, 0.60 * smooth(u * 4) * (1 - smooth((u - 0.5) / 0.5)));
    }
  }

  return paint.out;
}

/* ── Public dispatcher ─────────────────────────────────────────────────── */

export function breath3dPieces(take: Breath3dTakeId, moment: Breath3dMoment): Breath3dPiece[] {
  const raw =
    take === "a"
      ? takeAPieces(moment)
      : take === "b"
        ? takeBPieces(moment)
        : take === "c"
          ? takeCPieces(moment)
          : takeDPieces(moment);
  const cut = moment.cutMs;
  if (cut === undefined) return raw;
  const fade = 1 - smooth(win(moment.ageMs, cut, BREATH3D_CUT_MS));
  if (fade <= 0) return [];
  return raw.map((p) => ({ ...p, alpha: p.alpha * fade })).filter((p) => p.alpha > 0.005);
}

/* ── Pixi player (dev-only) ────────────────────────────────────────────── */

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
    readonly take: Breath3dTakeId,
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

  /** Battle ticks from swing until this take's visual impact reaches the flyer (used to time the damage pop). */
  get hitTicks(): number {
    return this.take === "c" ? BREATH3D_C_HIT_TICKS : Math.round(JET_LANDS_MS / MS_PER_TICK);
  }

  /** Optional longer pose-hold ticks while active flame pours out of Korath's jaws (Take C slow pace). */
  get beatTicks(): number | undefined {
    return this.take === "c" ? BREATH3D_C_BEAT_TICKS : undefined;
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
      const c = ATLASES[this.take].cells[cell];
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
        // when today's 1.01 s engine cadence triggers the next breath.
        if (this.take !== "c" || elapsedMs < BREATH3D_C_TAIL_START_MS) {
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
    const maxMs = BREATH3D_LASTS_MS[this.take];
    const pace = BREATH3D_PACE[this.take];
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

      const pieces = breath3dPieces(this.take, {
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
