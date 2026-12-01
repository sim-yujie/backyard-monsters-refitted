/**
 * The Lab-ability effect takes for the pilot (owner's grilling, 30 Nov 2026):
 * Fink's "Extra Target(s)" and Bandito's "Whirlwind", three style takes to
 * pick from. Art direction by neon (`art-samples/labfx/prompts.md`),
 * every piece painted by Codex sol, cut into one sheet per take and
 * look by `art-samples/labfx/build_atlas.py`. Code only moves the pieces.
 *
 * A piece is one painted cell thrown by code. Sizes are world px at 100%
 * zoom (the battle's screen px), times are ms at 1x. Drawing only: nothing
 * here reaches the battle.
 */

/** The takes the `?labfx=` switch picks. */
export type LabFxTakeId = "a" | "b" | "c";
export const LAB_FX_TAKES: readonly LabFxTakeId[] = ["a", "b", "c"];

/** A colour ramp's name in a take's palette. */
export type LabFxTint = "main" | "core" | "accent" | "ink" | "solid";

/** One piece of Fink's strike, thrown on each extra target. */
export interface FinkPiece {
  readonly cell: string;
  /** Only in this look (both when absent): additive light is Modern's, Classic lays every piece on as paint. */
  readonly look?: "modern" | "classic";
  /** "normal": a light painting laid on as a tinted solid, not added light (it never blows out to white). */
  readonly blend?: "normal";
  /** Its strength, times the rank's (1 when absent). */
  readonly alpha?: number;
  /** Degrees its aim may wander either way, so repeated strikes never stamp the same. */
  readonly jitter?: number;
  /** Painted in light (white on black): tinted and added. Otherwise a solid painting, drawn as is. */
  readonly light: boolean;
  readonly tint: LabFxTint;
  /** The Lab rank it first shows at; 1 for always. */
  readonly from: 1 | 2 | 3;
  /** Kept on low effects. */
  readonly low: boolean;
  /** Where it starts: on the target, half way from Fink, or at Fink (flying to the target). */
  readonly at: "target" | "mid" | "from";
  /** Width at birth and at death, px; with `span`, shares of the distance Fink-target. */
  readonly size: readonly [number, number];
  /** Sized to the distance Fink-target (a whip or streak between them). */
  readonly span?: boolean;
  /** Height over width. */
  readonly squash?: number;
  readonly delay: number;
  readonly life: number;
  readonly fadeIn?: number;
  /** Share of its life it holds full before fading. */
  readonly hold?: number;
  /** Turned along the line from Fink to the target, plus this many degrees. */
  readonly aim?: number;
  /** Degrees it turns over its life. */
  readonly spin?: number;
  /** Px it flies on away from Fink over its life (a splat thrown off the target). */
  readonly push?: number;
  /** Flies from where it starts to the target over its life. */
  readonly toTarget?: boolean;
  /** Px high the flight arcs. */
  readonly arc?: number;
}

/** One piece of Bandito's whirl, round its feet. */
export interface WhirlPiece {
  readonly cell: string;
  /** Only in this look (both when absent): additive light is Modern's, Classic lays every piece on as paint. */
  readonly look?: "modern" | "classic";
  /** The most other whirls round it it still shows with (always when absent): added light drops out of a crowd first. */
  readonly crowd?: number;
  /** The share of its strength it keeps once two or more other whirls turn round it. */
  readonly thin?: number;
  /** flat: its size at Lab level 1, 2, 3, as shares of `size` (the take's usual growth when absent; at most 1). */
  readonly grow?: readonly [number, number, number];
  /** "normal": a light painting laid on as a tinted solid, not added light (it never blows out to white). */
  readonly blend?: "normal";
  /** Its strength, times the rank's (1 when absent). */
  readonly alpha?: number;
  readonly light: boolean;
  readonly tint: LabFxTint;
  readonly from: 1 | 2 | 3;
  readonly low: boolean;
  /**
   * `flat`: laid in the ground's plane (squashed 2:1 as the yard is), on its
   * feet, turning; its size is a share of the reach's diameter.
   * `fling`: upright, thrown out from the middle toward the rim; size in px.
   */
  readonly plane: "flat" | "fling";
  /** Under the creeps and buildings (flat pieces only). */
  readonly ground?: boolean;
  /** Copies, spread evenly round the circle. */
  readonly copies?: number;
  /** flat: shares of the reach's diameter; fling: px. */
  readonly size: readonly [number, number];
  readonly delay: number;
  readonly life: number;
  readonly fadeIn?: number;
  readonly hold?: number;
  /** Degrees it turns over its life (flat: the whirl's sweep). */
  readonly spin?: number;
  /** flat: circles the feet this share of the reach out, facing along the circle; 0 or none turns in place. */
  readonly orbit?: number;
  /** fling: shares of the reach it starts and ends at, from the middle. */
  readonly radial?: readonly [number, number];
  readonly arc?: number;
}

