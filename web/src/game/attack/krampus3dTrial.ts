import { champ3dOn } from "./champ3dSwitch";
import { KRAMPUS_SPRITES, KRAMPUS_STRIKE_FRAME } from "./krampusSprites";
import type { SheetLayoutOverride } from "./monsterSprites";

/**
 * Krampus in 3D: sheets rendered from neon's rebuilt no-tongue 3D model of
 * each of Krampus's six levels (owner approved 5 Dec 2026, live for every
 * player 9 Dec 2026), drawn in place of the painted Modern sheet
 * (`champ3dSwitch.ts`: always, unless the address says `?champ3d=0`; never on
 * the Classic look). At 2x with `@1.5x` and 1x Quality copies.
 *
 * Grid layout: keeps every level's exact cell size, anchor, 8 headings, and
 * rows 0-23 (`0` stand, `1-4` walk, `5-14` attack with the blow on frame 5,
 * `15-23` stomp with the slam on frame 6), and appends an 8-frame living
 * breathing idle loop on rows 24-31 (`ticksPerFrame: 24`, 2.4 s at
 * 80 ticks/s). By original file.
 */
export const KRAMPUS_3D_SHEETS: Readonly<Record<string, string>> = {
  "monsters/krampus_1.png": "monsters/krampus_1-neon@2x.png",
  "monsters/krampus_2.png": "monsters/krampus_2-neon@2x.png",
  "monsters/krampus_3.png": "monsters/krampus_3-neon@2x.png",
  "monsters/krampus_4.png": "monsters/krampus_4-neon@2x.png",
  "monsters/krampus_5.png": "monsters/krampus_5-neon@2x.png",
  "monsters/krampus_6.png": "monsters/krampus_6-neon@2x.png",
};

/** Total rows in each 3D Krampus sheet: 24 standard rows + 8 animated idle rows. */
export const KRAMPUS_3D_ROWS = 32;

/** 8-frame living breathing idle cycle on rows 24..31 (2.4 s @ 80 ticks/s). */
export const KRAMPUS_3D_IDLE = { first: 24, count: 8, ticksPerFrame: 24 } as const;

/** The 3D sheets' layout: the painting's cells, anchors and battle timing, plus the 8-frame living idle loop. */
export const KRAMPUS_3D_LAYOUTS: Readonly<Record<string, SheetLayoutOverride>> = Object.fromEntries(
  Object.values(KRAMPUS_SPRITES).map((sheet) => [
    sheet.file,
    {
      rows: KRAMPUS_3D_ROWS,
      strikeFrame: KRAMPUS_STRIKE_FRAME,
      animations: {
        ...sheet.animations,
        idle: KRAMPUS_3D_IDLE,
      },
    },
  ]),
);

/** Krampus's 3D sheet for an original file, unless the address turns the 3D champions off; else undefined. */
export const krampus3dSheet = (file: string, search?: string): string | undefined =>
  champ3dOn(search) ? KRAMPUS_3D_SHEETS[file] : undefined;

/** Krampus's 3D layouts, when the 3D champions are on and this file is Krampus; else undefined. */
export const krampus3dLayouts = (file: string): Readonly<Record<string, SheetLayoutOverride>> | undefined =>
  champ3dOn() && KRAMPUS_3D_LAYOUTS[file] ? KRAMPUS_3D_LAYOUTS : undefined;
