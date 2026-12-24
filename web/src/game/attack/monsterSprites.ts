import { classicLook } from "@/game/classicLook";
import { MONSTER_SPRITES, type MonsterAnimation, type MonsterSheet, type RowCycle } from "./monsterSpriteData";
import { windUpFrame } from "./juice";
import { SHEET_VERSIONS } from "./sheetVersions";
import { monsterSheetLevel, sheetAtQuality, sheetCopies, sheetForDevice } from "@/game/quality";
import { artUrl } from "../../artUrl";
import { hasSkin, sheetSkin, skinFile, skinnedSheet, type MonsterSkin } from "./monsterSkins";
import { KRAMPUS_LAYOUTS, KRAMPUS_SPRITES } from "./krampusSprites";
import { GOBBARD_LAYOUTS, GOBBARD_SPRITES } from "./gobbardSprites";
import { gorgo3dLayouts, gorgo3dSheet } from "./gorgo3dTrial";
import { fomor3dLayouts, fomor3dSheet } from "./fomor3dTrial";
import { korath3dSheet } from "./korath3dTrial";
import { krallen3dSheet, krallen3dSprite } from "./krallen3dTrial";
import { drull3dLayouts, drull3dSheet } from "./drull3dTrial";
import { krampus3dLayouts, krampus3dSheet } from "./krampus3dTrial";
import { monsters3dLayouts, monsters3dSheet } from "./monsters3dTrial";
import { championLookId } from "@/game/combat/rules/champions";

/**
 * Picking a cell out of a monster sprite sheet.
 *
 * The table itself is generated (`monsterSpriteData.ts`). What lives here is
 * the handful of rules the Flash client applied to it: how a heading becomes a
 * column, how a tick becomes a row, and where the cell and its shadow sit
 * relative to the monster's ground point. Everything is arithmetic on the
 * table, with no renderer involved, so it runs under node and the unit tests
 * can check every sheet against the PNGs on disk.
 *
 * ## Headings
 *
 * A monster's heading is the screen-space angle of its velocity,
 * `atan2(dy, dx)` in degrees wrapped to `[0, 360)`
 * (`client/scripts/com/monsters/monsters/MonsterBase.as:591`, `:608-613`; the
 * `-90` and `+90` there cancel and only serve the shortest-turn comparison).
 * Screen y points down, so 0° faces right, 90° faces down the screen, 180°
 * left and 270° up: headings increase clockwise as seen on screen.
 *
 * `SPRITES.GetSprite` takes that heading as an `int` (`SPRITES.as:119`),
 * wraps a negative one by adding 360 (`:127-129`) and divides by the column
 * width: 12° for the 30-column sheets (`:369`), 11.25° for the 32-column ones
 * (`:182`, `:207`, `:213`, `:357`) and 22.5° for champions (`:233-246`).
 * Column 0 is therefore the cell for a monster moving right, and columns run
 * clockwise from there. Champions alone are offset: `ChampionBase.as:1539-1545`
 * passes `m_rotation - 45`, so their column 0 is a monster moving down-right.
 *
 * ## Rows
 *
 * `_frameNumber` counts game ticks (`MonsterBase.as:558`) and every walk and
 * attack cycle reads `first + floor(tick / 8) % count`
 * (`SPRITES.as:200`, `:235-242`, `:257-260`, `:277-308`, `:318-333`), so a
 * frame lasts 8 ticks. The Teratorn and Vorg wing flap is `tick % 9 / 3`
 * (`:182`, `:188`), a 3-tick step over three rows. Single-pose sheets always
 * read row 0.
 *
 * ## Placement
 *
 * A creep's cell is copied into a 52x50 canvas at `(26 - anchorX, 36 - anchorY)`
 * (`SpriteData.as:27-28`) and the canvas sits at `(-26, -36)` from the
 * monster (`CreepBase.as:135-136`), so the cell's top-left is the ground point
 * minus the anchor. Champions use a one-cell canvas at the level's
 * `CHAMPIONCAGE` offset (`ChampionBase.as:242-243`); the generator folds that
 * into the anchor so the same rule holds.
 */

/** Where the game server keeps the sheets. Proxied in development. */
export const ASSET_ROOT = artUrl("/assets/");

/**
 * The canvas point a cell's anchor is copied to (`SpriteData.as:8-10`).
 * Only the shadow placement below still needs it; monster anchors are folded
 * into the table.
 */
const FUBAR_X = 26;
const FUBAR_Y = 36;

/**
 * Where the shadow canvas sits relative to the ground point:
 * `CreepBase.as:123-124` for creeps, `ChampionBase.as:235-236` for champions.
 */
const CREEP_SHADOW_CANVAS = { x: -21, y: -16 } as const;
const CHAMPION_SHADOW_CANVAS = { x: -21, y: -26 } as const;

/**
 * How high a flyer hovers, in pixels above its ground point
 * (`CreepBase.as:144-150`): everything at 108 unless the creature table says
 * otherwise, which for the shipped creatures it never does, and Balthazar low
 * at 40.
 *
 * The owner lifts four of them higher (#211; drawing only, the rules never
 * read this): Teratorn, Zafreeti and Vorg to 144, level with a flying
 * champion's cell top ({@link championFlightTop}), and Balthazar to the
 * ordinary 108, where at 40 it barely cleared its shadow. In a Housing pen
 * they stay on the ground as Flash had them (`CreepBase.as:260`).
 */
export const FLYER_ALTITUDE: Readonly<Record<string, number>> = {
  default: 108,
  C14: 144,
  C15: 144,
  C16: 144,
  IC5: 108,
};

export interface Offset {
  readonly x: number;
  readonly y: number;
}

export interface FrameRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * A repaint that redraws a sheet with a different animation layout (more
 * rows, taller cells). Every field is optional and replaces the generated
 * Flash value of the same name; leave a field out to keep the original. The
 * numbers are in 1x cell units, as in the table, even when the PNG is `@4x`.
 */
export interface SheetLayoutOverride {
  readonly frameWidth?: number;
  readonly frameHeight?: number;
  readonly anchorX?: number;
  readonly anchorY?: number;
  readonly rows?: number;
  /**
   * Cells to a sheet row when the repaint packs its cells rather than giving
   * each heading its own column: cell `(heading c, frame r)` is the
   * `(r × directions + c)`th, counted along each sheet row. A square-ish sheet
   * keeps a tall one (Korath 5 and 6: 30 frames of 16 headings) within the
   * 8192 px many graphics cards cannot pass. `rows` still counts frames.
   */
  readonly columns?: number;
  readonly animations?: Readonly<Partial<Record<MonsterAnimation, RowCycle>>>;
  /**
   * Which frame of the `attack` cycle is the blow itself (0-based). When set,
   * the attack is played once per swing with that frame landing on the tick
   * the hit connects; see `attackRow`. Leave out to loop the cycle.
   */
  readonly strikeFrame?: number;
}

/** A sheet as the game draws it: the Flash table row plus any repaint layout. */
export interface AnimatedSheet extends MonsterSheet {
  readonly strikeFrame?: number;
  /** Cells to a sheet row for a packed repaint (`SheetLayoutOverride.columns`); see `frameRect`. */
  readonly packedColumns?: number;
}

/**
 * Animation layouts for repainted sheets, by original file (the same key as
 * `REPAINTED_SHEETS`). A sheet with no entry is drawn exactly as the table
 * says, and so is every sheet with the player's Classic look on (the Flash
 * sheet needs the Flash row). Add an entry only together with the matching
 * repaint entry.
 */
