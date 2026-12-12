import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { decodePng, encodePng, type RgbaImage } from "../../utils/png.js";

/**
 * The in-game check's picture (#273, `botChallenge.ts`): "tap every one of
 * these", drawn on the server, so the client gets pixels and nothing else. No
 * monster id, name, position or count leaves the server: a bot has to see the
 * picture to answer (owner, 12 Dec 2026, decision 14).
 *
 * The scene is {@link PICTURE_WIDTH} x {@link PICTURE_HEIGHT} of yard ground:
 * one of the yard's grasses (not a green one under a green target,
 * {@link GREEN_MONSTERS}), with soft patches of sand, rock, crater
 * or another grass laid over it, the whole lightly tinted and grained. On it
 * stand `count` of the target monster and {@link DECOYS_MIN}-{@link DECOYS_MAX}
 * other monsters, {@link LOOKALIKES_MIN} or more of them the monsters closest
 * to the target in colour. Each monster is one frame of its game sheet (one
 * of its walk, idle and attack poses; a target only at the front and
 * three-quarter {@link TARGET_HEADINGS}, a decoy at any of {@link SHEET_HEADINGS},
 * `assets/monsters/<name>-anim@2x.png`) or, now and then, its front painting
 * (`C<n>-150.png`); scaled from {@link SCALE_MIN} to {@link SCALE_MAX} of
 * {@link MONSTER_SIZE}, half of them mirrored, their colour and brightness
 * nudged a little ({@link SCENE_HUE_JITTER}°, {@link SCENE_BRIGHTNESS_JITTER}).
 * Monsters may overlap, but every target keeps at least
 * {@link TARGET_MIN_VISIBLE} of itself in view, lies wholly inside the
 * picture, and stands at least {@link TARGET_SPACING} px from the other
 * targets, so a person can always see and tap each one.
 *
 * The answer is where the targets are: {@link Spot}s, the middle of each
 * target's visible part and how far from it a tap still counts. They stay on
 * the server (`botChallenge.ts` scores the taps against them).
 *
 * The portrait the player matches against ({@link renderPortrait}) is drawn
 * here too, from the front painting, with its own random size, place, mirror,
 * colour, background and grain: no two portraits are the same bytes, so a
 * script cannot learn the target from the file.
 *
 * Everything comes from `random`, so one seed always draws one picture: the
 * check keeps the seed, not the picture. The source art is decoded once and
 * kept (the sheets as the few frames used, not the whole sheet).
 */

export const PICTURE_WIDTH = 480;
export const PICTURE_HEIGHT = 300;
/** A monster's longer side before its scale, in pixels. */
export const MONSTER_SIZE = 64;
/** Each monster is drawn this many times {@link MONSTER_SIZE}, at random in between. */
export const SCALE_MIN = 0.85;
export const SCALE_MAX = 1.2;
export const DECOYS_MIN = 8;
export const DECOYS_MAX = 13;
/** Of the decoys, at least this many are the monsters closest to the target in colour. */
export const LOOKALIKES_MIN = 2;
export const LOOKALIKES_MAX = 4;
/** How many of the nearest monsters in colour count as look-alikes. */
export const LOOKALIKE_POOL = 3;
/** The least of a target left in view, under the monsters drawn after it. */
export const TARGET_MIN_VISIBLE = 0.65;
/** The least distance between two targets' middles, so two taps never fight over one spot. */
export const TARGET_SPACING = 40;
/**
 * The least distance between two targets' spots in the finished picture, so a
 * tap on one never lands on the other's mark (the card takes a mark off when
 * it is tapped again).
 */
export const SPOT_SPACING = 32;
/** A tap counts for a target within this far of its middle: half its visible size plus {@link SPOT_PAD}, in these bounds. */
export const SPOT_RADIUS_MIN = 22;
export const SPOT_RADIUS_MAX = 44;
export const SPOT_PAD = 8;
/** The monsters with art to draw: C1-C15. */
export const SCENE_MONSTERS: readonly string[] = Array.from({ length: 15 }, (_, i) => `C${i + 1}`);
/** The share of monsters drawn from their game sheet; the rest are the front painting. */
export const SHEET_SHARE = 0.8;
/** Headings taken from each sheet for decoys, evenly round the circle. */
export const SHEET_HEADINGS = 10;
/**
 * The headings a target is drawn at, in degrees (0 faces right, 90 faces the
 * player, clockwise): only front and three-quarter views, where the monster
 * still looks like its portrait (owner, 12 Dec 2026: side-on and back views
 * were skipped as "distorted"). Mirroring adds the other side.
 */
