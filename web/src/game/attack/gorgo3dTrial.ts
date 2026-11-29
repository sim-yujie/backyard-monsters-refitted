import { champ3dOn } from "./champ3dSwitch";

/**
 * Gorgo in 3D: sheets rendered from a rigged 3D model of each of Gorgo's six
 * levels, drawn in place of the painted Modern sheet (`champ3dSwitch.ts`:
 * always, unless the address says `?champ3d=0`; never on the Classic look).
 *
 * The painting's layout (owner, 28 Nov 2026): idle, 7 walk frames and 7
 * (levels 1-3) or 8 (levels 4-6) attack frames at 16 headings, in its cells
 * with its anchors, rows and timing, and the same copies (`@4x`, `@2x`, 1x).
 * By original file; no layout changes, so the table row serves both sheets.
 */
export const GORGO_3D_SHEETS: Readonly<Record<string, string>> = {
  "monsters/ape_1.png": "monsters/ape_1-3d@4x.png", // 15 rows
  "monsters/ape_2.png": "monsters/ape_2-3d@4x.png", // 15 rows
  "monsters/ape_3.png": "monsters/ape_3-3d@4x.png", // 15 rows
  "monsters/ape_4.png": "monsters/ape_4-3d@4x.png", // 16 rows
  "monsters/ape_5.png": "monsters/ape_5-3d@4x.png", // 16 rows
  "monsters/ape_6.png": "monsters/ape_6-3d@4x.png", // 16 rows
};

/** Gorgo's 3D sheet for an original file, unless the address turns the 3D champions off; else undefined. */
export const gorgo3dSheet = (file: string, search?: string): string | undefined =>
  champ3dOn(search) ? GORGO_3D_SHEETS[file] : undefined;