export const REPAINT_LAYOUTS: Readonly<Record<string, SheetLayoutOverride>> = {
  // Krampus (G6, beta 10): its own table rows, with the blow's frame (`krampusSprites.ts`).
  ...KRAMPUS_LAYOUTS,
  // Gobbard (IC9, beta 12): the 3D render's 64x56 cells, the blob on attack frame 2 (`gobbardSprites.ts`).
  ...GOBBARD_LAYOUTS,
  // Bandito: 41x40 cells (the old 29x28 cell plus 6 px each side and 12 px on
  // top), so the anchor moves by (6, 12) and the feet stay on the same ground
  // point. Rows: 0 idle, 1-6 walk, 7-11 attack (strike is the third frame).
  "monsters/bandito.png": {
    frameWidth: 41,
    frameHeight: 40,
    anchorX: 17,
    anchorY: 29,
    rows: 12,
    animations: {
      idle: { first: 0, count: 1, ticksPerFrame: 8 },
      walk: { first: 1, count: 6, ticksPerFrame: 8 },
      attack: { first: 7, count: 5, ticksPerFrame: 4 },
    },
    strikeFrame: 2,
  },
  // Pokey: 36x29 cells (the old 24x21 cell plus 6 px each side and 8 px on
  // top), so the anchor moves by (6, 8) and the ball and its shadow stay put.
  // Same rows as the Bandito: 0 idle, 1-6 bouncing roll, 7-11 attack.
  "monsters/sprite.1.v1.png": {
    frameWidth: 36,
    frameHeight: 29,
    anchorX: 14,
    anchorY: 22,
    rows: 12,
    animations: {
      idle: { first: 0, count: 1, ticksPerFrame: 8 },
      walk: { first: 1, count: 6, ticksPerFrame: 8 },
      attack: { first: 7, count: 5, ticksPerFrame: 4 },
    },
    strikeFrame: 2,
  },
  // Bolt: 42x38 cells (the old 30x28 cell plus 6 px each side and 10 px on
  // top), so the anchor moves by (6, 10) and the worm and its shadow stay put.
  // Same rows as the Bandito: 0 idle, 1-6 crawl, 7-11 attack.
  "monsters/sprite.3.v2.png": {
    frameWidth: 42,
    frameHeight: 38,
    anchorX: 13,
    anchorY: 30,
    rows: 12,
    animations: {
      idle: { first: 0, count: 1, ticksPerFrame: 8 },
      walk: { first: 1, count: 6, ticksPerFrame: 8 },
      attack: { first: 7, count: 5, ticksPerFrame: 4 },
    },
    strikeFrame: 2,
  },
  // Fink: 46x42 cells (the old 34x32 cell plus 6 px each side and 10 px on
  // top), so the anchor moves by (6, 10) and the creature and its shadow stay
  // put. Same rows as the Bandito: 0 idle, 1-6 scuttle, 7-11 attack.
  "monsters/fink.png": {
    frameWidth: 46,
    frameHeight: 42,
    anchorX: 21,
    anchorY: 31,
    rows: 12,
    animations: {
      idle: { first: 0, count: 1, ticksPerFrame: 8 },
      walk: { first: 1, count: 6, ticksPerFrame: 8 },
      attack: { first: 7, count: 5, ticksPerFrame: 4 },
    },
    strikeFrame: 2,
  },
  // Eye-ra: 40x32 cells (the old 26x23 cell plus 7 px each side and 9 px on
  // top), so the anchor moves by (7, 9) and the creature and its shadow stay
  // put. Same rows as the Bandito: 0 idle, 1-6 slither, 7-11 attack.
  "monsters/eyera.png": {
    frameWidth: 40,
    frameHeight: 32,
    anchorX: 18,
    anchorY: 24,
    rows: 12,
    animations: {
      idle: { first: 0, count: 1, ticksPerFrame: 8 },
      walk: { first: 1, count: 6, ticksPerFrame: 8 },
      attack: { first: 7, count: 5, ticksPerFrame: 4 },
    },
    strikeFrame: 2,
  },
  // Fang: 46x42 cells (the old 34x31 cell plus 6 px each side and 11 px on
  // top), so the anchor moves by (6, 11) and the creature and its shadow stay
  // put. Same rows as the Bandito: 0 idle, 1-6 scuttle, 7-11 attack.
  "monsters/fang.png": {
    frameWidth: 46,
    frameHeight: 42,
    anchorX: 22,
    anchorY: 30,
    rows: 12,
    animations: {
      idle: { first: 0, count: 1, ticksPerFrame: 8 },
      walk: { first: 1, count: 6, ticksPerFrame: 8 },
      attack: { first: 7, count: 5, ticksPerFrame: 4 },
    },
    strikeFrame: 2,
  },
  // Ichi: 47x38 cells (the old 27x26 cell plus 10 px each side and 12 px on
  // top), so the anchor moves by (10, 12) and the creature and its shadow stay
  // put. Same rows as the Bandito: 0 idle, 1-6 plod, 7-11 attack.
  "monsters/ichi.png": {
    frameWidth: 47,
    frameHeight: 38,
    anchorX: 21,
    anchorY: 29,
    rows: 12,
    animations: {
      idle: { first: 0, count: 1, ticksPerFrame: 8 },
      walk: { first: 1, count: 6, ticksPerFrame: 8 },
      attack: { first: 7, count: 5, ticksPerFrame: 4 },
    },
    strikeFrame: 2,
  },
  // Crabatron: 57x39 cells (the old 37x27 cell plus 10 px each side and 12 px on
  // top), so the anchor moves by (10, 12) and the creature and its shadow stay
  // put. Same rows as the Bandito: 0 idle, 1-6 scuttle, 7-11 attack.
  "monsters/crabatron.png": {
    frameWidth: 57,
    frameHeight: 39,
    anchorX: 25,
    anchorY: 30,
    rows: 12,
    animations: {
      idle: { first: 0, count: 1, ticksPerFrame: 8 },
      walk: { first: 1, count: 6, ticksPerFrame: 8 },
      attack: { first: 7, count: 5, ticksPerFrame: 4 },
    },
    strikeFrame: 2,
  },
  // D.A.V.E. (normal and gold skin share one layout): 77x60 cells (the old 53x46 cell plus
  // 12 px each side and 14 px on top), so the anchor moves by (12, 14) and the tank and its
  // shadow stay put. Same rows as the Bandito: 0 idle, 1-6 heavy tread crawl, 7-11 attack.
  "monsters/sprite.12.v2.png": {
    frameWidth: 77,
    frameHeight: 60,
    anchorX: 33,
    anchorY: 41,
    rows: 12,
    animations: {
      idle: { first: 0, count: 1, ticksPerFrame: 8 },
      walk: { first: 1, count: 6, ticksPerFrame: 8 },
      attack: { first: 7, count: 5, ticksPerFrame: 4 },
    },
    strikeFrame: 2,
  },
  // Project X: 68x47 cells (the old 48x35 cell plus 10 px each side and 12 px on top), so the
  // anchor moves by (10, 12) and the creature and its shadow stay put. Same rows as the
  // Bandito: 0 idle, 1-6 tentacle crawl, 7-11 attack.
  "monsters/sprite.11.v2.png": {
    frameWidth: 68,
    frameHeight: 47,
    anchorX: 34,
    anchorY: 34,
    rows: 12,
    animations: {
      idle: { first: 0, count: 1, ticksPerFrame: 8 },
      walk: { first: 1, count: 6, ticksPerFrame: 8 },
      attack: { first: 7, count: 5, ticksPerFrame: 4 },
    },
    strikeFrame: 2,
  },
  // Wormzer: 56x41 cells (the old 40x26 cell plus 8 px each side, 14 px on top and 1 px at the
  // bottom for the PNG's extra shadow row), so the anchor moves by (8, 14) and the worm and its
  // shadow stay put. The sheet keeps the Flash 32 columns (30 headings, then copies of 29 and 0).
  // Rows: 0 idle, 1-6 caterpillar crawl, 7-11 attack. Burrowing is not drawn: the normal sprite
  // is shown while it moves.
  "monsters/13.png": {
    frameWidth: 56,
    frameHeight: 41,
    anchorX: 27,
    anchorY: 31,
    rows: 12,
    animations: {
      idle: { first: 0, count: 1, ticksPerFrame: 8 },
      walk: { first: 1, count: 6, ticksPerFrame: 8 },
      attack: { first: 7, count: 5, ticksPerFrame: 4 },
    },
    strikeFrame: 2,
  },
  // Zafreeti: 76x88 cells (the old 56x70 cell plus 10 px each side, 12 px on top and 6 at the
  // bottom), so the anchor moves by (10, 12) and the creature stays put (it flies; its shadow is a
  // separate sprite). The sheet keeps the 32 headings. Rows: 0 idle, 1-6 hover-float (a gentle bob
  // and sway), 7-11 attack.
  "monsters/zafreeti.v2.png": {
    frameWidth: 76,
    frameHeight: 88,
    anchorX: 38,
    anchorY: 47,
    rows: 12,
    animations: {
      idle: { first: 0, count: 1, ticksPerFrame: 8 },
      walk: { first: 1, count: 6, ticksPerFrame: 8 },
      attack: { first: 7, count: 5, ticksPerFrame: 4 },
    },
    strikeFrame: 2,
  },
  // Slimeattikus: 64x48 cells (the old 48x31 cell plus 8 px each side and 17 px on top), so the
  // anchor moves by (8, 17) and the slime stays put. The sheet keeps the Flash 32 columns
  // (30 headings, then copies of 29 and 0). Rows: 0 idle (the old still), 1-6 ooze crawl
  // (squash and stretch), 7-11 attack (crouch, rear up, slam, spread, recover).
  "monsters/slimeattikus_anim.png": {
    frameWidth: 64,
    frameHeight: 48,
    anchorX: 34,
    anchorY: 32,
    rows: 12,
    animations: {
      idle: { first: 0, count: 1, ticksPerFrame: 8 },
      walk: { first: 1, count: 6, ticksPerFrame: 8 },
      attack: { first: 7, count: 5, ticksPerFrame: 4 },
    },
    strikeFrame: 2,
  },
  // The small slime: the same frames scaled down, 40x32 cells (old 30x20 plus 5 px each side, 11 px
  // on top and 1 at the bottom), anchor moves by (5, 11).
  "monsters/slimeattikusmini_anim.png": {
    frameWidth: 40,
    frameHeight: 32,
    anchorX: 20,
    anchorY: 22,
    rows: 12,
    animations: {
      idle: { first: 0, count: 1, ticksPerFrame: 8 },
      walk: { first: 1, count: 6, ticksPerFrame: 8 },
      attack: { first: 7, count: 5, ticksPerFrame: 4 },
    },
    strikeFrame: 2,
  },
  // Rezghul: 64x56 cells (the old 48x43 cell plus 8 px each side and 13 px on top), so the anchor
  // moves by (8, 13) and the demon stays put. The sheet keeps the Flash 32 columns. Rows: 0 idle
  // (the still with the tail knob), 1-6 floating glide-walk, 7-11 attack (hunch, rear up, lunge,
  // sweep, recover). The old 6-row layout (idle and walk both on row 1-5) is gone.
  "monsters/rezghul.png": {
    frameWidth: 64,
    frameHeight: 56,
    anchorX: 34,
    anchorY: 49,
    rows: 12,
    animations: {
      idle: { first: 0, count: 1, ticksPerFrame: 8 },
      walk: { first: 1, count: 6, ticksPerFrame: 8 },
      attack: { first: 7, count: 5, ticksPerFrame: 4 },
    },
    strikeFrame: 2,
  },
  // Brain: 46x38 cells (the old 34x24 cell plus 6 px each side, 12 px on top and 2 at the bottom),
  // so the anchor moves by (6, 12) and the creature stays put. The sheet keeps the 30 headings.
  // Rows: 0 idle (the old still), 1-6 walk, 7-11 attack. The old "invisible" row is gone: a cloaked
  // Brain is drawn from the walk/attack rows at the see-through alpha (AttackBattleLayer.paintMoves).
  "monsters/brain.v2.png": {
    frameWidth: 46,
    frameHeight: 38,
    anchorX: 22,
    anchorY: 25,
    rows: 12,
    animations: {
      idle: { first: 0, count: 1, ticksPerFrame: 8 },
      walk: { first: 1, count: 6, ticksPerFrame: 8 },
      attack: { first: 7, count: 5, ticksPerFrame: 4 },
    },
    strikeFrame: 2,
  },
  // Teratorn: 40x44 cells (the old 28x28 cell plus 6 px each side, 10 px on top and 6 at the bottom),
  // so the anchor moves by (6, 10) and the flyer stays put (its shadow is a separate sprite).
  // Rows: 0-2 the wing flap exactly as before (`walk` steps through them every 3 ticks, `landed`
  // shows row 0), 3-7 attack (anticipation, wind-up, strike, follow-through, recovery), each with
  // its own clear wing pose. Between swings the flap goes on.
  "monsters/14.v1.png": {
    frameWidth: 40,
    frameHeight: 44,
    anchorX: 21,
    anchorY: 24,
    rows: 8,
    animations: {
      walk: { first: 0, count: 3, ticksPerFrame: 3 },
      landed: { first: 0, count: 1, ticksPerFrame: 8 },
      attack: { first: 3, count: 5, ticksPerFrame: 4 },
    },
    strikeFrame: 2,
  },
  // Vorg: 52x56 cells (the old 40x40 cell plus 6 px each side, 10 px on top and 6 at the bottom),
  // so the anchor moves by (6, 10) and the flyer stays put (its shadow is a separate sprite).
  // Rows: 0-2 the wing flap exactly as before (wings up, half open, down; `walk` steps through
  // them every 3 ticks, `landed` shows row 0), 3-7 attack (anticipation, wind-up, strike,
  // follow-through, recovery), each with its own clear wing pose. Between swings the flap goes on.
  "monsters/vorg_anim.png": {
    frameWidth: 52,
    frameHeight: 56,
    anchorX: 32,
    anchorY: 46,
    rows: 8,
    animations: {
      walk: { first: 0, count: 3, ticksPerFrame: 3 },
      landed: { first: 0, count: 1, ticksPerFrame: 8 },
      attack: { first: 3, count: 5, ticksPerFrame: 4 },
    },
    strikeFrame: 2,
  },
  "monsters/sprite.12.gold.png": {
    frameWidth: 77,
    frameHeight: 60,
    anchorX: 33,
    anchorY: 41,
    rows: 12,
    animations: {
      idle: { first: 0, count: 1, ticksPerFrame: 8 },
      walk: { first: 1, count: 6, ticksPerFrame: 8 },
      attack: { first: 7, count: 5, ticksPerFrame: 4 },
    },
    strikeFrame: 2,
  },
  // Octo-ooze: 55x36 cells (the old 39x28 cell plus 8 px each side and 8 px on
  // top), so the anchor moves by (8, 8) and the body and its shadow stay put.
  // Same rows as the Bandito: 0 idle, 1-6 tentacle crawl, 7-11 attack.
  "monsters/octoooze.png": {
    frameWidth: 55,
    frameHeight: 36,
    anchorX: 27,
    anchorY: 23,
    rows: 12,
    animations: {
      idle: { first: 0, count: 1, ticksPerFrame: 8 },
      walk: { first: 1, count: 6, ticksPerFrame: 8 },
      attack: { first: 7, count: 5, ticksPerFrame: 4 },
    },
    strikeFrame: 2,
  },
  // Korath 5 and 6: the Flash cells, one transparent pixel row (6) or column (5)
  // added so every cell edge falls on a whole pixel in the @1.5x copy, and the
  // 480 cells (30 frames of 16 headings) packed 20 to a row. In the Flash
  // layout, 16 wide and 30 tall, even the 2x sheet passed 8192 px.
  "monsters/korath_5.png": { frameWidth: 200, columns: 20 },
  "monsters/korath_6.png": { frameHeight: 168, columns: 20 },
  // Spurtz (IC1): 36x42 cells (the old 24x28 cell plus 6 px each side, 12 px on top and 2 at the
  // bottom), so the anchor moves by (6, 12) and the fireball and its shadow stay put. The Flash
  // sheet has only 30 columns for the 32 headings the game reads (headings 30 and 31 fell off the
  // sheet); the repaint has all 32, 11.25 degrees apart, one row per frame: `columns: 32` with the
  // 32 directions packs exactly one heading per column. Rows: 0 idle, 1-6 hopping walk, 7-11 attack
  // (squash, flare up, lunge, follow-through, recover).
  "monsters/spurtz.png": {
    frameWidth: 36,
    frameHeight: 42,
    anchorX: 18,
    anchorY: 26,
    rows: 12,
    columns: 32,
    animations: {
      idle: { first: 0, count: 1, ticksPerFrame: 8 },
      walk: { first: 1, count: 6, ticksPerFrame: 8 },
      attack: { first: 7, count: 5, ticksPerFrame: 4 },
    },
    strikeFrame: 2,
  },
  // Zagnoid (IC2): 76x58 cells. The Flash cell is 64.4 px wide (1933 px / 30), drawn at fractional
  // x; the repaint cuts it at whole pixels as a 64 px cell and adds 6 px each side, 10 on top and 2
  // at the bottom, so the anchor moves by (6, 10) and the slug stands on the same ground line over
  // Flash's own long cast shadow. The Flash art creeps right 0.25 px a column (laid out 64.65 apart,
  // cut 64.4 apart) and jumps back between headings 29 and 0; the repaint takes that out, so it sits
  // up to about 4 px either way from Flash's spot. 30 headings on 30 columns, as Flash. Rows: 0 idle, 1-6 crawl, 7-11 attack (rear back, rear up,
  // lunge with claws and bite, follow-through, recover). Flash's single pose glided.
  "monsters/zagnoid.png": {
    frameWidth: 76,
    frameHeight: 58,
    anchorX: 32,
    anchorY: 38,
    rows: 12,
    animations: {
      idle: { first: 0, count: 1, ticksPerFrame: 8 },
      walk: { first: 1, count: 6, ticksPerFrame: 8 },
      attack: { first: 7, count: 5, ticksPerFrame: 4 },
    },
    strikeFrame: 2,
  },
  // Malphus (IC3): 63x47 cells, the 51x35 Flash cell plus 6 px each side, 10 on top and 2 at the
  // bottom, so the anchor moves by (6, 10) and the spider-demon stands on the same ground point over
  // Flash's cast shadow. 30 headings on 30 columns, as Flash. Painted from the Hatchery / Locker
  // portrait; headings 8-22 painted, the rest their mirror (it is left-right symmetric). Rows: 0 idle,
  // 1-6 four-legged scuttle, 7-11 attack (rear back, arms up, slash and tusk gore, follow-through,
  // recover). Flash had an 8-frame walk and no attack.
  "monsters/malphus.png": {
    frameWidth: 63,
    frameHeight: 47,
    anchorX: 31,
    anchorY: 27,
    rows: 12,
    animations: {
      idle: { first: 0, count: 1, ticksPerFrame: 8 },
      walk: { first: 1, count: 6, ticksPerFrame: 8 },
      attack: { first: 7, count: 5, ticksPerFrame: 4 },
    },
    strikeFrame: 2,
  },
  // Valgos (IC4): 67x44 cells, the 55x32 Flash cell plus 6 px each side, 10 on top and 2 at the
  // bottom, so the anchor moves by (6, 10) and the maw beast stands on the same ground point over
  // Flash's cast shadow. 30 headings on 30 columns, as Flash, which draws its columns 6 degrees early:
  // the repaint keeps that turn (headings 8-23 painted, front to back; the rest are their mirror, h <-> 16 - h).
  // The Flash art creeps right 0.4 px a column; the repaint takes that out. Painted from the Hatchery /
  // Locker portrait. Rows: 0 idle, 1-6 four-legged plod (seen in the yard; in battle it tunnels between
  // bites), 7-11 attack (head back, maw wide, lunge, crunching bite, recover). Flash had one pose.
  "monsters/valgos.png": {
    frameWidth: 67,
    frameHeight: 44,
    anchorX: 17,
    anchorY: 25,
    rows: 12,
    animations: {
      idle: { first: 0, count: 1, ticksPerFrame: 8 },
      walk: { first: 1, count: 6, ticksPerFrame: 8 },
      attack: { first: 7, count: 5, ticksPerFrame: 4 },
    },
    strikeFrame: 2,
  },
  // Balthazar (IC5): 68x65 cells. The Flash cell is 56x37, but its wings spill past it (-4 to +66 px) and
  // the art creeps right 0.8 px a column; with the creep taken out, the repaint's cell reads Flash x -1 to
  // 67 (anchor 33 -> 34) and adds 20 px on top for the raised wings and 8 at the bottom (anchor 18.5 ->
  // 38.5), so the flyer stays over its own shadow sprite. 30 x 4 x 68 = 8160 px, inside 8192. Painted from
  // the Hatchery / Locker portrait; headings 8-22 painted, the rest their mirror (left-right symmetric).
  // Rows: 0 the still pose (not played), 1-6 the wing beat at Flash's 8 ticks a frame, 7-11 attack (pull
  // back, jaws wide, lunge, snapping bite, recover). No idle: a flyer flaps whenever it is drawn, as in
  // Flash (a housed one standing in the yard keeps flapping too). Flash had the wing beat only.
  "monsters/balthazar.png": {
    frameWidth: 68,
    frameHeight: 65,
    anchorX: 34,
    anchorY: 38.5,
    rows: 12,
    animations: {
      walk: { first: 1, count: 6, ticksPerFrame: 8 },
      attack: { first: 7, count: 5, ticksPerFrame: 4 },
    },
    strikeFrame: 2,
  },
  // Grokus (IC6): 68x51 cells. The game cuts the Flash sheet at whole 57 px cells, but the art was laid out
  // ~57.27 apart, so it creeps right 0.26 px a column (7.5 px over the turn) and reaches 3 px left of a cell
  // and 3 px right of it; the repaint takes the creep out and reads Flash x -5 to 63 (anchor 28 -> 33), with
  // 10 px more on top for the crystal crown and 2 at the bottom (anchor 20 -> 30), over Flash's own cast
  // shadow. 30 x 4 x 68 = 8160 px, inside 8192. Painted from the Hatchery / Locker portrait; headings 8-22
  // painted, the rest their mirror (the card creature is left-right symmetric). Rows: 0 idle, 1-6 tentacle
  // crawl, 7-11 attack (rear back, toothed tentacles raised, lunge and slam, bite, recover). Flash's single
  // pose glided.
  "monsters/grokus.v2.png": {
    frameWidth: 68,
    frameHeight: 51,
    anchorX: 33,
    anchorY: 30,
    rows: 12,
    animations: {
      idle: { first: 0, count: 1, ticksPerFrame: 8 },
      walk: { first: 1, count: 6, ticksPerFrame: 8 },
      attack: { first: 7, count: 5, ticksPerFrame: 4 },
    },
    strikeFrame: 2,
  },
  // Sabnox (IC7): 58x48 cells (the Flash 42x34 cell plus 8 px each side for the whiskers and the tail, 12 px
  // on top for the crest and 2 at the bottom), so the anchor moves by (8, 12) over Flash's own cast shadow.
  // The Flash art sits inside whole 42 px cells and does not creep. 30 x 4 x 58 = 6960 px. Painted from the
  // Hatchery / Locker portrait; headings 8-22 painted, the rest their mirror (the card creature is left-right
  // symmetric). Rows: 0 idle, 1-6 salamander walk (the arms pull in turn), 7-11 ranged attack (rear back, maw
  // open, thrust and spit, follow-through, recover; the game draws the magma ball). Flash's single pose glided.
  "monsters/sabnox.png": {
    frameWidth: 58,
    frameHeight: 48,
    anchorX: 29,
    anchorY: 29,
    rows: 12,
    animations: {
      idle: { first: 0, count: 1, ticksPerFrame: 8 },
      walk: { first: 1, count: 6, ticksPerFrame: 8 },
      attack: { first: 7, count: 5, ticksPerFrame: 4 },
    },
    strikeFrame: 2,
  },
  // King Wormzer (IC8): 68x56 cells (the Flash 58x42 cell plus 5 px each side for the drills, 12 px on top for the
  // drill helmet and the raised drills, 2 at the bottom), so the anchor moves by (5, 12) over Flash's own cast shadow.
  // The Flash art sits inside whole 58 px cells and does not creep. 30 x 4 x 68 = 8160 px, inside 8192. Painted from
  // the Hatchery / Locker portrait; headings 8-22 painted, the rest their mirror (the card creature is left-right
  // symmetric). Rows: 0 idle, 1-6 heavy waddle (the drill arms swing in turn), 7-11 attack (rear back, both drills
  // raised, slam into the ground, follow-through, recover). In a raid it burrows while it moves, so the attack rows are
  // what players see there; the waddle shows in the Inferno yard. Flash's single pose glided.
  "monsters/wormzer.png": {
    frameWidth: 68,
    frameHeight: 56,
    anchorX: 34,
    anchorY: 33,
    rows: 12,
    animations: {
      idle: { first: 0, count: 1, ticksPerFrame: 8 },
      walk: { first: 1, count: 6, ticksPerFrame: 8 },
      attack: { first: 7, count: 5, ticksPerFrame: 4 },
    },
    strikeFrame: 2,
  },
};