/** Colour ramps over a piece's life, Modern and Classic. */
export interface LabFxPalette {
  readonly main: readonly number[];
  readonly core: readonly number[];
  readonly accent: readonly number[];
  /** The dark under-paint a light painting is laid on, so it reads on bright ground (`main` when absent). */
  readonly ink?: readonly number[];
  /** The soft tint a struck monster or building flashes (Modern only). */
  readonly hit: number;
}

export interface LabFxTake {
  readonly id: LabFxTakeId;
  readonly name: string;
  /** The sheet's cells, 192 px, `columns` across. */
  readonly cells: readonly string[];
  readonly columns: number;
  /**
   * How far each cell's painting reaches from the cell's middle, as a share
   * of half the cell (the farthest painted pixel, the larger of the two
   * looks; measured on the sheets). A turning piece reaches this far
   * whichever way it faces, so the whirl is sized from it.
   */
  readonly reach: Readonly<Record<string, number>>;
  readonly fink: {
    readonly pieces: readonly FinkPiece[];
    readonly modern: LabFxPalette;
    readonly classic: LabFxPalette;
  };
  readonly bandito: {
    readonly pieces: readonly WhirlPiece[];
    readonly modern: LabFxPalette;
    readonly classic: LabFxPalette;
  };
}

/** Bigger and brighter with rank: Lab level 1, 2, 3. */
export const RANK_SIZE = [1, 1.08, 1.18] as const;
export const RANK_ALPHA = [0.85, 0.95, 1] as const;

/* ── Take A: Razor & Gore ─────────────────────────────────────────────────
 * Serrated light slashes with painted gore: a scythe slash and a claw tear
 * on each of Fink's extra targets, ichor or gore thrown off from level 2;
 * Bandito's twin torn wind blades and a bloody bone-claw rake whirling at
 * his feet, grit and gore slung out from level 2. */
