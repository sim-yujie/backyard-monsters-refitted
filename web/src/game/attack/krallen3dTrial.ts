import { champ3dOn } from "./champ3dSwitch";

/**
 * Krallen in 3D: sheets rendered from a rigged 3D model of each of Krallen's
 * three looks, drawn in place of the painted Modern sheet (`champ3dSwitch.ts`:
 * always, unless the address says `?champ3d=0`; never on the Classic look).
 *
 * Today's layout (owner, 28 Nov 2026): 10 run frames and 6 attack frames, 16
 * headings, in the painting's cells with its anchors, rows, timing and ground
 * shadow, and the same copies (`@4x`, `@2x`, 1x). By original file; no layout
 * changes, so the table row serves both sheets.
 */
export const KRALLEN_3D_SHEETS: Readonly<Record<string, string>> = {
  "monsters/krallen_1_rev_65.png": "monsters/krallen_1_rev_65-3d@4x.png",
  "monsters/krallen_2_rev_65.png": "monsters/krallen_2_rev_65-3d@4x.png",
  "monsters/krallen_3_rev_65.png": "monsters/krallen_3_rev_65-3d@4x.png",
};

/** Krallen's 3D sheet for an original file, unless the address turns the 3D champions off; else undefined. */
export const krallen3dSheet = (file: string, search?: string): string | undefined =>
  champ3dOn(search) ? KRALLEN_3D_SHEETS[file] : undefined;
