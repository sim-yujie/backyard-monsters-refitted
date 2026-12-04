import { champ3dOn } from "./champ3dSwitch";
import type { SheetLayoutOverride } from "./monsterSprites";

/**
 * Drull in 3D: sheets rendered from a rigged 3D model of each of Drull's six
 * levels, drawn in place of the painted Modern sheet (`champ3dSwitch.ts`:
 * always, unless the address says `?champ3d=0`; never on the Classic look).
 *
 * Today's frame counts (owner, 28 Nov 2026): idle, 7 walk frames and 7
 * (levels 1-3) or 8 (levels 4-6) attack frames, in the painting's cells with
 * its anchors, rows and timing. By original file.
 *
 * No side of a sheet passes 8192 px, so the top copy is `@4x` only where that
 * fits: level 4 is packed 15 cells to a row to stay `@4x`, level 5 is `@3x`
 * and level 6 is `@3x` and packed (`DRULL_3D_LAYOUTS`).
 */
export const DRULL_3D_SHEETS: Readonly<Record<string, string>> = {
  "monsters/dragon_1.png": "monsters/dragon_1-3d@4x.png",
  "monsters/dragon_2.png": "monsters/dragon_2-3d@4x.png",
  "monsters/dragon_3.png": "monsters/dragon_3-3d@4x.png",
  "monsters/dragon_4.png": "monsters/dragon_4-3d@4x.png", // packed 15 to a row
  "monsters/dragon_5.png": "monsters/dragon_5-3d@3x.png",
  "monsters/dragon_6.png": "monsters/dragon_6-3d@3x.png", // packed 15 to a row
};

/**
 * The layouts of the trial sheets that differ from the table row, by original
 * file: only the packing of levels 4 and 6 (16 rows of 16 headings laid 15 to
 * a sheet row). Rows, cycles and timing are the table's; Drull names no strike
 * frame, so its attack loops on the clock as today's does.
 */
export const DRULL_3D_LAYOUTS: Readonly<Record<string, SheetLayoutOverride>> = {
  "monsters/dragon_4.png": { columns: 15 },
  "monsters/dragon_6.png": { columns: 15 },
};

/** Drull's 3D sheet for an original file, unless the address turns the 3D champions off; else undefined. */
export const drull3dSheet = (file: string, search?: string): string | undefined =>
  champ3dOn(search) ? DRULL_3D_SHEETS[file] : undefined;

/** Drull's 3D layouts, when the 3D champions are on and this file has one; else undefined. */
export const drull3dLayouts = (file: string): Readonly<Record<string, SheetLayoutOverride>> | undefined =>
  champ3dOn() && DRULL_3D_LAYOUTS[file] ? DRULL_3D_LAYOUTS : undefined;