export const TARGET_HEADINGS: readonly number[] = [45, 60, 75, 90, 105, 120, 135];
/** The portrait's size, in pixels. */
export const PORTRAIT_SIZE = 112;

/** A pixel counts as part of a monster, for overlap, from this alpha up. */
const SOLID_ALPHA = 96;
const PLACE_TRIES = 120;
const SCENE_TRIES = 40;
/** Brightness either way, as a share, on each monster in the picture: mild (owner, 12 Dec 2026). */
export const SCENE_BRIGHTNESS_JITTER = 0.06;
/** Degrees of hue turn either way, on each monster in the picture: mild (owner, 12 Dec 2026). */
export const SCENE_HUE_JITTER = 4;
/** The portrait's own colour nudge, stronger: it is drawn afresh for every check. */
const PORTRAIT_BRIGHTNESS_JITTER = 0.1;
const PORTRAIT_HUE_JITTER = 10;
/** Grain: each colour channel moves by up to this either way. */
const GRAIN = 5;
/** The yard's plain grasses and the Spooky grasses: one is the ground. */
const GROUNDS = [
  "grass/2172_isograss3_isograss3.png",
  "grass/2173_isograss4_isograss4.png",
  "grass/2174_isograss1_isograss1.png",
  "grass/2175_isograss2_isograss2.png",
  "grass/2176_isograss7_isograss7.png",
  "grass/2177_isograss5_isograss5.png",
  "grass/2178_isograss6_isograss6.png",
  "spooky/2172_isograss3_isograss3.png",
  "spooky/2174_isograss1_isograss1.png",
  "spooky/2176_isograss7_isograss7.png",
];
/**
 * The grounds that are not green grass: the ground under a green monster
 * (the Fink, the Bandito), which would hide in green grass.
 */
const NOT_GREEN = GROUNDS.filter((path) => path.startsWith("spooky/") || path.includes("isograss6"));
/** Monsters too green to find on green grass. */
export const GREEN_MONSTERS: readonly string[] = ["C4", "C7"];

/** Laid over the ground in soft patches. */
const PATCHES = [
  ...GROUNDS,
  "sand/2164_isosand3_isosand3.png",
  "sand/2167_isosand1_isosand1.png",
  "rock/2180_isorock1_isorock1.png",
  "rock/2182_isorock2_isorock2.png",
  "crater/2179_isocrater1_isocrater1.png",
];
const PATCHES_MIN = 1;
const PATCHES_MAX = 4;

/**
 * Each monster's animated game sheet: the file under `monsters/` (its `@2x`
 * copy is read), its 1x cell size, and the rows to take poses from (idle,
 * walk and attack frames; the Teratorn's sheet has flap rows and attack
 * rows). Cell sizes as `web/src/game/attack/monsterSprites.ts`
 * `REPAINT_LAYOUTS` has them.
 */
const SHEETS: Readonly<Record<string, { readonly file: string; readonly cell: readonly [number, number]; readonly rows: readonly number[] }>> = {
  C1: { file: "pokey", cell: [36, 29], rows: [0, 1, 3, 5, 8, 10] },
  C2: { file: "octo", cell: [55, 36], rows: [0, 1, 3, 5, 8, 10] },
  C3: { file: "bolt", cell: [42, 38], rows: [0, 1, 3, 5, 8, 10] },
  C4: { file: "fink", cell: [46, 42], rows: [0, 1, 3, 5, 8, 10] },
  C5: { file: "eyera", cell: [40, 32], rows: [0, 1, 3, 5, 8, 10] },
  C6: { file: "ichi", cell: [47, 38], rows: [0, 1, 3, 5, 8, 10] },
  C7: { file: "bandito", cell: [41, 40], rows: [0, 1, 3, 5, 8, 10] },
  C8: { file: "fang", cell: [46, 42], rows: [0, 1, 3, 5, 8, 10] },
  C9: { file: "brain", cell: [46, 38], rows: [0, 1, 3, 5, 8, 10] },
  C10: { file: "crabatron", cell: [57, 39], rows: [0, 1, 3, 5, 8, 10] },
  C11: { file: "projectx", cell: [68, 47], rows: [0, 1, 3, 5, 8, 10] },
  C12: { file: "dave", cell: [77, 60], rows: [0, 1, 3, 5, 8, 10] },
  C13: { file: "wormzer", cell: [56, 41], rows: [0, 1, 3, 5, 8, 10] },
  C14: { file: "teratorn", cell: [40, 44], rows: [0, 1, 2, 4, 6] },
  C15: { file: "zafreeti", cell: [76, 88], rows: [0, 1, 3, 5, 8, 10] },
};

