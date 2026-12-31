/**
 * Gobbard's battle sheets (IC9, beta 12: the first new Inferno monster,
 * The Cinder Pit's floor 20 reward). Hand-written: Gobbard has no Flash
 * original, so it is not in the generated `monsterSpriteData.ts`. Rendered
 * from the 3D model on `art/gobbard-3d` (`art3d/gobbard/WIRING.md`,
 * `sheets/game/gobbard-game-layout.json`).
 *
 * The layout is the painted Inferno sheets' (Grokus, Sabnox, King Wormzer)
 * plus eight rows of animated idle: 64 x 56 cells at 1x, anchor (28, 37) on
 * the ground under the body, 30 columns, 20 rows. Thirty headings,
 * `directionOffset` 0: column `c` faces screen angle `12 * c` degrees (0
 * right, 7-8 toward the viewer, 15 left, 22-23 away). Row 0 stands, rows 1-6
 * walk, 7-11 attack (the blob leaves the open mouth on attack frame
 * {@link GOBBARD_STRIKE_FRAME}, row 9; the rows are the body only, the game
 * draws the blob, `creepFx.ts` "gobbard"), rows 12-19 an animated idle (pouch
 * pulse, gulp, blink). A soft ground shadow is baked in, so `shadow` is null.
 *
 * `file` is the Classic look's 1x sheet (the same model in the Flash look,
 * same layout); the Modern look draws `gobbard-anim@4x.png` through
 * `REPAINTED_SHEETS` (Quality copies `@2x` and 1x) with
 * {@link GOBBARD_LAYOUTS}, which play the attack once per blob.
 */

import type { MonsterSheet } from "./monsterSpriteData";
import type { SheetLayoutOverride } from "./monsterSprites";

/** Gobbard's roster id (`combat/rules/stats.ts` `GOBBARD_ID`). */
export const GOBBARD_SPRITE_ID = "IC9";

/** The attack frame the blob leaves the mouth on (row 9). */
export const GOBBARD_STRIKE_FRAME = 2;

/** Rows to the sheet: 1 stand, 6 walk, 5 attack, 8 animated idle. */
export const GOBBARD_ROWS = 20;

const CELL = { frameWidth: 64, frameHeight: 56, anchorX: 28, anchorY: 37 } as const;

const ANIMATIONS = {
  idle: { first: 0, count: 1, ticksPerFrame: 8 },
  walk: { first: 1, count: 6, ticksPerFrame: 8 },
  attack: { first: 7, count: 5, ticksPerFrame: 4 },
} as const;

/** The sheet `spriteFor("IC9")` draws, by id as `MONSTER_SPRITES` keys creeps. */
export const GOBBARD_SPRITES: Readonly<Record<string, MonsterSheet>> = {
  IC9: {
    key: "IC9",
    family: "IC9",
    file: "monsters/gobbard.png",
    width: CELL.frameWidth * 30,
    height: CELL.frameHeight * GOBBARD_ROWS,
    ...CELL,
    columns: 30,
    rows: GOBBARD_ROWS,
    directions: 30,
    directionOffset: 0,
    animations: ANIMATIONS,
    movement: "ground",
    shadow: null,
    skins: [],
  },
};

/** The Modern painting's layout: the same cells, the attack played once per blob. */
export const GOBBARD_LAYOUTS: Readonly<Record<string, SheetLayoutOverride>> = {
  "monsters/gobbard.png": {
    ...CELL,
    rows: GOBBARD_ROWS,
    animations: ANIMATIONS,
    strikeFrame: GOBBARD_STRIKE_FRAME,
  },
};

/**
 * Gobbard's magma blob in flight: eight spin frames of 16 x 16 at 1x in one
 * row, centre (8, 8). `file` is the Classic look's; the Modern look draws
 * `gobbard-blob@4x.png` through `REPAINTED_SHEETS`.
 */
export const GOBBARD_BLOB_SHEET: MonsterSheet = {
  key: "gobbardBlob",
  family: "gobbardBlob",
  file: "monsters/gobbard-blob-classic.png",
  width: 128,
  height: 16,
  frameWidth: 16,
  frameHeight: 16,
  columns: 8,
  rows: 1,
  anchorX: 8,
  anchorY: 8,
  directions: 8,
  directionOffset: 0,
  animations: {},
  movement: "fly",
  shadow: null,
  skins: [],
};

/** Spin frames in the blob's row. */
export const GOBBARD_BLOB_FRAMES = 8;

/**
 * Where the blob leaves Gobbard at 1x, from the ground point under it: the
 * open mouth on row 9 sits about 14 px above the anchor and a few px toward
 * the way it faces (measured on the front-left heading of the 4x sheet).
 */
export const GOBBARD_MOUTH = { lift: 14, ahead: 6 } as const;