const TAKE_A: LabFxTake = {
  id: "a",
  name: "Razor & Gore",
  cells: ["scythe", "tear", "wind", "sparks", "ichor", "gore", "rake", "grit"],
  columns: 6,
  reach: { scythe: 1.002, tear: 1.223, wind: 0.991, sparks: 0.943, ichor: 1.179, gore: 1.194, rake: 1.095, grit: 1.157 },
  fink: {
    pieces: [
      { cell: "scythe", light: true, tint: "main", blend: "normal", alpha: 0.8, from: 1, low: true, at: "target", size: [40, 56], delay: 0, life: 200, hold: 0.5, aim: 90, spin: 35 },
      { cell: "tear", light: true, tint: "core", from: 1, low: false, at: "target", size: [22, 40], delay: 25, life: 155, hold: 0.35 },
      { cell: "ichor", light: false, tint: "solid", from: 2, low: true, at: "target", size: [26, 36], delay: 20, life: 260, hold: 0.55, push: 14, arc: 6 },
      { cell: "gore", light: false, tint: "solid", from: 3, low: false, at: "target", size: [18, 24], delay: 45, life: 220, hold: 0.5, push: 18, arc: 10, aim: 0 },
    ],
    modern: { main: [0x19d3e8, 0x14a8c0], core: [0xffffff, 0x3af5ec], accent: [0xff6ad5], hit: 0x3af5ec },
    classic: { main: [0x4c9a96, 0x3e807c], core: [0xd8e0dc, 0x5fa8a3], accent: [0xa8648f], hit: 0x5fa8a3 },
  },
  bandito: {
    pieces: [
      { cell: "wind", light: true, tint: "main", blend: "normal", alpha: 0.55, from: 1, low: true, plane: "flat", copies: 2, size: [0.8, 0.92], delay: 0, life: 280, hold: 0.55, spin: 300 },
      { cell: "rake", light: false, tint: "solid", from: 1, low: true, plane: "flat", orbit: 0.36, size: [0.45, 0.55], delay: 35, life: 260, hold: 0.5, spin: 240 },
      { cell: "grit", light: false, tint: "solid", from: 2, low: false, plane: "fling", size: [20, 32], delay: 30, life: 260, hold: 0.4, radial: [0.3, 0.62], arc: 8 },
      { cell: "gore", light: false, tint: "solid", from: 3, low: false, plane: "fling", size: [16, 22], delay: 50, life: 240, hold: 0.4, radial: [0.35, 0.7], arc: 12 },
    ],
    modern: { main: [0x8a1820, 0x6e1118], core: [0xfff4ea, 0xe8dcc4], accent: [0xff3a3a], hit: 0xe83e46 },
    classic: { main: [0x6a2224, 0x59181a], core: [0xd8d2c4], accent: [0xa33d42], hit: 0xa33d42 },
  },
};

/* ── Take B: Vicious Kinetic ──────────────────────────────────────────────
 * Light and kinetic: a barbed whip from Fink to each extra target and a
 * fang-shaped snap on it, needle sparks from level 2 and a second spray at
 * level 3; Bandito's torn wind vortex and two tornado blades, needles flicked
 * out from level 2, more at level 3. One sheet serves both looks.
 *
 * Tuned after the owner picked it (1 Dec 2026): each light painting is laid
 * on as paint, a pale stroke over a dark ink copy of itself (the "ink" ramp),
 * so it reads on bright ground and never adds up to white; Modern alone adds
 * a soft glow on top, faint once two other whirls turn close by and gone from
 * three. Classic is the same paint in dusty colours, at full strength. The
 * strobing glint is gone; Fink's whip is thicker, longer and drawn on top, a
 * teal spray joins the pink needles at level 2; the vortex grows clearly with
 * each level. neon's critique round on the tuned footage (1 Dec) set the
 * colours and sizes. */