const ASSETS = fileURLToPath(new URL("../../../public/assets/", import.meta.url));

const cache = new Map<string, RgbaImage>();

/** Decodes a PNG under `public/assets/` once, cropped to its visible pixels when `crop`. */
const art = (path: string, crop: boolean): RgbaImage => {
  const key = `${crop ? "crop:" : ""}${path}`;
  const kept = cache.get(key);
  if (kept) return kept;
  const image = decodePng(readFileSync(`${ASSETS}${path}`));
  const out = crop ? cropToAlpha(image) : image;
  cache.set(key, out);
  return out;
};

/** The part of `image` from (`left`, `top`), `width` by `height`. */
const cut = (image: RgbaImage, left: number, top: number, width: number, height: number): RgbaImage => {
  const w = Math.max(0, Math.min(width, image.width - left));
  const h = Math.max(0, Math.min(height, image.height - top));
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    out.set(image.data.subarray(((top + y) * image.width + left) * 4, ((top + y) * image.width + left + w) * 4), y * w * 4);
  }
  return { width: w, height: h, data: out };
};

/** The image cropped to its pixels with any alpha, or itself when it has none. */
const cropToAlpha = (image: RgbaImage): RgbaImage => {
  const { width, height, data } = image;
  let [left, top, right, bottom] = [width, height, -1, -1];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (data[(y * width + x) * 4 + 3]! < 8) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  }
  if (right < 0) return image;
  return cut(image, left, top, right - left + 1, bottom - top + 1);
};

const painting = (monster: string): RgbaImage => art(`monsters/${monster}-150.png`, true);

const frameCache = new Map<string, readonly RgbaImage[]>();

/**
 * The monster's poses from its game sheet at the given headings (degrees, 0
 * facing right, clockwise), in each of its pose rows, each cut to its visible
 * pixels. The sheet itself is decoded once and dropped; only these frames are
 * kept.
 */
const framesAt = (monster: string, kind: string, columnOf: (columns: number) => readonly number[]): readonly RgbaImage[] => {
  const key = `${kind}:${monster}`;
  const kept = frameCache.get(key);
  if (kept) return kept;
  const sheet = SHEETS[monster];
  if (!sheet) throw new Error(`bot check: no sheet for ${monster}`);
  const image = decodePng(readFileSync(`${ASSETS}monsters/${sheet.file}-anim@2x.png`));
  const [cw, ch] = [sheet.cell[0] * 2, sheet.cell[1] * 2];
  const columns = Math.round(image.width / cw);
  const frames: RgbaImage[] = [];
  for (const row of sheet.rows) {
    if ((row + 1) * ch > image.height) continue;
    for (const column of columnOf(columns)) {
      const frame = cropToAlpha(cut(image, column * cw, row * ch, cw, ch));
      if (frame.width > 4 && frame.height > 4) frames.push(frame);
    }
  }
  frameCache.set(key, frames);
  return frames;
};

/** A decoy's poses: {@link SHEET_HEADINGS} headings evenly round the circle. */
export const sheetFrames = (monster: string): readonly RgbaImage[] =>
  framesAt(monster, "round", (columns) =>
    Array.from({ length: SHEET_HEADINGS }, (_, i) => Math.floor((i * columns) / SHEET_HEADINGS))
  );

/** The sheet column nearest a heading, on a sheet of `columns` headings. */
export const headingColumn = (degrees: number, columns: number): number => Math.round((degrees * columns) / 360) % columns;

/** A target's poses: only the {@link TARGET_HEADINGS}, front and three-quarter views. */
export const targetFrames = (monster: string): readonly RgbaImage[] =>
  framesAt(monster, "front", (columns) => TARGET_HEADINGS.map((degrees) => headingColumn(degrees, columns)));