const layoutCache = new Map<MonsterSheet, AnimatedSheet>();

/** Applies a sheet's repaint layout, if it has one; the same object each time. */
export function applyLayout(
  sheet: MonsterSheet,
  layouts: Readonly<Record<string, SheetLayoutOverride>> = REPAINT_LAYOUTS,
): AnimatedSheet {
  const override = layouts[sheet.file];
  if (!override) return sheet;
  const cacheable = layouts === REPAINT_LAYOUTS;
  const cached = cacheable ? layoutCache.get(sheet) : undefined;
  if (cached) return cached;
  const frameWidth = override.frameWidth ?? sheet.frameWidth;
  const frameHeight = override.frameHeight ?? sheet.frameHeight;
  const rows = override.rows ?? sheet.rows;
  const packed = override.columns;
  const result: AnimatedSheet = {
    ...sheet,
    frameWidth,
    frameHeight,
    rows,
    width: frameWidth * (packed ?? sheet.columns),
    height: frameHeight * (packed ? Math.ceil((rows * sheet.directions) / packed) : rows),
    anchorX: override.anchorX ?? sheet.anchorX,
    anchorY: override.anchorY ?? sheet.anchorY,
    animations: override.animations ?? sheet.animations,
    ...(override.strikeFrame !== undefined ? { strikeFrame: override.strikeFrame } : {}),
    ...(packed ? { packedColumns: packed } : {}),
  };
  if (cacheable) layoutCache.set(sheet, result);
  return result;
}

