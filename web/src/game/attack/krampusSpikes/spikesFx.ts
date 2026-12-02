import { Assets, Container, Rectangle, Sprite, Texture } from "pixi.js";
import type { Point } from "@/game/yard/YardGrid";
import { artUrl } from "../../../artUrl";
import { VOLLEY_FLIGHT_MS } from "../iceShard/iceShardFx";
import atlasData from "./spikesAtlas.json";
import { onSpikeOption, spikeOption, type SpikeOption } from "./spikeChoice";

/**
 * LOCAL TEST GAME ONLY: four "juicy ice spikes" looks for Krampus's Ice Shards (owner, 2 Dec 2026 grilling, after
 * the TikTok "How to make ice spikes juicy": charge up, spikes burst out, each grows, smaller ones fan out, the
 * ground cracks, a big cluster at the enemy, shatter, frost). Picked with the dev buttons or `?krampusspikes=`
 * (`spikeChoice.ts`); "today" keeps the Glacier Volley (`iceShard/iceShardFx.ts`). The battle layer loads this
 * module only in a dev build.
 *
 * - **A Rime Skewer** (ground): slender needles zip along the ground to the spot under the flyer, then a tall
 *   spire of needles spears up through it.
 * - **B Glacier Fang** (ground): heavy slab fangs heave up along the ground, then a towering crown of curved
 *   monolith jaws bursts up round the flyer (the slower, showier one).
 * - **C Frost Lance** (mid-air): a ridge of faceted prisms grows on the slant from his head to the flyer, then a
 *   crystal nova engulfs it.
 * - **D Blizzard Scythe** (mid-air): curved horn-blades sweep up the slant, then a clawed vortex crown clamps it.
 *
 * neon (Antigravity) designed the four (art-samples/krampus-spikes/neon/r1); Codex sol painted every piece on
 * magenta (art-samples/krampus-spikes/takes), cut and packed by `tools/build_atlas.py` into one sheet per option and
 * look (`/assets/fx/krampusspikes/<option>.<look>.webp`). This code only places, turns, scales and fades them.
 *
 * Look only: the hit, its timing and its damage are the engine's. Every option is drawn so its spikes touch the
 * flyer when today's volley does (193/180/170 ms at level 4/5/6), and is gone before his next shot. Since 2 Dec 2026
 * the engine's hit, and so the flyer's number (`iceShardLook(level).lands`), comes 0.5 s after the shot
 * (`KRAMPUS_SHARD_HIT_TICKS`), every 114 ticks (about 1.43 s).
 */

export type SpikeLook = "modern" | "classic";
export type SpikeDesign = Exclude<SpikeOption, "today">;

const MS_PER_TICK = 1000 / 80;

/* ── The four designs (neon's numbers, round 1) ───────────────────────── */

type ByLevel = Readonly<Record<number, number>>;

export interface Design {
  readonly kind: "ground" | "air";
  /** Spikes along the line, by level. */
  readonly count: ByLevel;
  /** Pairs of smaller spikes fanned out at the sides, on the line's last spots, by level. */
  readonly fans: ByLevel;
  /** px of the first and the last spike on the line (tall on the ground, long in the air), at level 5. */
  readonly first: number;
  readonly last: number;
  /** ms after the swing the line starts. */
  readonly lineStart: number;
  /** ms a spike takes to pop to full size. */
  readonly pop: number;
  /** A fanned spike's tilt off the line, radians, by level, and its size against the spike it flanks. */
  readonly fanTilt: ByLevel;
  readonly fanScale: number;
  /** px a fanned spike stands off the line (before its own size is added). */
  readonly fanGap: number;
  /** Ground: the line's spikes drawn this much wider than painted. */
  readonly girth: number;
  /** Ground: ms the cluster takes to shoot up to the flyer, ending as the hit lands. */
  readonly rise: number;
  /**
   * The cluster, by level: ground, its least height in px (it is drawn tall enough to reach past the flyer, `reach`
   * times the flyer's height over the ground); air, its width round the flyer.
   */
  readonly cluster: ByLevel;
  /** Ground: the cluster's height against the flyer's height over its ground point. */
  readonly reach: number;
  /** The cluster is drawn BEHIND the flyer (framing it) rather than in front (a skewer through it, or over it in the air). */
  readonly behind: boolean;
  /** Air: ms before the hit the cluster starts to open, and the flash flares. */
  readonly lead: number;
  /** Air: the cluster's turn, radians a second (the Scythe's vortex). */
  readonly spin: number;
  /** ms after the hit the shatter starts, and its length. */
  readonly shatterAt: number;
  readonly shatterMs: number;
  /** ms after the hit the line's spikes start to melt from the top, and how long it takes. */
  readonly meltAt: number;
  readonly meltMs: number;
  /** ms after the hit everything is gone. */
  readonly tail: number;
  /** Sizes in px at level 5. */
  readonly charge: number;
  readonly crack: number;
  readonly flash: number;
  readonly mist: number;
  readonly sparkle: number;
  readonly chips: number;
}

