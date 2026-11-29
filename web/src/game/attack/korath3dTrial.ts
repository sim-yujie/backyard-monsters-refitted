import { champ3dOn } from "./champ3dSwitch";

/**
 * Korath in 3D: sheets rendered from a rigged 3D model of each of Korath's six
 * levels, drawn in place of the painted Modern sheet (`champ3dSwitch.ts`:
 * always, unless the address says `?champ3d=0`; never on the Classic look).
 *
 * Today's layout only (owner, 28 Nov 2026): the painting's walk, attack and
 * (levels 5 and 6) stomp frames at 16 headings, in its cells with its anchors,
 * timing and ground shadow, and the same copies (`@4x`, `@3x` for level 4,
 * `@2x` packed 20 cells to a row for levels 5 and 6, then the Medium and 1x
 * copies). By original file; no layout changes, so the table row and
 * `REPAINT_LAYOUTS` serve both sheets.
 */
export const KORATH_3D_SHEETS: Readonly<Record<string, string>> = {
  "monsters/korath_1.png": "monsters/korath_1-3d@4x.png",
  "monsters/korath_2.png": "monsters/korath_2-3d@4x.png",
  "monsters/korath_3.png": "monsters/korath_3-3d@4x.png",
  "monsters/korath_4.png": "monsters/korath_4-3d@3x.png",
  "monsters/korath_5.png": "monsters/korath_5-3d@2x.png",
  "monsters/korath_6.png": "monsters/korath_6-3d@2x.png",
};

/** Korath's 3D sheet for an original file, unless the address turns the 3D champions off; else undefined. */
export const korath3dSheet = (file: string, search?: string): string | undefined =>
  champ3dOn(search) ? KORATH_3D_SHEETS[file] : undefined;