/** The sheet as drawn: its repaint layout, or the Flash table row with the Flash art on. */
const withLayout = (sheet: MonsterSheet): AnimatedSheet =>
  classicLook() ? sheet : (champion3dLayout(sheet) ?? applyLayout(sheet));

const champion3dLayoutCache = new WeakMap<object, Map<MonsterSheet, AnimatedSheet>>();

/**
 * A 3D champion sheet's own layout, where it differs from the painting's
 * (Gorgo level 6's anchor, Fomor's added attack row, Drull's packed levels 4 and 6,
 * or Krampus's animated idle rows) and the 3D champions are on, or a 3D
 * monster's in the development trial (`monsters3dTrial.ts`);
 * the same object each time. Else undefined.
 */
const champion3dLayout = (sheet: MonsterSheet): AnimatedSheet | undefined => {
  const layouts =
    gorgo3dLayouts(sheet.file) ??
    fomor3dLayouts(sheet.file) ??
    drull3dLayouts(sheet.file) ??
    krampus3dLayouts(sheet.file) ??
    monsters3dLayouts(sheet.file);
  if (!layouts) return undefined;
  let bySheet = champion3dLayoutCache.get(layouts);
  if (!bySheet) champion3dLayoutCache.set(layouts, (bySheet = new Map()));
  let laid = bySheet.get(sheet);
  if (!laid) bySheet.set(sheet, (laid = applyLayout(sheet, layouts)));
  return laid;
};