export const DESIGNS: Readonly<Record<SpikeDesign, Design>> = {
  a: {
    kind: "ground",
    count: { 4: 5, 5: 7, 6: 9 },
    fans: { 4: 1, 5: 2, 6: 3 },
    first: 18,
    last: 34,
    lineStart: 40,
    pop: 45,
    fanTilt: { 4: 0.42, 5: 0.42, 6: 0.42 },
    // neon r2: the trail's spikes 1.3 times wider, ~24 px flanks standing well off it
    fanScale: 0.75,
    fanGap: 10,
    girth: 1.3,
    rise: 55,
    // neon r2: the spire trimmed to 125 px at level 6
    cluster: { 4: 105, 5: 115, 6: 125 },
    reach: 1.2,
    behind: false,
    lead: 0,
    spin: 0,
    shatterAt: 190,
    shatterMs: 150,
    meltAt: 40,
    meltMs: 200,
    tail: 450,
    // neon r2: a bigger charge on his horns (32-40 px)
    charge: 38,
    // wider than the spire's foot, so the cracked ground shows round it (the lead's check, 2 Dec)
    crack: 125,
    flash: 56,
    mist: 52,
    sparkle: 60,
    chips: 38,
  },
  b: {
    kind: "ground",
    count: { 4: 4, 5: 5, 6: 6 },
    fans: { 4: 1, 5: 2, 6: 2 },
    first: 18,
    last: 34,
    lineStart: 50,
    pop: 55,
    fanTilt: { 4: 0.3, 5: 0.3, 6: 0.3 },
    fanScale: 0.65,
    fanGap: 8,
    girth: 1,
    rise: 65,
    // neon r2: the jaws 15% smaller, BEHIND Fomor (a cradle framing him), the peak held ~150 ms
    cluster: { 4: 98, 5: 109, 6: 120 },
    reach: 1.1,
    behind: true,
    lead: 0,
    spin: 0,
    shatterAt: 110,
    shatterMs: 170,
    meltAt: 60,
    meltMs: 220,
    tail: 480,
    charge: 34,
    // wider than the jaws' foot, so the crater shows round it (the lead's check, 2 Dec)
    crack: 140,
    flash: 62,
    mist: 60,
    sparkle: 64,
    chips: 44,
  },
  c: {
    kind: "air",
    count: { 4: 6, 5: 8, 6: 10 },
    fans: { 4: 1, 5: 2, 6: 3 },
    first: 22,
    last: 46,
    lineStart: 35,
    pop: 50,
    // neon r2: the upper fan spread wider
    fanTilt: { 4: 0.55, 5: 0.55, 6: 0.55 },
    fanScale: 0.62,
    fanGap: 9,
    girth: 1,
    rise: 0,
    cluster: { 4: 76, 5: 92, 6: 108 },
    reach: 0,
    behind: true,
    // neon r2: the nova and its flash 50 ms earlier, full as the hit lands; r3: drawn BEHIND Fomor
    lead: 75,
    spin: 0,
    shatterAt: 180,
    shatterMs: 150,
    meltAt: 50,
    meltMs: 200,
    // neon r3: frost held 30 ms longer
    tail: 480,
    charge: 36,
    crack: 92,
    flash: 64,
    mist: 54,
    sparkle: 62,
    chips: 40,
  },
  d: {
    kind: "air",
    count: { 4: 5, 5: 7, 6: 9 },
    fans: { 4: 1, 5: 2, 6: 3 },
    first: 24,
    last: 48,
    lineStart: 45,
    pop: 55,
    // neon: the fan opens 22, 30, 38 degrees by level
    fanTilt: { 4: 0.38, 5: 0.52, 6: 0.66 },
    fanScale: 0.62,
    fanGap: 4,
    girth: 1,
    rise: 0,
    // neon r2: the vortex 10% smaller, so Fomor reads through it
    cluster: { 4: 72, 5: 86, 6: 100 },
    reach: 0,
    behind: false,
    lead: 25,
    spin: 3,
    shatterAt: 190,
    shatterMs: 160,
    meltAt: 50,
    meltMs: 210,
    // neon r3: frost held 30 ms longer
    tail: 490,
    charge: 34,
    crack: 96,
    flash: 60,
    mist: 58,
    sparkle: 66,
    chips: 42,
  },
};

