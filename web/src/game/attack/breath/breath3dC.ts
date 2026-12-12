import { KORATH_BREATH_HIT_TICKS } from "@/game/combat/rules/champions";
import { JET_LANDS_MS } from "./breathJet";
import {
  type Breath3dAtlas,
  type Breath3dLayer,
  type Breath3dMoment,
  type Breath3dPiece,
  type Breath3dTake,
  LEVEL_SCALE,
  Painter,
  backOut,
  lerp,
  levelOf,
  noise,
  pulse,
  smooth,
  spanGeometry,
  win,
} from "./breath3dKit";
import atlasC from "./breath3d_c_atlas.json";

/**
 * Take C, the Inferno Plume (neon): a wide volumetric dragon-fire cloud cone wrapping round the flyer, with heat
 * arcs. Korath's Breath of Fire in the Modern look for players since beta 11 (owner, 5 Dec 2026, desk
 * korath-c-players: "Yes, C replaces today's jet in Modern"); the Classic look keeps the painted jet.
 *
 * Round 2 (owner: Take C, slower pace): its plume is stretched 2.3x so the leading billow wall engulfs the flyer
 * at ~275 ms, as the engine's hit lands (`KORATH_BREATH_HIT_TICKS`), and the full cloud bloom and ash
 * dissipation play out over ~1.33 s, inside the 1.625 s between breaths.
 */

const TAKE_C_BASE_LASTS_MS = 580;

/** Take C's pace: 2.3x the jet's (its plume reaches the flyer at ~275 ms). */
export const BREATH3D_C_PACE = 2.3;
/**
 * Battle ticks until Take C's slowed plume reaches the flyer (22 ticks = 275 ms at 80 ticks/s): the engine's hit
 * (`KORATH_BREATH_HIT_TICKS`, owner 5 Dec 2026), so the plume and the damage land together.
 */
export const BREATH3D_C_HIT_TICKS = KORATH_BREATH_HIT_TICKS;
/** Battle ticks Korath holds his braced breath pose while Take C's throat flare pours out (700 ms). */
export const BREATH3D_C_BEAT_TICKS = 56;
/** Once Take C's throat flare has gone out (759 ms), only rising ash/soot remains: let it finish fading. */
const BREATH3D_C_TAIL_START_MS = 760;
/** Take C's whole life in real ms at its pace (1334). */
export const BREATH3D_C_LASTS_MS = Math.round(TAKE_C_BASE_LASTS_MS * BREATH3D_C_PACE);

const ATLAS_C = atlasC as unknown as Breath3dAtlas;

/* ── Take C: Inferno Plume ─────────────────────────────────────────────── */

function takeCPieces(moment: Breath3dMoment): Breath3dPiece[] {
  const paint = new Painter(ATLAS_C);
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

/** Take C as the player plays it. */
export const TAKE_C: Breath3dTake = {
  id: "c",
  atlas: ATLAS_C,
  pieces: takeCPieces,
  lastsMs: BREATH3D_C_LASTS_MS,
  pace: BREATH3D_C_PACE,
  hitTicks: BREATH3D_C_HIT_TICKS,
  beatTicks: BREATH3D_C_BEAT_TICKS,
  tailStartMs: BREATH3D_C_TAIL_START_MS,
};