/** Champion families and their sheets in level order, built once on first use. */
let familyIndex: ReadonlyMap<string, readonly MonsterSheet[]> | null = null;

const championSheets = (family: string): readonly MonsterSheet[] => {
  if (familyIndex === null) {
    const index = new Map<string, MonsterSheet[]>();
    // Krampus (G6) has no Flash sheet: its rows live in `krampusSprites.ts`.
    for (const sheet of [...Object.values(MONSTER_SPRITES), ...Object.values(KRAMPUS_SPRITES)]) {
      if (sheet.family === sheet.key) continue;
      const list = index.get(sheet.family) ?? [];
      list.push(sheet);
      index.set(sheet.family, list);
    }
    for (const list of index.values()) {
      list.sort((a, b) => Number(a.key.slice(a.family.length + 1)) - Number(b.key.slice(b.family.length + 1)));
    }
    familyIndex = index;
  }
  return familyIndex.get(family) ?? [];
};

/** Krallen's Flash sheets, `G5_1` to `G5_3`; her 3D sheets are per level (`krallen3dTrial.ts`). */
const KRALLEN_SHEET_FAMILY = "G5";

/**
 * Krallen's Flash look, 1 to 3, by her level (owner, 2026-10-25): levels 1-2
 * the first, 3-4 the second, 5 the third. Her power level picks none of it.
 * The Modern look's 3D sheets have one per level instead, so this picks the
 * sheet only on the Classic look and with `?champ3d=0`.
 */
export const krallenLook = (level: number): number => (level >= 5 ? 3 : level >= 3 ? 2 : 1);

/**
 * The sheet for a creature.
 *
 * Creeps have one sheet under their own id. Champions have one per level,
 * keyed `G1_4`, chosen as `min(level, sheets)` (`ChampionBase.as:229`). Krallen
 * takes her sheet by her level too, in the yard and in battle alike (Flash
 * used her power level, `Krallen.as:48`): the Modern look draws her 3D sheet
 * for that level ({@link krallen3dSprite}, five of them), while the Classic
 * look and `?champ3d=0` share the three Flash looks through
 * {@link krallenLook}. A level below 1 uses the first sheet. Undefined for an
 * id the table does not know.
 */
export function spriteFor(creature: string, level = 1, skin?: MonsterSkin): AnimatedSheet | undefined {
  // The owned Krampus (G7) wears the raid Krampus's sheets (`championLookId`).
  const creatureId = championLookId(creature);
  // Gobbard (IC9) has no Flash row: its sheet is hand-written (`gobbardSprites.ts`).
  const direct = MONSTER_SPRITES[creatureId] ?? GOBBARD_SPRITES[creatureId];
  // A skin (`monsterSkins.ts`) draws the same sheet from its own copy of the file.
  if (direct) return withLayout(skin && hasSkin(creatureId, skin) ? skinnedSheet(direct, skin) : direct);
  if (creatureId === KRALLEN_SHEET_FAMILY) {
    const rendered = krallen3dSprite(level);
    if (rendered) return withLayout(rendered);
  }
  const sheets = championSheets(creatureId);
  if (sheets.length === 0) return undefined;
  const look = creatureId === KRALLEN_SHEET_FAMILY ? krallenLook(level) : level;
  const index = Math.min(Math.max(1, Math.floor(look)), sheets.length) - 1;
  const chosen = sheets[index];
  return chosen ? withLayout(chosen) : undefined;
}