const BY_LEVEL: ByLevel = { 4: 0.88, 5: 1, 6: 1.12 };
const levelOf = (level: number): number => Math.min(6, Math.max(4, Math.round(level)));

/** ms from the swing to the hit: today's, so the flyer's number and the death hold are unchanged. */
export const spikeContactMs = (level: number): number => VOLLEY_FLIGHT_MS[levelOf(level)]!;

/** How long a shot of `design` at `level` is drawn, ms. */
export const spikeLastsMs = (design: SpikeDesign, level: number): number => spikeContactMs(level) + DESIGNS[design].tail;

/* ── Atlas ──────────────────────────────────────────────────────────────── */

type Cells = Readonly<Record<string, readonly number[]>>;
interface AtlasLook {
  readonly size: readonly number[];
  readonly cells: Cells;
  readonly pivots: Cells;
}
const ATLAS = atlasData as unknown as Readonly<Record<SpikeDesign, Readonly<Record<SpikeLook, AtlasLook>>>>;

/** The sheet of a design in a look: an art path, fetched through `artUrl` where it loads. */
export const spikeSheetUrl = (design: SpikeDesign, look: SpikeLook): string =>
  `/assets/fx/krampusspikes/${design}.${look}.webp`; // art path, not fetched

/* ── The pieces at one moment (pure: tests read this) ─────────────────── */

export type SpikeLayer = "air" | "ground" | "depth";

export interface SpikePiece {
  readonly cell: string;
  readonly layer: SpikeLayer;
  /** World point the cell's pivot sits on. */
  readonly x: number;
  readonly y: number;
  readonly rotation: number;
  readonly scaleX: number;
  readonly scaleY: number;
  readonly alpha: number;
  readonly pivotX: number;
  readonly pivotY: number;
  /** A `depth` piece: the ground point it sorts by among the buildings and creeps. */
  readonly groundX?: number;
  readonly groundY?: number;
  /** A `depth` piece sorted against the flyer: just in front of it (1, a skewer) or just behind it (-1, a cradle). */
  readonly byFlyer?: 1 | -1;
  /** Added light (Modern only). */
  readonly add?: boolean;
}

export interface SpikeMoment {
  readonly design: SpikeDesign;
  readonly look: SpikeLook;
  readonly level: number;
  /** His drawn head (where the charge flares and the mid-air line starts) and his feet (the ground line's start). */
  readonly head: Point;
  readonly feet: Point;
  /** The flyer in the air, where it is drawn, and the ground under it. */
  readonly target: Point;
  readonly ground: Point;
  /** Where the line was aimed at the swing (air: the flyer; ground: the ground under it), so it never slides. */
  readonly aimAir?: Point;
  readonly aimGround?: Point;
  /** ms since the swing. */
  readonly ageMs: number;
  readonly seed?: number;
  /** Reduce effects: no chips, mist or snow. */
  readonly low?: boolean;
}

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
const smooth = (x: number): number => {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
};
/** Pops past full and settles back. */
const backOut = (x: number): number => {
  const t = clamp01(x);
  const s = 1.9;
  return 1 + (s + 1) * (t - 1) ** 3 + s * (t - 1) ** 2;
};
const noise = (seed: number): number => {
  const x = Math.sin(seed * 12.9898) * 43758.5453;
  return x - Math.floor(x);
};
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

