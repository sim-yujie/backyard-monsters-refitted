import type { MonsterAnimation, RowCycle } from "./monsterSpriteData";
import type { SheetLayoutOverride } from "./monsterSprites";

/**
 * Normal monsters in 3D, a trial for development builds: `?monsters3d=1` in
 * the address draws the monsters below from sheets rendered in Blender
 * (`art3d/monsters`), in place of their painted Modern sheets. Off without the
 * switch, always off in a released build, and never on the Classic look.
 *
 * The sheets keep today's layout (cells, anchor, headings, and every row in
 * its place) and add eight rows of living idle after it. A frost monster has
 * no 3D copy yet, so don't combine the switch with a frost fight.
 */

interface Trial {
  /** The rendered sheet (High quality; `@2x` and 1x copies beside it). */
  readonly sheet: string;
  /** The painting's cell, anchor and rows, plus the idle rows. */
  readonly layout: SheetLayoutOverride;
}

const IDLE_FRAMES = 8;
/** 80 ticks a second: a 1.6 s breath. */
const IDLE_TICKS = 16;

const WALKER: Readonly<Partial<Record<MonsterAnimation, RowCycle>>> = {
  idle: { first: 12, count: IDLE_FRAMES, ticksPerFrame: IDLE_TICKS },
  walk: { first: 1, count: 6, ticksPerFrame: 8 },
  attack: { first: 7, count: 5, ticksPerFrame: 4 },
};

/** By the original (Flash) file, as `REPAINTED_SHEETS`. */
export const MONSTERS_3D: Readonly<Record<string, Trial>> = {
  // Pokey (C1)
  "monsters/sprite.1.v1.png": {
    sheet: "monsters/pokey-3d@4x.png",
    layout: { frameWidth: 36, frameHeight: 29, anchorX: 14, anchorY: 22, rows: 20, strikeFrame: 2, animations: WALKER },
  },
  // D.A.V.E. (C12)
  "monsters/sprite.12.v2.png": {
    sheet: "monsters/dave-3d@4x.png",
    layout: { frameWidth: 77, frameHeight: 60, anchorX: 33, anchorY: 41, rows: 20, strikeFrame: 2, animations: WALKER },
  },
  // Teratorn (C14): flaps in the air; the added rows are the bird perched in its pen.
  "monsters/14.v1.png": {
    sheet: "monsters/teratorn-3d@4x.png",
    layout: {
      frameWidth: 40,
      frameHeight: 44,
      anchorX: 21,
      anchorY: 24,
      rows: 16,
      strikeFrame: 2,
      animations: {
        idle: { first: 8, count: IDLE_FRAMES, ticksPerFrame: IDLE_TICKS },
        walk: { first: 0, count: 3, ticksPerFrame: 3 },
        landed: { first: 8, count: 1, ticksPerFrame: 8 },
        attack: { first: 3, count: 5, ticksPerFrame: 4 },
      },
    },
  },
};

/** The same table as layouts by file, the shape `applyLayout` takes. */
export const MONSTERS_3D_LAYOUTS: Readonly<Record<string, SheetLayoutOverride>> = Object.fromEntries(
  Object.entries(MONSTERS_3D).map(([file, trial]) => [file, trial.layout]),
);

const pageSearch = (): string => (typeof location === "undefined" ? "" : location.search);
let asked: { search: string; on: boolean } = { search: "", on: false };

/** Whether the 3D monsters are drawn: a development build whose address says `?monsters3d=1`. */
export const monsters3dOn = (search: string = pageSearch()): boolean => {
  if (!import.meta.env?.DEV) return false;
  if (search !== asked.search) asked = { search, on: new URLSearchParams(search).get("monsters3d") === "1" };
  return asked.on;
};

/** A monster's 3D sheet for its original file when the switch is on; else undefined. */
export const monsters3dSheet = (file: string, search?: string): string | undefined =>
  monsters3dOn(search) ? MONSTERS_3D[file]?.sheet : undefined;

/** The 3D sheets' layouts when the switch is on and this file has one; else undefined. */
export const monsters3dLayouts = (file: string): Readonly<Record<string, SheetLayoutOverride>> | undefined =>
  monsters3dOn() && MONSTERS_3D[file] ? MONSTERS_3D_LAYOUTS : undefined;