/**
 * The column for a heading, `directions` columns around the circle.
 *
 * `angleRadians` is the screen-space heading, `Math.atan2(dy, dx)` with y
 * down, so 0 faces right and positive angles turn clockwise on screen
 * (`MonsterBase.as:591`). Column 0 covers `[offset, offset + 360/directions)`
 * degrees and columns run clockwise; any angle is accepted and wrapped.
 *
 * The rounding follows Flash exactly: the heading is wrapped to `[0, 360)`
 * (`MonsterBase.as:610-613`), the offset is subtracted and the result cast to
 * `int`, which truncates toward zero (`SPRITES.as:119`, `ChampionBase.as:1539`),
 * a negative wraps by 360 (`SPRITES.as:127-129`) and the column is the
 * truncated quotient (`SPRITES.as:369`, `:182`, `:233`).
 */
export function directionColumn(angleRadians: number, directions: number, offsetDegrees = 0): number {
  if (directions <= 1) return 0;
  let heading = ((angleRadians * 180) / Math.PI) % 360;
  if (heading < 0) heading += 360;
  let degrees = Math.trunc(heading - offsetDegrees);
  if (degrees < 0) degrees += 360;
  // `+ 0` turns the -0 that truncating a small negative leaves into a plain 0.
  return (Math.floor(degrees / (360 / directions)) % directions) + 0;
}

/**
 * Repainted sheets whose headings were painted mirror-image, by original file
 * (the same key as `REPAINTED_SHEETS`). Their column `c` shows the monster
 * heading `180° - c × width` instead of `c × width`: column 0 faces left and
 * the middle column right, while straight down and straight up are where
 * they belong. Read without correction, the monster walks one way facing the
 * other. The held animated sheets were built from the same frames, so the
 * entry stays right for them. The Flash sheets (Classic look) face true.
 */
export const MIRRORED_HEADINGS: ReadonlySet<string> = new Set([
  "monsters/ichi.png", // Ichi repaint and its animated sheet
  "monsters/fang.png", // Fang repaint and its animated sheet
]);

/**
 * `directionColumn` with the sheet's own column count and offset, read through
 * the mirror for a sheet in {@link MIRRORED_HEADINGS}: column `c` swaps with
 * `directions / 2 - c`, which pairs each heading with its left-right mirror.
 */
export function sheetColumn(sheet: MonsterSheet, angleRadians: number): number {
  const column = directionColumn(angleRadians, sheet.directions, sheet.directionOffset);
  // A 3D monster (`monsters3dTrial.ts`) faces true, whatever its painting does.
  if (classicLook() || !MIRRORED_HEADINGS.has(sheet.file) || monsters3dSheet(sheet.file)) return column;
  return (sheet.directions / 2 - column + sheet.directions) % sheet.directions;
}

/** The row a cycle shows at `tick`: `first + floor(tick / ticksPerFrame) % count`. */
export function cycleRow(cycle: RowCycle, tick: number): number {
  const step = Math.floor(Math.max(0, tick) / cycle.ticksPerFrame);
  return cycle.first + (step % cycle.count);
}

/**
 * What to show when a sheet has no cycle for the animation asked for.
 *
 * Flash's `GetSprite` has one branch per creature, and an action a branch
 * does not name falls to whatever it does name: a single-pose creep shows
 * row 0 for everything (`SPRITES.as:367-372`), Fomor attacks with its walk
 * cycle (`:248-264`), and a champion asked to stomp that cannot keeps walking.
 */
const FALLBACK: Readonly<Record<MonsterAnimation, readonly MonsterAnimation[]>> = {
  idle: ["idle", "walk"],
  walk: ["walk", "idle"],
  attack: ["attack", "walk", "idle"],
  stomp: ["stomp", "walk", "idle"],
  invisible: ["invisible", "walk"],
  landed: ["landed", "walk"],
  carrying: ["carrying", "walk"],
  hardhat: ["hardhat", "walk"],
  burrowed: ["burrowed", "walk"],
  transition: ["transition", "walk"],
};

/**
 * The row for an animation at `tick`.
 *
 * The frame advances every `ticksPerFrame` ticks, 8 for every walk and attack
 * cycle (`SPRITES.as:235`). A sheet without the animation falls back as
 * `FALLBACK` lists, and a sheet with no cycles at all reads row 0.
 */
export function frameRow(sheet: MonsterSheet, animation: MonsterAnimation, tick: number): number {
  for (const name of FALLBACK[animation]) {
    const cycle = sheet.animations[name];
    if (cycle) return cycleRow(cycle, tick);
  }
  return 0;
}

/**
 * The row for an attacking monster.
 *
 * A sheet that names a `strikeFrame` plays its attack cycle once per swing,
 * timed so the strike frame shows on the tick the hit lands (`swingAge` is
 * ticks since then): the follow-through and recovery play out after it, and
 * once the cycle is over the monster stands (idle row) until the next hit.
 * If the next hit comes before the cycle ends, the cycle restarts at its
 * strike frame, so a fast attacker shows a shortened swing. With no
 * `strikeFrame`, or before the first hit has landed (`swingAge` undefined),
 * the cycle simply loops on the animation clock `age`.
 */
export function attackRow(
  sheet: AnimatedSheet,
  swingAge: number | undefined,
  age: number,
  swing?: SwingTiming,
): number {
  const cycle = sheet.animations.attack;
  const strikeFrame = sheet.strikeFrame ?? swing?.strike;
  if (!cycle || strikeFrame === undefined || swingAge === undefined || !Number.isFinite(swingAge)) {
    return frameRow(sheet, "attack", age);
  }
  const strike = Math.min(Math.max(0, strikeFrame), cycle.count - 1);
  const step = Math.floor(Math.max(0, swingAge) / cycle.ticksPerFrame) + strike;
  if (step >= cycle.count) {
    // The juiced wind-up (feat/attack-juice-demo): the frames before the
    // strike, played into the next expected blow.
    const windUp =
      swing === undefined
        ? null
        : windUpFrame(swingAge, swing.period, strike, cycle.count, cycle.ticksPerFrame);
    return windUp === null ? frameRow(sheet, "idle", age) : cycle.first + windUp;
  }
  return cycle.first + step;
}

/**
 * When the next blow is expected, for the juiced wind-up: ticks from one hit
 * to the next, and a strike frame for a sheet that names none (a champion).
 */
export interface SwingTiming {
  readonly period: number;
  readonly strike?: number;
}

/**
 * The pixel rectangle of cell `(column, row)` in the sheet (`SPRITES.as:379-380`),
 * or, in a packed repaint, of that heading and frame where the packing put it.
 */
export function frameRect(sheet: AnimatedSheet, column: number, row: number): FrameRect {
  const packed = sheet.packedColumns;
  const cell = packed ? row * sheet.directions + column : 0;
  return {
    x: (packed ? cell % packed : column) * sheet.frameWidth,
    y: (packed ? Math.floor(cell / packed) : row) * sheet.frameHeight,
    width: sheet.frameWidth,
    height: sheet.frameHeight,
  };
}

/**
 * Where the cell's top-left goes relative to the monster's ground point:
 * minus the anchor (`SpriteData.as:27-28` with `CreepBase.as:135-136`;
 * `ChampionBase.as:242-243` for champions, already folded into the table).
 * A flyer adds `hoverOffset` to `y` on top of this.
 */
export function anchorOffset(sheet: MonsterSheet): Offset {
  return { x: -sheet.anchorX, y: -sheet.anchorY };
}

/**
 * Where a flyer's shadow cell's top-left goes relative to the ground point,
 * or null when the sheet draws no shadow.
 *
 * The shadow is copied into its own canvas at `(26 - anchorX, 36 - anchorY)`
 * (`SpriteData.as:27-28`, `SPRITES.as:339`, `:343`), and that canvas sits at
 * `(-21, -16)` for a creep (`CreepBase.as:123-124`) or `(-21, -26)` for a
 * champion (`ChampionBase.as:235-236`). The shadow stays on the ground; only
 * the body hovers.
 */
export function shadowOffset(sheet: MonsterSheet): Offset | null {
  if (sheet.shadow === null) return null;
  const shadow = MONSTER_SPRITES[sheet.shadow];
  if (!shadow) return null;
  const canvas = sheet.family === sheet.key ? CREEP_SHADOW_CANVAS : CHAMPION_SHADOW_CANVAS;
  return {
    x: canvas.x + FUBAR_X - shadow.anchorX,
    y: canvas.y + FUBAR_Y - shadow.anchorY,
  };
}