class Painter {
  readonly out: SpikePiece[] = [];
  constructor(
    private readonly atlas: AtlasLook,
    private readonly modern: boolean,
  ) {}
  w(cell: string): number {
    return this.atlas.cells[cell]?.[2] ?? 1;
  }
  h(cell: string): number {
    return this.atlas.cells[cell]?.[3] ?? 1;
  }
  put(
    cell: string,
    layer: SpikeLayer,
    p: Point,
    rotation: number,
    sx: number,
    sy: number,
    alpha: number,
    extra: { ground?: Point; flyer?: 1 | -1; add?: boolean } = {},
  ): void {
    const pv = this.atlas.pivots[cell];
    if (!pv || alpha <= 0.003 || sx === 0 || sy === 0) return;
    this.out.push({
      cell,
      layer,
      x: p.x,
      y: p.y,
      rotation,
      scaleX: sx,
      scaleY: sy,
      alpha: Math.min(1, alpha),
      pivotX: pv[0]!,
      pivotY: pv[1]!,
      ...(extra.ground ? { groundX: extra.ground.x, groundY: extra.ground.y } : {}),
      ...(extra.flyer ? { byFlyer: extra.flyer } : {}),
      ...(extra.add && this.modern ? { add: true } : {}),
    });
  }
}

/** The flyer's frame of the hit: a 0..1 window of `t` from `a` lasting `ms`. */
const win = (t: number, a: number, ms: number): number => (t - a) / ms;