const TAKE_B: LabFxTake = {
  id: "b",
  name: "Vicious Kinetic",
  cells: ["whip", "fang", "needles", "glint", "blade", "vortex"],
  columns: 6,
  // Re-measured on the denser cut (1 Dec): its faint fringes now count, about 2% further out.
  reach: { whip: 0.942, fang: 1.076, needles: 0.956, glint: 1.245, blade: 1.143, vortex: 0.952 },
  fink: {
    pieces: [
      // The fang snap on the target, then the needles (from level 2), then the whip on top of them.
      { cell: "fang", light: true, tint: "ink", blend: "normal", alpha: 0.8, from: 1, low: true, at: "target", size: [30, 52], delay: 20, life: 230, hold: 0.4, aim: 0 },
      { cell: "fang", light: true, tint: "core", blend: "normal", alpha: 0.95, from: 1, low: true, at: "target", size: [26, 46], delay: 20, life: 230, hold: 0.4, aim: 0 },
      { cell: "fang", look: "modern", light: true, tint: "main", alpha: 0.4, from: 1, low: false, at: "target", size: [26, 46], delay: 20, life: 180, hold: 0.3, aim: 0 },
      { cell: "needles", light: true, tint: "ink", blend: "normal", alpha: 0.8, from: 2, low: false, at: "target", size: [26, 40], delay: 30, life: 200, hold: 0.35, aim: 0, push: 14 },
      { cell: "needles", light: true, tint: "accent", blend: "normal", alpha: 0.95, from: 2, low: false, at: "target", size: [22, 36], delay: 30, life: 200, hold: 0.35, aim: 0, push: 14 },
      { cell: "needles", light: true, tint: "main", blend: "normal", alpha: 0.85, from: 2, low: false, at: "target", size: [24, 34], delay: 70, life: 180, hold: 0.3, aim: -30, jitter: 20, push: 10 },
      { cell: "needles", light: true, tint: "accent", blend: "normal", alpha: 0.9, from: 3, low: false, at: "target", size: [18, 30], delay: 45, life: 170, hold: 0.3, aim: 35, jitter: 20, push: 10 },
      { cell: "whip", light: true, tint: "ink", blend: "normal", alpha: 0.85, from: 1, low: true, at: "mid", span: true, size: [0.92, 1.06], squash: 0.85, delay: 0, life: 250, fadeIn: 20, hold: 0.44, aim: 0 },
      { cell: "whip", light: true, tint: "core", blend: "normal", alpha: 0.95, from: 1, low: true, at: "mid", span: true, size: [0.85, 1], squash: 0.7, delay: 0, life: 250, fadeIn: 20, hold: 0.44, aim: 0 },
      { cell: "whip", look: "modern", light: true, tint: "main", alpha: 0.45, from: 1, low: false, at: "mid", span: true, size: [0.85, 1], squash: 0.7, delay: 0, life: 190, fadeIn: 20, hold: 0.35, aim: 0 },
    ],
    modern: { main: [0xe9fffb, 0x1cf2d8], core: [0xcffafe, 0x8ff5ea], ink: [0x063c44, 0x0a6670], accent: [0xff8ec4, 0xff77b7], hit: 0x30f0d8 },
    classic: { main: [0xb4e4dc, 0x5ea89e], core: [0xb8ece6, 0x9ee6df], ink: [0x134e4a, 0x1d6660], accent: [0xe07aa0, 0xd95b8a], hit: 0x5da69b },
  },
  bandito: {
    pieces: [
      { cell: "vortex", light: true, tint: "ink", blend: "normal", alpha: 0.75, crowd: 3, grow: [0.74, 0.87, 1], from: 1, low: true, plane: "flat", ground: true, size: [0.62, 0.97], delay: 0, life: 270, hold: 0.55, spin: 240 },
      { cell: "vortex", look: "modern", light: true, tint: "main", alpha: 0.55, crowd: 2, thin: 0.3, grow: [0.74, 0.87, 1], from: 1, low: false, plane: "flat", ground: true, size: [0.6, 0.94], delay: 0, life: 270, hold: 0.55, spin: 240 },
      { cell: "blade", light: true, tint: "ink", blend: "normal", alpha: 0.85, from: 1, low: true, plane: "flat", copies: 2, orbit: 0.3, size: [0.58, 0.68], delay: 0, life: 250, hold: 0.5, spin: 360 },
      { cell: "blade", light: true, tint: "core", blend: "normal", alpha: 0.95, from: 1, low: true, plane: "flat", copies: 2, orbit: 0.3, size: [0.52, 0.62], delay: 0, life: 250, hold: 0.5, spin: 360 },
      { cell: "needles", light: true, tint: "ink", blend: "normal", alpha: 0.85, from: 2, low: false, plane: "fling", size: [27, 37], delay: 25, life: 225, hold: 0.35, radial: [0.25, 0.58] },
      { cell: "needles", light: true, tint: "accent", blend: "normal", alpha: 0.95, from: 2, low: false, plane: "fling", size: [24, 34], delay: 25, life: 225, hold: 0.35, radial: [0.25, 0.58] },
      { cell: "needles", light: true, tint: "accent", blend: "normal", alpha: 0.9, from: 3, low: false, plane: "fling", copies: 2, size: [18, 30], delay: 60, life: 200, hold: 0.3, radial: [0.4, 0.64] },
    ],
    modern: { main: [0xf2dcff, 0xb980ff], core: [0xfdf9ff, 0xe9d5ff], ink: [0x3b1554, 0x5a1c9c], accent: [0xf6c4fd, 0xf0abfc], hit: 0xc459ff },
    classic: { main: [0xc9bcd4, 0x7d5b99], core: [0xe8daf0, 0xdcc6e8], ink: [0x4a1d5c, 0x5e2e72], accent: [0xd69ac8, 0xc77dba], hit: 0x8a5ca8 },
  },
};