/** A turn of the hue by `degrees` and a brightness, as one 3x3 colour matrix. */
const colourMatrix = (degrees: number, brightness: number): number[] => {
  const a = (degrees * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  // The standard luminance-preserving hue rotation.
  const m = [
    0.213 + c * 0.787 - s * 0.213, 0.715 - c * 0.715 - s * 0.715, 0.072 - c * 0.072 + s * 0.928,
    0.213 - c * 0.213 + s * 0.143, 0.715 + c * 0.285 + s * 0.14, 0.072 - c * 0.072 - s * 0.283,
    0.213 - c * 0.213 - s * 0.787, 0.715 - c * 0.715 + s * 0.715, 0.072 + c * 0.928 + s * 0.072,
  ];
  return m.map((v) => v * brightness);
};

const clamp255 = (v: number): number => (v < 0 ? 0 : v > 255 ? 255 : v);

/**
 * The art at a new size, each pixel the average of a few samples across the
 * source pixels it covers (alpha-weighted, so edges do not darken), mirrored
 * when `flip`, its colour put through `matrix`.
 */
const resample = (image: RgbaImage, width: number, height: number, flip: boolean, matrix: readonly number[]): RgbaImage => {
  const out = new Uint8Array(width * height * 4);
  const sx = image.width / width;
  const sy = image.height / height;
  const nx = Math.max(1, Math.ceil(sx));
  const ny = Math.max(1, Math.ceil(sy));
  const [m0, m1, m2, m3, m4, m5, m6, m7, m8] = matrix as [number, number, number, number, number, number, number, number, number];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let [r, g, b, a] = [0, 0, 0, 0];
      for (let j = 0; j < ny; j += 1) {
        const v = Math.min(image.height - 1, Math.floor((y + (j + 0.5) / ny) * sy));
        for (let i = 0; i < nx; i += 1) {
          const u = Math.min(image.width - 1, Math.floor((x + (i + 0.5) / nx) * sx));
          const at = (v * image.width + u) * 4;
          const alpha = image.data[at + 3]!;
          r += image.data[at]! * alpha;
          g += image.data[at + 1]! * alpha;
          b += image.data[at + 2]! * alpha;
          a += alpha;
        }
      }
      if (a === 0) continue;
      const to = (y * width + (flip ? width - 1 - x : x)) * 4;
      r /= a;
      g /= a;
      b /= a;
      out[to] = clamp255(m0 * r + m1 * g + m2 * b);
      out[to + 1] = clamp255(m3 * r + m4 * g + m5 * b);
      out[to + 2] = clamp255(m6 * r + m7 * g + m8 * b);
      out[to + 3] = a / (nx * ny);
    }
  }
  return { width, height, data: out };
};

/** One monster in the scene. */
export interface Placed {
  readonly sprite: RgbaImage;
  readonly x: number;
  readonly y: number;
  readonly monster: string;
  readonly target: boolean;
  /** Its solid pixels, as indexes into the picture. */
  readonly solid: Int32Array;
}

/** Where a target is, in picture pixels: a tap within `r` of (`x`, `y`) is on it. */
export interface Spot {
  readonly x: number;
  readonly y: number;
  readonly r: number;
}

/** A sprite's solid pixels as offsets into the picture from its top-left corner. */
const solidOffsets = (sprite: RgbaImage): Int32Array => {
  const out: number[] = [];
  for (let j = 0; j < sprite.height; j += 1) {
    for (let i = 0; i < sprite.width; i += 1) {
      if (sprite.data[(j * sprite.width + i) * 4 + 3]! >= SOLID_ALPHA) out.push(j * PICTURE_WIDTH + i);
    }
  }
  return Int32Array.from(out);
};

/** The middle of a set of picture pixels. */
const middleOf = (pixels: Iterable<number>): { x: number; y: number; n: number } => {
  let [sx, sy, n] = [0, 0, 0];
  for (const pixel of pixels) {
    sx += pixel % PICTURE_WIDTH;
    sy += Math.floor(pixel / PICTURE_WIDTH);
    n += 1;
  }
  return n ? { x: sx / n, y: sy / n, n } : { x: 0, y: 0, n: 0 };
};