/** Every piece of a shot at `moment`, in draw order within each layer. */
export function spikePieces(moment: SpikeMoment): SpikePiece[] {
  const { design: id, look, ageMs: t, low = false, seed = 1 } = moment;
  const d = DESIGNS[id];
  const level = levelOf(moment.level);
  const atlas = ATLAS[id]?.[look];
  if (!atlas) return [];
  const paint = new Painter(atlas, look === "modern");
  const C = spikeContactMs(level);
  const end = C + d.tail;
  if (t < 0 || t > end) return paint.out;
  const k = BY_LEVEL[level]!;
  const flip = noise(seed * 7) < 0.5 ? -1 : 1;

  // 1. Charge: a frost flare on his horns, two frames.
  {
    const a1 = win(t, 0, 60);
    if (a1 >= 0 && a1 < 1) {
      const s = (d.charge * 0.75 * k * (0.6 + 0.6 * smooth(a1 * 2))) / paint.w("charge1");
      paint.put("charge1", "air", moment.head, t * 0.004, s, s, smooth(a1 * 4) * (1 - smooth((a1 - 0.7) / 0.3)), { add: true });
    }
    const a2 = win(t, 40, 105);
    if (a2 >= 0 && a2 < 1) {
      const s = (d.charge * k * (0.7 + 0.45 * smooth(a2 * 1.5))) / paint.w("charge2");
      paint.put("charge2", "air", moment.head, -t * 0.003, s, s, smooth(a2 * 5) * (1 - smooth((a2 - 0.55) / 0.45)), { add: true });
    }
  }

  const n = d.count[level]!;
  const fans = d.fans[level]!;
  const tilt = d.fanTilt[level]!;
  const spikeCell = (i: number): string => `spike${1 + Math.min(3, Math.floor((i / n) * 4))}`;
  const melt = (i: number): number => smooth(win(t, C + d.meltAt + i * 10, d.meltMs));

  if (d.kind === "ground") {
    // 2-4. The line on the ground, from his feet to the ground under the flyer (where it was at the swing).
    const from = moment.feet;
    const to = moment.aimGround ?? moment.ground;
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const span = Math.hypot(dx, dy);
    if (span > 24) {
      const ux = dx / span;
      const uy = dy / span;
      // the ground's own sideways, drawn on the 2:1 diamond
      const px0 = -2 * uy;
      const py0 = ux / 2;
      const pl = Math.max(1e-6, Math.hypot(px0, py0));
      const px = px0 / pl;
      const py = py0 / pl;
      const start = 16;
      const stop = 10;
      const last = C - d.rise;
      for (let i = 0; i < n; i += 1) {
        const f = n === 1 ? 1 : i / (n - 1);
        const born = d.lineStart + f * (last - d.lineStart);
        if (t < born) continue;
        const along = start + (span - start - stop) * (0.06 + 0.94 * f);
        const jitter = (noise(seed * 13 + i) - 0.5) * 4;
        const spot = { x: from.x + ux * along + px * jitter, y: from.y + uy * along + py * jitter };
        const tall = lerp(d.first, d.last, f) * k;
        const grow = backOut(win(t, born, d.pop));
        const m = melt(i);
        const cell = spikeCell(i);
        const s = tall / paint.h(cell);
        const mirror = noise(seed * 17 + i) < 0.5 ? -1 : 1;
        paint.put(cell, "depth", spot, 0, s * d.girth * mirror * (0.5 + 0.5 * grow), s * grow * (1 - 0.8 * m), 1 - m, { ground: spot });
        if (i >= n - fans) {
          for (const side of [-1, 1]) {
            const off = (d.fanGap + tall * 0.4) * side;
            const q = { x: spot.x + px * off, y: spot.y + py * off };
            const g = backOut(win(t, born + 15, d.pop));
            const fs = (tall * d.fanScale) / paint.h(cell);
            const lean = (q.x >= spot.x ? 1 : -1) * tilt;
            paint.put(cell, "depth", q, lean, fs * d.girth * side * (0.5 + 0.5 * g), fs * g * (1 - 0.8 * m), 1 - m, { ground: q });
          }
        }
      }
    }
    // 6. The big finish: the cluster shoots up from the ground under the flyer, through it, as the hit lands.
    const lift = Math.max(30, moment.ground.y - moment.target.y);
    const height = Math.min(200, Math.max(d.cluster[level]!, lift * d.reach));
    const ref = paint.h("cluster3");
    const s = height / ref;
    const r = win(t, C - d.rise, d.rise);
    const shatter = win(t, C + d.shatterAt, d.shatterMs);
    if (r >= 0 && shatter < 0) {
      const frame = r < 0.34 ? 1 : r < 0.67 ? 2 : 3;
      const squash = frame === 3 ? 1 + 0.06 * (1 - smooth(win(t, C, 80))) : 1;
      paint.put(`cluster${frame}`, "depth", moment.ground, 0, (s * flip) / squash, s * squash, 1, { ground: moment.ground, flyer: d.behind ? -1 : 1 });
    } else if (shatter >= 0 && shatter < 1) {
      const frame = 1 + Math.min(2, Math.floor(shatter * 3));
      paint.put(`shatter${frame}`, "depth", moment.ground, 0, s * flip, s, frame < 3 ? 1 : 1 - smooth((shatter - 0.67) / 0.33), {
        ground: moment.ground,
        flyer: d.behind ? -1 : 1,
      });
    }
  } else {
    // 2-4. The line in the air, on the slant from his head to the flyer (where it was at the swing).
    const from = moment.head;
    const to = moment.aimAir ?? moment.target;
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const span = Math.hypot(dx, dy);
    if (span > 24) {
      const ux = dx / span;
      const uy = dy / span;
      const ang = Math.atan2(dy, dx);
      const near = Math.max(0.7, Math.min(1, span / 150));
      const launch = Math.min(14, span * 0.15);
      const inset = 6;
      for (let i = 0; i < n; i += 1) {
        const f = n === 1 ? 1 : i / (n - 1);
        const born = d.lineStart + f * (C - d.pop - d.lineStart);
        if (t < born) continue;
        const len = lerp(d.first, d.last, f) * k * near;
        const tip = launch + (span - inset - launch) * ((i + 1) / n);
        const baseAlong = Math.max(launch * 0.5, tip - len);
        const lane = (i % 2 === 0 ? 1 : -1) * 3 * k * (0.3 + noise(seed * 13 + i));
        const base = { x: from.x + ux * baseAlong - uy * lane, y: from.y + uy * baseAlong + ux * lane };
        const cell = spikeCell(i);
        const s = (tip - baseAlong) / paint.w(cell);
        const grow = backOut(win(t, born, d.pop));
        const m = melt(i);
        const turn = (noise(seed * 3 + i) - 0.5) * 0.12;
        paint.put(cell, "air", base, ang + turn, s * grow * (1 - 0.85 * m), s * (0.6 + 0.4 * grow), 1 - 0.9 * m);
        if (i >= n - fans) {
          for (const side of [-1, 1]) {
            const g = backOut(win(t, born + 20, d.pop));
            const fs = (len * d.fanScale) / paint.w(cell);
            const q = { x: base.x - uy * side * d.fanGap * k, y: base.y + ux * side * d.fanGap * k };
            // the lower one mirrored, so a curved blade curves away from the line
            paint.put(cell, "air", q, ang + side * tilt, fs * g * (1 - 0.85 * m), fs * (0.6 + 0.4 * g) * (side > 0 ? -1 : 1), 1 - 0.9 * m);
          }
        }
      }
    }
    // 6. The big finish round the flyer.
    const width = d.cluster[level]!;
    const s = width / paint.w("cluster3");
    const spin = d.spin * Math.max(0, t - C) * 0.001 + (noise(seed * 5) - 0.5) * 0.6;
    const shatter = win(t, C + d.shatterAt, d.shatterMs);
    const open = C - d.lead;
    // behind the flyer: sorted just under its body (falling back to the ground under it once it is gone)
    const behindFlyer = d.behind ? { ground: moment.ground, flyer: -1 as const } : {};
    if (t >= open && shatter < 0) {
      const frame = t < open + 30 ? 1 : t < open + 60 ? 2 : 3;
      paint.put(`cluster${frame}`, d.behind ? "depth" : "air", moment.target, spin, s * flip, s, 1, behindFlyer);
    } else if (shatter >= 0 && shatter < 1) {
      const frame = 1 + Math.min(2, Math.floor(shatter * 3));
      const grow = 1 + 0.15 * shatter;
      const fade = frame < 3 ? 1 : 1 - smooth((shatter - 0.67) / 0.33);
      paint.put(`shatter${frame}`, d.behind ? "depth" : "air", moment.target, spin, s * flip * grow, s * grow, fade, behindFlyer);
    }
  }

  // 5. The ground cracks round the spot under the flyer.
  {
    const c1 = win(t, C - 50, 70);
    if (c1 >= 0 && c1 < 1) {
      const s = (d.crack * 0.6 * k) / paint.w("crack1");
      paint.put("crack1", "ground", moment.ground, 0, s * flip, s, smooth(c1 * 3));
    }
    const c2 = win(t, C, end - C);
    if (c2 >= 0 && c2 < 1) {
      const s = ((d.crack * k) / paint.w("crack2")) * (0.75 + 0.25 * smooth(win(t, C, 60)));
      paint.put("crack2", "ground", moment.ground, 0, s * flip, s, smooth(win(t, C, 25)) * (1 - smooth(win(t, end - 170, 170))));
    }
  }

  // The flash on the flyer as the spikes reach it.
  {
    const f = win(t, C - Math.max(15, d.lead - 10), 150);
    if (f >= 0 && f < 1) {
      const s = ((d.flash * k) / paint.w("flash")) * (0.6 + 0.55 * smooth(f * 2.5));
      paint.put("flash", "air", moment.target, (noise(seed * 9) - 0.5) * 0.5, s, s, smooth(f * 7) * (1 - smooth((f - 0.35) / 0.65)), { add: true });
    }
  }

  if (!low) {
    // 7. Chips flung off the shatter.
    const chipStart = C + d.shatterAt;
    const c = win(t, chipStart, 240);
    if (c >= 0 && c < 1) {
      const top = d.kind === "ground" ? moment.target : moment.target;
      for (let i = 0; i < 3; i += 1) {
        const dir = (i - 1) * 0.9 + (noise(seed * 11 + i) - 0.5) * 0.5 - Math.PI / 2;
        const reach = 30 + 14 * noise(seed * 19 + i);
        const q = { x: top.x + Math.cos(dir) * reach * smooth(c * 1.4), y: top.y + Math.sin(dir) * reach * smooth(c * 1.4) + 60 * c * c };
        const s = ((d.chips * 0.62 * k) / paint.w("chips")) * (1 - 0.3 * c);
        paint.put("chips", "air", q, dir + c * 4 * (i % 2 === 0 ? 1 : -1), s, s, 1 - smooth((c - 0.6) / 0.4));
      }
    }
    // 8. Frost: mist rolling off the hit, snow and sparkles drifting down.
    for (const side of [-1, 1]) {
      const m = win(t, C + 30, end - C - 30);
      if (m < 0 || m >= 1) continue;
      const at = d.kind === "ground" ? moment.ground : moment.target;
      const q = { x: at.x + side * (10 + 16 * smooth(m)), y: at.y - (d.kind === "ground" ? 4 + 8 * m : -6 + 6 * m) };
      const s = ((d.mist * k) / paint.w("mist")) * (0.65 + 0.5 * smooth(m));
      // neon r3: Classic's mist +0.15 so it reads through the dust
      const a = (look === "modern" ? 0.75 : 0.8) * smooth(m * 8) * (1 - smooth((m - 0.8) / 0.2));
      paint.put("mist", d.kind === "ground" ? "depth" : "air", q, 0, s * side, s, a, d.kind === "ground" ? { ground: q } : {});
    }
    const sn = win(t, C + 90, end - C - 90);
    if (sn >= 0 && sn < 1) {
      const s = (d.sparkle * k) / paint.w("sparkle");
      paint.put("sparkle", "air", { x: moment.target.x, y: moment.target.y + 18 * sn }, 0, s * flip, s, smooth(sn * 6) * (1 - smooth((sn - 0.8) / 0.2)), {
        add: true,
      });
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
  /** Whether a Krampus who throws shards is in the fight: only then is a sheet loaded. */
  wanted(): boolean;
  readonly classic: boolean;
  readonly low: boolean;
  /** For tests: how a sheet is fetched. */
  readonly load?: (url: string) => Promise<Texture>;
}

interface Live {
  readonly design: SpikeDesign;
  readonly tick: number;
  readonly target: number;
  readonly level: number;
  readonly head: Point;
  readonly feet: Point;
  readonly aimAir: Point;
  readonly aimGround: Point;
  readonly seed: number;
  lastTarget: Point;
  lastGround: Point;
}

interface Sheet {
  texture: Texture | null;
  loading: boolean;
  failed: boolean;
}

export class KrampusSpikesFx {
  private readonly sheets = new Map<SpikeDesign, Sheet>();
  private readonly textures = new Map<string, Texture>();
  private readonly shots: Live[] = [];
  private readonly airRoot = new Container();
  private readonly groundRoot = new Container();
  private readonly airSprites: Sprite[] = [];
  private readonly groundSprites: Sprite[] = [];
  private readonly depthSprites: Sprite[] = [];
  private used = { air: 0, ground: 0, depth: 0 };
  private seed = 1;
  private readonly look: SpikeLook;
  private readonly stop: () => void;

  constructor(private readonly host: SpikesHost) {
    this.look = host.classic ? "classic" : "modern";
    this.airRoot.eventMode = "none";
    this.groundRoot.eventMode = "none";
    // A new pick starts its sheet's load at once, so it is in for his next shot.
    this.stop = onSpikeOption((option) => {
      if (option !== "today" && this.host.wanted()) this.load(option);
    });
  }

  /** The option picked now ("today" = the Glacier Volley, not drawn here). */
  get option(): SpikeOption {
    return spikeOption();
  }

  private load(design: SpikeDesign): Sheet {
    let sheet = this.sheets.get(design);
    if (!sheet) {
      sheet = { texture: null, loading: false, failed: false };
      this.sheets.set(design, sheet);
    }
    if (sheet.texture || sheet.loading || sheet.failed) return sheet;
    sheet.loading = true;
    const entry = sheet;
    const load = this.host.load ?? ((url: string) => Assets.load<Texture>({ src: url, data: { autoGenerateMipmaps: true } }));
    load(artUrl(spikeSheetUrl(design, this.look))).then(
      (texture) => {
        entry.texture = texture;
        entry.loading = false;
      },
      (error: unknown) => {
        entry.failed = true;
        entry.loading = false;
        console.warn(`Krampus spikes ${design} did not load; today's volley is drawn.`, error);
      },
    );
    return sheet;
  }

  /**
   * A swing at a flyer: drawn here when a trial is picked and its sheet is in (true); otherwise false, and the
   * battle draws today's volley (a pick's first shot while its sheet loads).
   */
  shoot(tick: number, caster: number, head: Point, target: number, level: number, to: Point): boolean {
    const option = spikeOption();
    if (option === "today") return false;
    if (!this.load(option).texture) return false;
    const feet = this.host.feet(caster) ?? { x: head.x, y: head.y + 45 };
    const ground = this.host.feet(target) ?? { x: to.x, y: to.y + 100 };
    this.shots.push({
      design: option,
      tick,
      target,
      level,
      head,
      feet,
      aimAir: to,
      aimGround: ground,
      seed: this.seed++,
      lastTarget: to,
      lastGround: ground,
    });
    return true;
  }

  /** Live shots (tests, films). */
  get live(): number {
    return this.shots.length;
  }

  /** Draws every live shot at tick `shown` (the clock the creeps are drawn on). */
  update(shown: number): void {
    const option = spikeOption();
    if (option !== "today" && this.host.wanted()) this.load(option);
    this.used = { air: 0, ground: 0, depth: 0 };
    if (this.shots.length > 0 || this.airSprites.length + this.groundSprites.length + this.depthSprites.length > 0) {
      const air = this.host.air();
      if (this.airRoot.parent !== air || air.children[air.children.length - 1] !== this.airRoot) air.addChild(this.airRoot);
      const ground = this.host.ground();
      if (this.groundRoot.parent !== ground) ground.addChild(this.groundRoot);
    }
    let keep = 0;
    for (const shot of this.shots) {
      const ageMs = (shown - shot.tick) * MS_PER_TICK;
      if (ageMs > spikeLastsMs(shot.design, shot.level)) continue;
      this.shots[keep++] = shot;
      if (ageMs < 0) continue;
      // The flyer is followed until the hit, then the cluster stays planted where it struck.
      if (ageMs <= spikeContactMs(shot.level)) {
        const to = this.host.target(shot.target);
        if (to) shot.lastTarget = to;
        const ground = this.host.feet(shot.target);
        if (ground) shot.lastGround = ground;
      }
      const pieces = spikePieces({
        design: shot.design,
        look: this.look,
        level: shot.level,
        head: shot.head,
        feet: shot.feet,
        target: shot.lastTarget,
        ground: shot.lastGround,
        aimAir: shot.aimAir,
        aimGround: shot.aimGround,
        ageMs,
        seed: shot.seed,
        low: this.host.low,
      });
      for (const p of pieces) this.draw(shot, p);
    }
    this.shots.length = keep;
    for (let i = this.used.air; i < this.airSprites.length; i += 1) this.airSprites[i]!.visible = false;
    for (let i = this.used.ground; i < this.groundSprites.length; i += 1) this.groundSprites[i]!.visible = false;
    for (let i = this.used.depth; i < this.depthSprites.length; i += 1) this.depthSprites[i]!.visible = false;
  }

  private texture(design: SpikeDesign, cell: string): Texture | null {
    const sheet = this.sheets.get(design)?.texture;
    if (!sheet) return null;
    const key = `${design}:${cell}`;
    let texture = this.textures.get(key);
    if (!texture) {
      const c = ATLAS[design]?.[this.look]?.cells[cell];
      if (!c) return null;
      texture = new Texture({ source: sheet.source, frame: new Rectangle(c[0]!, c[1]!, c[2]!, c[3]!) });
      this.textures.set(key, texture);
    }
    return texture;
  }

  private sprite(layer: SpikeLayer): Sprite {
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

  private draw(shot: Live, p: SpikePiece): void {
    const texture = this.texture(shot.design, p.cell);
    if (!texture) return;
    const sprite = this.sprite(p.layer);
    sprite.texture = texture;
    sprite.anchor.set(p.pivotX / texture.frame.width, p.pivotY / texture.frame.height);
    sprite.position.set(p.x, p.y);
    sprite.rotation = p.rotation;
    sprite.scale.set(p.scaleX, p.scaleY);
    sprite.alpha = p.alpha;
    sprite.blendMode = p.add && !this.host.classic ? "add" : "normal";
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
