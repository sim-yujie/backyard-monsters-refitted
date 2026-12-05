import type { Point } from "@/game/yard/YardGrid";
import {
  type Breath3dAtlas,
  type Breath3dLayer,
  type Breath3dMoment,
  type Breath3dPiece,
  type Breath3dTake,
  LEVEL_SCALE,
  Painter,
  backOut,
  clamp01,
  lerp,
  levelOf,
  noise,
  smooth,
  spanGeometry,
  win,
  takePieces,
} from "./breath3dKit";
import { BREATH3D_C_LASTS_MS, BREATH3D_C_PACE, TAKE_C } from "./breath3dC";
import { JET_LANDS_MS } from "./breathJet";
import type { Breath3dTakeId } from "./breath3dPicker";
import atlasA from "./breath3d_a_atlas.json";
import atlasB from "./breath3d_b_atlas.json";
import atlasD from "./breath3d_d_atlas.json";

export * from "./breath3dKit";
export * from "./breath3dC";

/**
 * Korath's Breath of Fire in Blender 3D: the takes behind the dev-only picker (`?breath3d=today|a|b|c|d`, Modern
 * look only). Only a DEV branch imports this module, so none of A, B or D reaches a production build:
 *   - a: Furnace Torrent: pressurized helical flame stream with shock rings & deflection crown
 *   - b: Fireball Barrage: tumbling 3D fireball train with smoke rings & rapid detonations
 *   - c: Inferno Plume (`breath3dC.ts`): the players' take in the Modern look since beta 11
 *   - d: Molten Slag Gout: glossy obsidian-crusted liquid lava spit, splash crown & gravity drips to ground puddles
 *
 * Drawing only: hit timing (`KORATH_BREATH_HIT_TICKS`, 275 ms) and damage remain the engine's; Takes A, B and D
 * still reach the flyer at their own 120 ms, ahead of the hit.
 */

/** Visual pace multiplier per take (1.0 = the jet's 120 ms reach; 2.3 = Take C's ~275 ms hit / ~1.33 s bloom). */
export const BREATH3D_PACE: Readonly<Record<Breath3dTakeId, number>> = {
  a: 1,
  b: 1,
  c: BREATH3D_C_PACE,
  d: 1,
};

/** Total visual lifetime per take in real ms (A/B/D at the jet's pace; C at its 2.3x slow pace = 1334 ms). */
export const BREATH3D_LASTS_MS: Readonly<Record<Breath3dTakeId, number>> = {
  a: 520,
  b: 580,
  c: BREATH3D_C_LASTS_MS,
  d: 620,
};

const ATLAS_A = atlasA as unknown as Breath3dAtlas;
const ATLAS_B = atlasB as unknown as Breath3dAtlas;
const ATLAS_D = atlasD as unknown as Breath3dAtlas;

/* ── Take A: Furnace Torrent ───────────────────────────────────────────── */

function takeAPieces(moment: Breath3dMoment): Breath3dPiece[] {
  const paint = new Painter(ATLAS_A);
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
  const paint = new Painter(ATLAS_B);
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

/* ── Take D: Molten Slag Gout ──────────────────────────────────────────── */

function takeDPieces(moment: Breath3dMoment): Breath3dPiece[] {
  const paint = new Painter(ATLAS_D);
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

/** The jet's reach in battle ticks (120 ms), where A, B and D meet the flyer. */
const JET_REACH_TICKS = Math.round(JET_LANDS_MS / (1000 / 80));

/** Every take, for the dev picker. */
export const BREATH3D_TAKE_DEFS: Readonly<Record<Breath3dTakeId, Breath3dTake>> = {
  a: { id: "a", atlas: ATLAS_A, pieces: takeAPieces, lastsMs: BREATH3D_LASTS_MS.a, pace: 1, hitTicks: JET_REACH_TICKS },
  b: { id: "b", atlas: ATLAS_B, pieces: takeBPieces, lastsMs: BREATH3D_LASTS_MS.b, pace: 1, hitTicks: JET_REACH_TICKS },
  c: TAKE_C,
  d: { id: "d", atlas: ATLAS_D, pieces: takeDPieces, lastsMs: BREATH3D_LASTS_MS.d, pace: 1, hitTicks: JET_REACH_TICKS },
};

/** A take's pieces at `moment` (dev and tests). */
export function breath3dPieces(take: Breath3dTakeId, moment: Breath3dMoment): Breath3dPiece[] {
  return takePieces(BREATH3D_TAKE_DEFS[take], moment);
}