/**
 * Places the monsters, in drawing order, so that no target ends up less than
 * {@link TARGET_MIN_VISIBLE} in view and no two targets' middles are nearer
 * than {@link TARGET_SPACING}. Null when the targets will not fit.
 */
const layout = (
  sprites: readonly { sprite: RgbaImage; monster: string; target: boolean }[],
  random: () => number
): Placed[] | null => {
  /** Which placed monster is on top at each pixel; -1 for grass. */
  const top = new Int16Array(PICTURE_WIDTH * PICTURE_HEIGHT).fill(-1);
  const visible: number[] = [];
  const placed: Placed[] = [];
  const middles: { x: number; y: number }[] = [];
  /** Per placed monster, the pixels a candidate would cover. */
  const lost = new Int32Array(sprites.length);
  for (const { sprite, monster, target } of sprites) {
    const offsets = solidOffsets(sprite);
    const own = middleOf(offsets);
    let done = false;
    for (let attempt = 0; attempt < PLACE_TRIES && !done; attempt += 1) {
      const x = Math.floor(random() * (PICTURE_WIDTH - sprite.width + 1));
      const y = Math.floor(random() * (PICTURE_HEIGHT - sprite.height + 1));
      if (target && middles.some((m) => Math.hypot(m.x - (x + own.x), m.y - (y + own.y)) < TARGET_SPACING)) continue;
      const base = y * PICTURE_WIDTH + x;
      lost.fill(0);
      for (const offset of offsets) {
        const under = top[base + offset]!;
        if (under >= 0) lost[under] = lost[under]! + 1;
      }
      let fits = true;
      for (let under = 0; under < placed.length && fits; under += 1) {
        const it = placed[under]!;
        if (it.target && visible[under]! - lost[under]! < TARGET_MIN_VISIBLE * it.solid.length) fits = false;
      }
      if (!fits) continue;
      for (let under = 0; under < placed.length; under += 1) visible[under] = visible[under]! - lost[under]!;
      const index = placed.length;
      const solid = offsets.map((offset) => base + offset);
      for (const pixel of solid) top[pixel] = index;
      placed.push({ sprite, monster, x, y, target, solid });
      visible.push(solid.length);
      if (target) middles.push({ x: x + own.x, y: y + own.y });
      done = true;
    }
    if (!done && target) return null;
  }
  return placed;
};

/**
 * The targets' spots: the middle of the part of each one left in view, and a
 * reach of half its visible size plus {@link SPOT_PAD}, kept between
 * {@link SPOT_RADIUS_MIN} and {@link SPOT_RADIUS_MAX}.
 */
export const spotsOf = (placed: readonly Placed[]): Spot[] => {
  const top = new Int16Array(PICTURE_WIDTH * PICTURE_HEIGHT).fill(-1);
  placed.forEach((monster, index) => {
    for (const pixel of monster.solid) top[pixel] = index;
  });
  const spots: Spot[] = [];
  placed.forEach((monster, index) => {
    if (!monster.target) return;
    const shown = Array.from(monster.solid).filter((pixel) => top[pixel] === index);
    const middle = middleOf(shown);
    let [left, right, upper, lower] = [PICTURE_WIDTH, 0, PICTURE_HEIGHT, 0];
    for (const pixel of shown) {
      const px = pixel % PICTURE_WIDTH;
      const py = Math.floor(pixel / PICTURE_WIDTH);
      left = Math.min(left, px);
      right = Math.max(right, px);
      upper = Math.min(upper, py);
      lower = Math.max(lower, py);
    }
    const size = Math.max(right - left + 1, lower - upper + 1);
    spots.push({
      x: Math.round(middle.x),
      y: Math.round(middle.y),
      r: Math.round(Math.min(SPOT_RADIUS_MAX, Math.max(SPOT_RADIUS_MIN, size / 2 + SPOT_PAD))),
    });
  });
  return spots;
};

/** The least distance between two spots; Infinity for fewer than two. */
export const spotGap = (spots: readonly Spot[]): number => {
  let gap = Infinity;
  for (let i = 0; i < spots.length; i += 1) {
    for (let j = i + 1; j < spots.length; j += 1) gap = Math.min(gap, Math.hypot(spots[i]!.x - spots[j]!.x, spots[i]!.y - spots[j]!.y));
  }
  return gap;
};

