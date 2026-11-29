import { champ3dOn } from "./champ3dSwitch";
import type { SheetLayoutOverride } from "./monsterSprites";

/**
 * Fomor in 3D: sheets rendered from rigged 3D models, by original file, drawn
 * in place of the painted Modern sheet (`champ3dSwitch.ts`: always, unless the
 * address says `?champ3d=0`; never on the Classic look). All six levels keep
 * the painting's cells, anchor, timing and copies (`@4x`, `@2x`, 1x), and its
 * rows first: the standing row, then the walk (levels 1-2) or the wing beat
 * (levels 3-6). After them comes an attack row of the same length, which the
 * painted sheets do not have (`FOMOR_3D_LAYOUTS`).
 */
export const FOMOR_3D_SHEETS: Readonly<Record<string, string>> = {
  "monsters/fly_1.png": "monsters/fly_1-3d@4x.png", // 15 rows
  "monsters/fly_2.png": "monsters/fly_2-3d@4x.png", // 17 rows
  "monsters/fly_3.png": "monsters/fly_3-3d@4x.png", // 13 rows
  "monsters/fly_4.png": "monsters/fly_4-3d@4x.png", // 13 rows
  "monsters/fly_5.png": "monsters/fly_5-3d@4x.png", // 13 rows
  "monsters/fly_6.png": "monsters/fly_6-3d@4x.png", // 13 rows
};

/** One level's layout: the painting's rows, then an attack cycle as long as the walk at the same 8 ticks a frame. */
const fomorRows = (walk: number): SheetLayoutOverride => ({
  rows: 1 + 2 * walk,
  animations: {
    idle: { first: 0, count: 1, ticksPerFrame: 8 },
    walk: { first: 1, count: walk, ticksPerFrame: 8 },
    attack: { first: 1 + walk, count: walk, ticksPerFrame: 8 },
  },
});

/**
 * The layout of the Fomor 3D sheets, by original file. A painted attacking
 * Fomor keeps playing its walk or wing beat (the painted sheets have no attack
 * row, `FALLBACK`); the 3D sheets add one: a lunging bite on the ground
 * (levels 1-2), a coil back and forward lunge in the air (levels 3-6). It names no
 * strike frame, so it loops on the animation clock exactly as the wing beat
 * does and a flying Fomor never drops to its standing row between shots.
 */
export const FOMOR_3D_LAYOUTS: Readonly<Record<string, SheetLayoutOverride>> = {
  "monsters/fly_1.png": fomorRows(7),
  "monsters/fly_2.png": fomorRows(8),
  "monsters/fly_3.png": fomorRows(6),
  "monsters/fly_4.png": fomorRows(6),
  "monsters/fly_5.png": fomorRows(6),
  "monsters/fly_6.png": fomorRows(6),
};

/** Fomor's 3D sheet for an original file, unless the address turns the 3D champions off; else undefined. */
export const fomor3dSheet = (file: string, search?: string): string | undefined =>
  champ3dOn(search) ? FOMOR_3D_SHEETS[file] : undefined;

/** Fomor's 3D layouts, when the 3D champions are on and this file has one; else undefined. */
export const fomor3dLayouts = (file: string): Readonly<Record<string, SheetLayoutOverride>> | undefined =>
  champ3dOn() && FOMOR_3D_LAYOUTS[file] ? FOMOR_3D_LAYOUTS : undefined;