/* ── Take C: Savage Sculpted ──────────────────────────────────────────────
 * Chunky painted weapons in the Chest Pound's vein: chitin pincers biting
 * shut on each of Fink's extra targets with a white-hot core, a faceted
 * shard burst from level 2 and a comet darting from Fink at level 3;
 * Bandito's two ivory sabres whirling over a turning vortex, dust and turf
 * kicked out from level 2. */
const TAKE_C: LabFxTake = {
  id: "c",
  name: "Savage Sculpted",
  cells: ["pincers", "starburst", "spike", "sabre", "dust", "rocks", "core", "comet", "swirl"],
  columns: 6,
  reach: { pincers: 0.928, starburst: 1.034, spike: 1.209, sabre: 1.253, dust: 1.122, rocks: 1.078, core: 0.948, comet: 0.886, swirl: 0.94 },
  fink: {
    pieces: [
      { cell: "pincers", light: false, tint: "solid", from: 1, low: true, at: "target", size: [24, 54], delay: 0, life: 220, hold: 0.55, aim: -90, jitter: 50 },
      { cell: "core", light: true, tint: "core", alpha: 0.55, from: 1, low: false, at: "target", size: [20, 32], delay: 25, life: 140, hold: 0.3 },
      { cell: "comet", light: true, tint: "main", from: 2, low: false, at: "from", size: [34, 48], delay: 0, life: 90, hold: 0.6, aim: 0, toTarget: true },
    ],
    modern: { main: [0xc8fff8, 0x22e0d4], core: [0xffffff, 0xff2a6d], accent: [0xff3896], hit: 0x2ee8de },
    classic: { main: [0xb0ccc6, 0x3e7d80], core: [0xe8e2d2, 0x994066], accent: [0x994066], hit: 0x569496 },
  },
  bandito: {
    pieces: [
      { cell: "swirl", light: true, tint: "main", blend: "normal", alpha: 0.48, from: 1, low: true, plane: "flat", ground: true, size: [0.7, 0.77], delay: 0, life: 260, hold: 0.5, spin: 260 },
      { cell: "sabre", light: false, tint: "solid", from: 1, low: true, plane: "flat", copies: 2, orbit: 0.38, size: [0.44, 0.5], delay: 0, life: 260, hold: 0.6, spin: 360 },
      { cell: "dust", light: false, tint: "solid", from: 2, low: false, plane: "fling", size: [22, 34], delay: 30, life: 280, hold: 0.45, radial: [0.3, 0.6], arc: 6 },
      { cell: "rocks", light: false, tint: "solid", from: 3, low: false, plane: "fling", size: [16, 24], delay: 45, life: 250, hold: 0.45, radial: [0.35, 0.68], arc: 12 },
    ],
    modern: { main: [0x7a2028, 0x5c161e], core: [0xffffff], accent: [0xcc1620], hit: 0xe04838 },
    classic: { main: [0x5e2a2c, 0x4a1a1e], core: [0xe0dace], accent: [0x731b1f], hit: 0x9e463d },
  },
};

export const LAB_FX_TAKE_SETS: Readonly<Record<LabFxTakeId, LabFxTake>> = { a: TAKE_A, b: TAKE_B, c: TAKE_C };