/**
 * The vertical offset a hovering flyer's body gets on top of `anchorOffset`,
 * negative meaning up the screen.
 *
 * `CreepBase.as:262-264`: `bob = sin(tick / 50) * 5`, the altitude is
 * `altitudeMax - bob`, and the body is drawn at `-altitude + bob`, so the
 * visible bob is twice the sine, twenty pixels peak to peak, one cycle every
 * `100 * PI` ticks.
 */
export function hoverOffset(tick: number, altitudeMax: number = FLYER_ALTITUDE["default"] ?? 108): number {
  const bob = Math.sin(tick / 50) * 5;
  return -(altitudeMax - bob) + bob;
}

/**
 * Where a flying champion's cell top sits relative to its ground point,
 * negative meaning up the screen (#206).
 *
 * `ChampionBase.as:1317-1322`: in the air, `bob = sin(frame / 50) * 5`, the
 * altitude is `108 - bob`, and the body goes to `-altitude - 36 + bob`, which
 * replaces the level's `offset_y`: -144 plus twice the sine, twenty pixels peak to
 * peak, the same height whatever the level. The cell's x keeps the offset.
 */
export function championFlightTop(tick: number): number {
  const bob = Math.sin(tick / 50) * 5;
  return -((FLYER_ALTITUDE["default"] ?? 108) - bob) - 36 + bob;
}

/** How high a creature hovers when it flies (`CreepBase.as:144-150`). */
export function flyerAltitude(creatureId: string): number {
  return FLYER_ALTITUDE[creatureId] ?? FLYER_ALTITUDE["default"] ?? 108;
}

/**
 * Sheets repainted for the revamp, by original file. Each is the original
 * layout drawn at four times the size (three for Korath 4, two for Korath 5
 * and 6, whose packed sheets would pass 8192 px at any more); the `@4x`,
 * `@3x` or `@2x` in the name is how Pixi knows the resolution, so the table's 1x cell rectangles still frame it. Art trial: the Pokey
 * (`gen-pokey-sprite.py`), the Teratorn (`gen-teratorn-sprite.py`) the Bolt (`gen-bolt-sprite.py`) and the Octo-ooze (`gen-octo-sprite.py`).
 * Remove an entry to go back to the original sheet; empty the table to
 * switch the trial off. A player with Classic look on gets every original.
 */
export const REPAINTED_SHEETS: Readonly<Record<string, string>> = {
  "monsters/14.v1.png": "monsters/teratorn-anim@4x.png", // Teratorn animated repaint (3 flap rows + 5 attack rows)
  "monsters/sprite.1.v1.png": "monsters/pokey-anim@4x.png", // Pokey animated repaint
  "monsters/sprite.3.v2.png": "monsters/bolt-anim@4x.png", // Bolt animated repaint
  "monsters/octoooze.png": "monsters/octo-anim@4x.png", // Octo-ooze animated repaint
  "monsters/fink.png": "monsters/fink-anim@4x.png", // Fink animated repaint
  "monsters/bandito.png": "monsters/bandito-anim@4x.png", // Bandito animated repaint
  "monsters/fang.png": "monsters/fang-anim@4x.png", // Fang animated repaint
  "monsters/eyera.png": "monsters/eyera-anim@4x.png", // Eye-ra animated repaint
  "monsters/ichi.png": "monsters/ichi-anim@4x.png", // Ichi animated repaint
  "monsters/sprite.12.v2.png": "monsters/dave-anim@4x.png", // D.A.V.E. animated repaint
  "monsters/sprite.12.gold.png": "monsters/dave-gold-anim@4x.png", // D.A.V.E. animated gold skin (same frames, gold tone)
  "monsters/crabatron.png": "monsters/crabatron-anim@4x.png", // Crabatron animated repaint
  "monsters/brain.v2.png": "monsters/brain-anim@4x.png", // Brain animated repaint (walk + attack; cloak = alpha)
  "monsters/sprite.11.v2.png": "monsters/projectx-anim@4x.png", // Project X animated repaint
  "monsters/13.png": "monsters/wormzer-anim@4x.png", // Wormzer animated repaint
  "monsters/zafreeti.v2.png": "monsters/zafreeti-anim@4x.png", // Zafreeti animated repaint
  "monsters/vorg_anim.png": "monsters/vorg-anim@4x.png", // Vorg animated repaint (3 flap rows + 5 attack rows)
  "monsters/slimeattikus_anim.png": "monsters/slimeattikus-anim@4x.png", // Slimeattikus animated repaint
  "monsters/slimeattikusmini_anim.png": "monsters/slimeattikusmini-anim@4x.png", // mini slime animated repaint (same frames scaled)
  "monsters/rezghul.png": "monsters/rezghul-anim@4x.png", // Rezghul animated repaint (glide walk + attack, tail knob)
  "monsters/spurtz.png": "monsters/spurtz-anim@4x.png", // Spurtz (Inferno IC1) animated repaint (32 headings, hop walk + attack)
  "monsters/zagnoid.png": "monsters/zagnoid-anim@4x.png", // Zagnoid (Inferno IC2) animated repaint (30 headings, crawl + claw attack)
  "monsters/malphus.png": "monsters/malphus-anim@4x.png", // Malphus (Inferno IC3) animated repaint (30 headings, scuttle + slash attack)
  "monsters/valgos.png": "monsters/valgos-anim@4x.png", // Valgos (Inferno IC4) animated repaint (30 headings, plod + bite attack)
  "monsters/balthazar.png": "monsters/balthazar-anim@4x.png", // Balthazar (Inferno IC5) animated repaint (30 headings, wing beat + bite attack)
  "monsters/grokus.v2.png": "monsters/grokus-anim@4x.png", // Grokus (Inferno IC6) animated repaint (30 headings, tentacle crawl + slam attack)
  "monsters/sabnox.png": "monsters/sabnox-anim@4x.png", // Sabnox (Inferno IC7) animated repaint (30 headings, salamander walk + spit attack)
  "monsters/wormzer.png": "monsters/kingwormzer-anim@4x.png", // King Wormzer (Inferno IC8) animated repaint (30 headings, waddle + drill slam)
  "monsters/gobbard.png": "monsters/gobbard-anim@4x.png", // Gobbard (Inferno IC9, beta 12) 3D render (gobbardSprites.ts), 30 headings, walk + lob + animated idle, ground shadow
  "monsters/gobbard-blob-classic.png": "monsters/gobbard-blob@4x.png", // Gobbard's magma blob in flight (gobbardSprites.ts), 8 spin frames
  "monsters/ape_1.png": "monsters/ape_1-repaint@4x.png", // Gorgo level 1 repaint (all 16 headings, idle + walk + attack)
  "monsters/fly_1.png": "monsters/fly_1-repaint@4x.png", // Fomor level 1 repaint (all 16 headings, idle + walk)
  "monsters/dragon_1.png": "monsters/dragon_1-repaint@4x.png", // Drull level 1 repaint (all 16 headings painted, idle + walk + attack)
  "monsters/ape_2.png": "monsters/ape_2-repaint@4x.png", // Gorgo level 2 repaint (all 16 headings, idle + walk + attack)
  "monsters/dragon_2.png": "monsters/dragon_2-repaint@4x.png", // Drull level 2 repaint (all 16 headings painted, idle + walk + attack)
  "monsters/fly_2.png": "monsters/fly_2-repaint@4x.png", // Fomor level 2 repaint (all 16 headings, idle + walk)
  "monsters/ape_3.png": "monsters/ape_3-repaint@4x.png", // Gorgo level 3 repaint (all 16 headings, idle + walk + attack)
  "monsters/dragon_3.png": "monsters/dragon_3-repaint@4x.png", // Drull level 3 repaint (all 16 headings painted, idle + walk + attack)
  "monsters/fly_3.png": "monsters/fly_3-repaint@4x.png", // Fomor level 3 repaint (all 16 headings painted, standing + wing beat)
  "monsters/ape_4.png": "monsters/ape_4-repaint@4x.png", // Gorgo level 4 repaint (all 16 headings, idle + walk + attack)
  "monsters/dragon_4.png": "monsters/dragon_4-repaint@4x.png", // Drull level 4 repaint (all 16 headings, idle + walk + attack)
  "monsters/fly_4.png": "monsters/fly_4-repaint@4x.png", // Fomor level 4 repaint (all 16 headings, standing + wing beat)
  "monsters/ape_5.png": "monsters/ape_5-repaint@4x.png", // Gorgo level 5 repaint (all 16 headings, idle + walk + attack)
  "monsters/dragon_5.png": "monsters/dragon_5-repaint@4x.png", // Drull level 5 repaint (all 16 headings, idle + walk + attack)
  "monsters/fly_5.png": "monsters/fly_5-repaint@4x.png", // Fomor level 5 repaint (all 16 headings, standing + wing beat)
  "monsters/ape_6.png": "monsters/ape_6-repaint@4x.png", // Gorgo level 6 repaint (all 16 headings, idle + walk + attack)
  "monsters/dragon_6.png": "monsters/dragon_6-repaint@4x.png", // Drull level 6 repaint (all 16 headings, idle + walk + attack)
  "monsters/fly_6.png": "monsters/fly_6-repaint@4x.png", // Fomor level 6 repaint (all 16 headings, standing + wing beat)
  "monsters/krallen_1_rev_65.png": "monsters/krallen_1_rev_65-repaint@4x.png", // Krallen look 1 repaint (all 16 headings, run + attack, ground shadow)
  "monsters/krallen_2_rev_65.png": "monsters/krallen_2_rev_65-repaint@4x.png", // Krallen look 2 repaint (all 16 headings, run + attack, ground shadow)
  "monsters/krallen_3_rev_65.png": "monsters/krallen_3_rev_65-repaint@4x.png", // Krallen look 3 repaint (all 16 headings, run + attack, ground shadow)
  "monsters/korath_1.png": "monsters/korath_1-repaint@4x.png", // Korath level 1 repaint (all 16 headings, walk + attack, ground shadow)
  "monsters/korath_2.png": "monsters/korath_2-repaint@4x.png", // Korath level 2 repaint (all 16 headings, walk + attack, ground shadow)
  "monsters/korath_3.png": "monsters/korath_3-repaint@4x.png", // Korath level 3 repaint (all 16 headings, walk + attack, ground shadow)
  "monsters/korath_4.png": "monsters/korath_4-repaint@3x.png", // Korath level 4 repaint at 3x (at 4x it was 9840 px tall), walk + attack, ground shadow
  "monsters/korath_5.png": "monsters/korath_5-repaint@2x.png", // Korath level 5 repaint at 2x, packed (REPAINT_LAYOUTS), walk + attack + stomp
  "monsters/korath_6.png": "monsters/korath_6-repaint@2x.png", // Korath level 6 repaint at 2x, packed (REPAINT_LAYOUTS), walk + attack + stomp
  "monsters/krampus_1.png": "monsters/krampus_1-anim@2x.png", // Krampus (G6, frost tribe) level 1 at 2x (krampusSprites.ts), 8 headings, walk + attack + stomp, ground shadow
  "monsters/krampus_2.png": "monsters/krampus_2-anim@2x.png", // Krampus (G6, frost tribe) level 2 at 2x (krampusSprites.ts), 8 headings, walk + attack + stomp, ground shadow
  "monsters/krampus_3.png": "monsters/krampus_3-anim@2x.png", // Krampus (G6, frost tribe) level 3 at 2x (krampusSprites.ts), 8 headings, walk + attack + stomp, ground shadow
  "monsters/krampus_4.png": "monsters/krampus_4-anim@2x.png", // Krampus (G6, frost tribe) level 4 at 2x (krampusSprites.ts), 8 headings, walk + attack + stomp, ground shadow
  "monsters/krampus_5.png": "monsters/krampus_5-anim@2x.png", // Krampus (G6, frost tribe) level 5 at 2x (krampusSprites.ts), 8 headings, walk + attack + stomp, ground shadow
  "monsters/krampus_6.png": "monsters/krampus_6-anim@2x.png", // Krampus (G6, frost tribe) level 6 at 2x (krampusSprites.ts), 8 headings, walk + attack + stomp, ground shadow
};