/** Tiles one image over a `width` x `height` field from a random offset. */
const tileAt = (tile: RgbaImage, x: number, y: number, ox: number, oy: number): number =>
  (((y + oy) % tile.height) * tile.width + ((x + ox) % tile.width)) * 4;

/**
 * The ground: one grass tiled from a random offset, with a few soft-edged
 * patches of another ground laid over it.
 */
const ground = (random: () => number, target: string): Uint8Array => {
  const out = new Uint8Array(PICTURE_WIDTH * PICTURE_HEIGHT * 4);
  const grounds = GREEN_MONSTERS.includes(target) ? NOT_GREEN : GROUNDS;
  const base = art(`yardbg/${grounds[Math.floor(random() * grounds.length)]}`, false);
  const [ox, oy] = [Math.floor(random() * base.width), Math.floor(random() * base.height)];
  for (let y = 0; y < PICTURE_HEIGHT; y += 1) {
    for (let x = 0; x < PICTURE_WIDTH; x += 1) {
      const from = tileAt(base, x, y, ox, oy);
      const to = (y * PICTURE_WIDTH + x) * 4;
      out[to] = base.data[from]!;
      out[to + 1] = base.data[from + 1]!;
      out[to + 2] = base.data[from + 2]!;
      out[to + 3] = 255;
    }
  }
  const patches = PATCHES_MIN + Math.floor(random() * (PATCHES_MAX - PATCHES_MIN + 1));
  for (let p = 0; p < patches; p += 1) {
    const tile = art(`yardbg/${PATCHES[Math.floor(random() * PATCHES.length)]}`, false);
    const [px, py] = [Math.floor(random() * tile.width), Math.floor(random() * tile.height)];
    const cx = random() * PICTURE_WIDTH;
    const cy = random() * PICTURE_HEIGHT;
    const rx = 50 + random() * 130;
    const ry = rx * (0.35 + random() * 0.35);
    const strength = 0.55 + random() * 0.45;
    for (let y = Math.max(0, Math.floor(cy - ry)); y < Math.min(PICTURE_HEIGHT, Math.ceil(cy + ry)); y += 1) {
      for (let x = Math.max(0, Math.floor(cx - rx)); x < Math.min(PICTURE_WIDTH, Math.ceil(cx + rx)); x += 1) {
        const d = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2;
        if (d >= 1) continue;
        // Full in the middle, fading out over the outer third.
        const k = strength * Math.min(1, (1 - d) * 3);
        const from = tileAt(tile, x, y, px, py);
        const to = (y * PICTURE_WIDTH + x) * 4;
        for (let c = 0; c < 3; c += 1) out[to + c] = out[to + c]! * (1 - k) + tile.data[from + c]! * k;
      }
    }
  }
  // A light tint over the whole ground.
  const tint = [1 + (random() - 0.5) * 0.16, 1 + (random() - 0.5) * 0.16, 1 + (random() - 0.5) * 0.16];
  for (let i = 0; i < out.length; i += 4) {
    out[i] = clamp255(out[i]! * tint[0]!);
    out[i + 1] = clamp255(out[i + 1]! * tint[1]!);
    out[i + 2] = clamp255(out[i + 2]! * tint[2]!);
  }
  return out;
};

/** A soft shadow under a painting's feet, as the sheets have painted in. */
const shadow = (picture: Uint8Array, { sprite, x, y }: Placed): void => {
  const cx = x + sprite.width / 2;
  const cy = y + sprite.height * 0.92;
  const rx = sprite.width * 0.38;
  const ry = Math.max(3, sprite.height * 0.1);
  for (let py = Math.floor(cy - ry); py <= Math.ceil(cy + ry); py += 1) {
    for (let px = Math.floor(cx - rx); px <= Math.ceil(cx + rx); px += 1) {
      if (px < 0 || py < 0 || px >= PICTURE_WIDTH || py >= PICTURE_HEIGHT) continue;
      const d = ((px - cx) / rx) ** 2 + ((py - cy) / ry) ** 2;
      if (d >= 1) continue;
      const dark = 1 - 0.3 * (1 - d);
      const at = (py * PICTURE_WIDTH + px) * 4;
      picture[at] = picture[at]! * dark;
      picture[at + 1] = picture[at + 1]! * dark;
      picture[at + 2] = picture[at + 2]! * dark;
    }
  }
};

