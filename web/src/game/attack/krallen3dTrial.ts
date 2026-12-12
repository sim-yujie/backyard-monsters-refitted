import { classicLook } from "@/game/classicLook";
import { champ3dOn } from "./champ3dSwitch";
import type { MonsterSheet } from "./monsterSpriteData";

/**
 * Krallen in 3D: sheets rendered from a rigged 3D model, drawn in place of the
 * painted Modern sheet (`champ3dSwitch.ts`: always, unless the address says
 * `?champ3d=0`; never on the Classic look).
 *
 * **One sheet per champion level, not per Flash look** (owner, 2026-12-07, desk
 * card `krallen-walk-all`). Flash drew Krallen from three sheets shared between
 * her five levels ({@link krallenLook}: 1-2, 3-4, 5), and until now the 3D
 * sheets copied that. The rebuilt big-cat walk is rendered at all five levels,
 * so the Modern look now has its own sheet for each: `monsters/krallen_<level>-3d.png`
 * with the Quality copies `@4x` and `@2x`, named by LEVEL like every other 3D
 * champion (`ape_<n>-3d`, `dragon_<n>-3d`, `korath_<n>-3d`). The old look-named
 * `krallen_<look>_rev_65-3d` sheets are gone with them.
 *
 * Each level is its own size, so each carries its own cell, anchor and sheet
 * size rather than borrowing the painting's; these rows are the whole truth
 * about the 3D sheets and no `SheetLayoutOverride` applies to them.
 *
 * Layout, every level: 16 headings across (`directionOffset: 45`, the same
 * column order as the Flash sheets, checked heading by heading) and 16 rows
 * down. Rows 0-9 are the walk, which is also the idle; rows 10-15 the attack.
 * Transparent RGBA. The render left the ground out, so the soft contact shadow
 * every other champion's sheets carry is painted into all three copies of each
 * level by `web/tools/add-champ-ground-shadow.py`, which is why `shadow` below
 * is null: the sheet already holds it, and the engine's own shadow is for
 * flyers.
 *
 * The walk's `ticksPerFrame` rises with the level (4, 5, 5, 6, 6) and is not a
 * style choice: the engine moves Krallen a fixed `G5.props.speed / 4` px a tick
 * at 80 ticks/s, while a bigger level's stride covers more screen pixels, so a
 * single rate would slide her paws over the ground. The attack stays at 8 ticks
 * a frame at every level, as it was.
 *
 * The Classic look is untouched: it keeps the three Flash sheets
 * (`krallen_<look>_rev_65.png`) through {@link krallenLook} and the generated
 * `G5_1`-`G5_3` rows, and `?champ3d=0` still draws the three paintings.
 */

/** Rows in a 3D Krallen sheet: 10 walk, 6 attack. */
export const KRALLEN_3D_ROWS = 16;

/** Headings across a 3D Krallen sheet, as on the Flash sheets. */
const KRALLEN_3D_DIRECTIONS = 16;

/** Krallen's levels (`combatStatsData.ts`, `G5`). */
export const KRALLEN_3D_LEVELS = [1, 2, 3, 4, 5] as const;

const krallen3d = (
  level: number,
  frameWidth: number,
  frameHeight: number,
  anchorX: number,
  anchorY: number,
  walkTicksPerFrame: number,
): MonsterSheet => ({
  key: `G5_3D_${level}`,
  family: "G5",
  file: `monsters/krallen_${level}-3d.png`,
  width: frameWidth * KRALLEN_3D_DIRECTIONS,
  height: frameHeight * KRALLEN_3D_ROWS,
  frameWidth,
  frameHeight,
  columns: KRALLEN_3D_DIRECTIONS,
  rows: KRALLEN_3D_ROWS,
  anchorX,
  anchorY,
  directions: KRALLEN_3D_DIRECTIONS,
  directionOffset: 45,
  animations: {
    idle: { first: 0, count: 10, ticksPerFrame: walkTicksPerFrame },
    walk: { first: 0, count: 10, ticksPerFrame: walkTicksPerFrame },
    attack: { first: 10, count: 6, ticksPerFrame: 8 },
  },
  movement: "ground",
  shadow: null,
  skins: [],
});

/** Krallen's 3D sheet rows, by her level 1-5. */
export const KRALLEN_3D_SPRITES: Readonly<Record<number, MonsterSheet>> = {
  //        level  cell       anchor    walk
  1: krallen3d(1, 92, 70, 46, 48, 4),
  2: krallen3d(2, 108, 84, 54, 60, 5),
  3: krallen3d(3, 116, 94, 58, 66, 5),
  4: krallen3d(4, 134, 108, 67, 77, 6),
  5: krallen3d(5, 164, 126, 82, 93, 6),
};

/**
 * The copy each level's 3D sheet is rendered at, keyed by the row's `file`,
 * which is that sheet's own 1x (Low) copy. Written out in full: `sheet_copies.py`
 * reads these paths out of this file to write `sheetVersions.ts`.
 */
export const KRALLEN_3D_SHEETS: Readonly<Record<string, string>> = {
  "monsters/krallen_1-3d.png": "monsters/krallen_1-3d@4x.png", // 92 x 70 cells
  "monsters/krallen_2-3d.png": "monsters/krallen_2-3d@4x.png", // 108 x 84 cells
  "monsters/krallen_3-3d.png": "monsters/krallen_3-3d@4x.png", // 116 x 94 cells
  "monsters/krallen_4-3d.png": "monsters/krallen_4-3d@4x.png", // 134 x 108 cells
  "monsters/krallen_5-3d.png": "monsters/krallen_5-3d@4x.png", // 164 x 126 cells
};

/** Krallen's 3D sheet for one of its own files, unless the address turns the 3D champions off; else undefined. */
export const krallen3dSheet = (file: string, search?: string): string | undefined =>
  champ3dOn(search) ? KRALLEN_3D_SHEETS[file] : undefined;

/**
 * Krallen's 3D row for a level, clamped to 1-5: the Modern look's sheet for her,
 * drawn in place of all three paintings. Undefined on the Classic look and with
 * `?champ3d=0`, where `spriteFor` falls back to the Flash looks as before.
 */
export const krallen3dSprite = (level: number, search?: string): MonsterSheet | undefined => {
  if (classicLook() || !champ3dOn(search)) return undefined;
  const clamped = Math.min(Math.max(1, Math.floor(level)), KRALLEN_3D_LEVELS.length);
  return KRALLEN_3D_SPRITES[clamped];
};