/** Whether a sheet URL names a high-resolution sheet (`name@4x.png`, `name@3x.png`, `name@1.5x.png?v=…`). */
export const isHighResolutionSheet = (url: string): boolean => /@\d+(\.\d+)?x\.\w+(\?.*)?$/.test(url);

/**
 * The URL the sheet is served from: `/assets/monsters/<file>`, or, unless the
 * Classic look is on, its repaint in the copy the Quality setting asks for
 * (`game/quality.ts`; the Medium copy at most on a phone or tablet), stepped down to a smaller copy where that one is
 * bigger than this device's graphics card holds (given a sheet, whose size
 * says), with that file's version so a repaint is fetched afresh
 * (`sheetVersions.ts`).
 */
export function sheetUrl(sheet: MonsterSheet | string): string {
  const file = typeof sheet === "string" ? sheet : sheet.file;
  const skin = typeof sheet === "string" ? undefined : sheetSkin(sheet);
  const repaint = modernSheet(file);
  if (!repaint) return `${ASSET_ROOT}${skin ? skinFile(file, skin) : file}`;
  // Never above Medium on a phone or tablet, by either way of asking.
  const level = monsterSheetLevel();
  const copy =
    typeof sheet === "string"
      ? sheetAtQuality(repaint, level)
      : sheetForDevice(repaint, withLayout(sheet), undefined, level);
  return versionedUrl(copy, skin);
}

/** A copy's URL with its version; a skin's copy (`monsters/frost/...`) is its own file, unversioned until it changes. */
const versionedUrl = (copy: string, skin?: MonsterSkin): string => {
  if (skin) return `${ASSET_ROOT}${skinFile(copy, skin)}`;
  const version = SHEET_VERSIONS[copy];
  return `${ASSET_ROOT}${copy}${version ? `?v=${version}` : ""}`;
};

/**
 * The Modern look's sheet for an original file: a 3D champion's render
 * (`champ3dSwitch.ts`; `?champ3d=0` in `search`, the page's query string,
 * turns them off), a 3D monster's in the development trial
 * (`monsters3dTrial.ts`, `?monsters3d=1`), else its painting
 * (`REPAINTED_SHEETS`). Undefined on the
 * Classic look and where Flash's sheet is drawn.
 */
export const modernSheet = (file: string, search?: string): string | undefined => {
  if (classicLook()) return undefined;
  const render =
    gorgo3dSheet(file, search) ??
    fomor3dSheet(file, search) ??
    korath3dSheet(file, search) ??
    krallen3dSheet(file, search) ??
    drull3dSheet(file, search) ??
    krampus3dSheet(file, search) ??
    monsters3dSheet(file, search);
  return render ?? REPAINTED_SHEETS[file];
};

/**
 * The small copy of a painted sheet to draw while the one {@link sheetUrl}
 * names is still downloading: its 1x copy (Low's), about a sixteenth of a
 * `@4x` painting's bytes, so on a slow line a raid's monsters show as
 * themselves, if softer, rather than as squares. Null when there is nothing
 * smaller to stand in: the Classic look, a sheet with no painting, or a
 * painting already fetched as its 1x copy.
 */
export function sheetStandInUrl(sheet: MonsterSheet): string | null {
  const repaint = modernSheet(sheet.file);
  if (!repaint) return null;
  const copies = sheetCopies(repaint);
  if (!copies) return null;
  const standIn = versionedUrl(copies.low, sheetSkin(sheet));
  return standIn === sheetUrl(sheet) ? null : standIn;
}