const draw = (picture: Uint8Array, width: number, { sprite, x, y }: { sprite: RgbaImage; x: number; y: number }): void => {
  for (let j = 0; j < sprite.height; j += 1) {
    for (let i = 0; i < sprite.width; i += 1) {
      const from = (j * sprite.width + i) * 4;
      const alpha = sprite.data[from + 3]! / 255;
      if (alpha === 0) continue;
      const to = ((y + j) * width + x + i) * 4;
      for (let c = 0; c < 3; c += 1) picture[to + c] = picture[to + c]! * (1 - alpha) + sprite.data[from + c]! * alpha;
    }
  }
};

/** Grain over the whole picture: each channel moved by up to {@link GRAIN}. */
const grain = (picture: Uint8Array, random: () => number): void => {
  for (let i = 0; i < picture.length; i += 4) {
    const n = (random() - 0.5) * 2 * GRAIN;
    picture[i] = clamp255(picture[i]! + n);
    picture[i + 1] = clamp255(picture[i + 1]! + n);
    picture[i + 2] = clamp255(picture[i + 2]! + n);
  }
};

const shuffle = <T>(items: T[], random: () => number): T[] => {
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [items[i], items[j]] = [items[j]!, items[i]!];
  }
  return items;
};

const pick = <T>(items: readonly T[], random: () => number): T => items[Math.floor(random() * items.length)]!;

/** A random colour nudge: hue turned up to `hue` degrees either way, brightness up to `brightness` either way. */
const nudge = (random: () => number, hue: number, brightness: number): number[] =>
  colourMatrix((random() - 0.5) * 2 * hue, 1 - brightness + random() * 2 * brightness);

/**
 * One monster: a sheet pose or its painting, sized, mirrored and coloured at
 * random. A target is drawn only facing the player ({@link targetFrames}); a
 * decoy at any heading. Size and colour vary the same for both, so neither
 * tells a target from a decoy.
 */
const instance = (monster: string, random: () => number, target: boolean): { sprite: RgbaImage; painted: boolean } => {
  const painted = random() >= SHEET_SHARE;
  const source = painted ? painting(monster) : pick(target ? targetFrames(monster) : sheetFrames(monster), random);
  const scale = (MONSTER_SIZE * (SCALE_MIN + random() * (SCALE_MAX - SCALE_MIN))) / Math.max(source.width, source.height);
  const sprite = resample(
    source,
    Math.max(1, Math.round(source.width * scale)),
    Math.max(1, Math.round(source.height * scale)),
    random() < 0.5,
    nudge(random, SCENE_HUE_JITTER, SCENE_BRIGHTNESS_JITTER)
  );
  return { sprite, painted };
};

const meanColours = new Map<string, readonly [number, number, number]>();

/** A monster's average colour, over the solid pixels of its painting. */
const meanColour = (monster: string): readonly [number, number, number] => {
  const kept = meanColours.get(monster);
  if (kept) return kept;
  const { data } = painting(monster);
  let [r, g, b, n] = [0, 0, 0, 0];
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3]! < SOLID_ALPHA) continue;
    r += data[i]!;
    g += data[i + 1]!;
    b += data[i + 2]!;
    n += 1;
  }
  const out = [r / Math.max(1, n), g / Math.max(1, n), b / Math.max(1, n)] as const;
  meanColours.set(monster, out);
  return out;
};

/** The {@link LOOKALIKE_POOL} other scene monsters nearest the target in colour. */
export const lookalikes = (target: string): string[] => {
  const [r, g, b] = meanColour(target);
  return SCENE_MONSTERS.filter((monster) => monster !== target)
    .map((monster) => {
      const [r2, g2, b2] = meanColour(monster);
      return { monster, d: (r - r2) ** 2 + (g - g2) ** 2 + (b - b2) ** 2 };
    })
    .sort((a, b) => a.d - b.d)
    .slice(0, LOOKALIKE_POOL)
    .map(({ monster }) => monster);
};

/**
 * Places a check's monsters: `count` of `target` and the decoys, in drawing
 * order. Exported for the tests, which hold every target to the rules.
 */
export const layoutScene = (target: string, count: number, random: () => number): Placed[] => {
  const others = SCENE_MONSTERS.filter((monster) => monster !== target);
  const near = lookalikes(target);
  for (let attempt = 0; attempt < SCENE_TRIES; attempt += 1) {
    const decoys = DECOYS_MIN + Math.floor(random() * (DECOYS_MAX - DECOYS_MIN + 1));
    const alike = LOOKALIKES_MIN + Math.floor(random() * (LOOKALIKES_MAX - LOOKALIKES_MIN + 1));
    const sprites = shuffle(
      [
        ...Array.from({ length: count }, () => ({ sprite: instance(target, random, true).sprite, monster: target, target: true })),
        ...Array.from({ length: decoys }, (_, i) => {
          const monster = pick(i < alike ? near : others, random);
          return { sprite: instance(monster, random, false).sprite, monster, target: false };
        }),
      ],
      random
    );
    const placed = layout(sprites, random);
    // What is left in view moves a target's middle a little: the final spots must still stand apart.
    if (placed !== null && spotGap(spotsOf(placed)) >= SPOT_SPACING) return placed;
  }
  throw new Error(`bot check: ${count} of ${target} would not fit in the picture`);
};

/** A drawn check: the picture as an opaque PNG, and where its targets are. */
export interface DrawnPicture {
  readonly png: Buffer;
  readonly spots: Spot[];
}

/**
 * Draws a check's picture: `count` of `target` among other monsters.
 *
 * @param random - Numbers in [0, 1); a seeded generator, so a seed always gives the same picture.
 */
export const renderPicture = (target: string, count: number, random: () => number): DrawnPicture => {
  const placed = layoutScene(target, count, random);
  const picture = ground(random, target);
  for (const monster of placed) {
    // The sheets carry their own painted shadow; the front paintings get one.
    if (monster.sprite.height > 0 && monster.solid.length && !SHEETS[monster.monster]) shadow(picture, monster);
    draw(picture, PICTURE_WIDTH, monster);
  }
  grain(picture, random);
  return { png: encodePng({ width: PICTURE_WIDTH, height: PICTURE_HEIGHT, data: picture }), spots: spotsOf(placed) };
};

/**
 * The portrait to match: the target's front painting on a patch of ground,
 * at a random size and place, maybe mirrored, its colour nudged, with a soft
 * light behind it and grain over all. Every call gives different bytes.
 *
 * @param random - Numbers in [0, 1); unseeded in play, so no two are alike.
 */
export const renderPortrait = (target: string, random: () => number): Buffer => {
  const size = PORTRAIT_SIZE;
  const out = new Uint8Array(size * size * 4);
  const tile = art(`yardbg/${pick(GROUNDS, random)}`, false);
  const [ox, oy] = [Math.floor(random() * tile.width), Math.floor(random() * tile.height)];
  const dim = 0.55 + random() * 0.2;
  const lx = size * (0.4 + random() * 0.2);
  const ly = size * (0.35 + random() * 0.2);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const from = tileAt(tile, x, y, ox, oy);
      const to = (y * size + x) * 4;
      // A soft pool of light behind the monster.
      const light = dim + 0.45 * Math.max(0, 1 - Math.hypot(x - lx, y - ly) / (size * 0.6));
      out[to] = clamp255(tile.data[from]! * light);
      out[to + 1] = clamp255(tile.data[from + 1]! * light);
      out[to + 2] = clamp255(tile.data[from + 2]! * light);
      out[to + 3] = 255;
    }
  }
  const source = painting(target);
  const scale = (size * (0.74 + random() * 0.18)) / Math.max(source.width, source.height);
  const sprite = resample(
    source,
    Math.max(1, Math.round(source.width * scale)),
    Math.max(1, Math.round(source.height * scale)),
    random() < 0.5,
    nudge(random, PORTRAIT_HUE_JITTER, PORTRAIT_BRIGHTNESS_JITTER)
  );
  const x = Math.floor(random() * (size - sprite.width + 1));
  const y = Math.floor(random() * (size - sprite.height + 1));
  draw(out, size, { sprite, x, y });
  for (let i = 0; i < out.length; i += 4) {
    const n = (random() - 0.5) * 2 * GRAIN;
    out[i] = clamp255(out[i]! + n);
    out[i + 1] = clamp255(out[i + 1]! + n);
    out[i + 2] = clamp255(out[i + 2]! + n);
  }
  return encodePng({ width: size, height: size, data: out });
};
