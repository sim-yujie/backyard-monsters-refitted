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

/** A monster with today's twelve rows: its painting's 1x cell and anchor, plus the idle rows. */
const walker = (sheet: string, frameWidth: number, frameHeight: number, anchorX: number, anchorY: number): Trial => ({
  sheet: `monsters/${sheet}-3d@4x.png`,
  layout: { frameWidth, frameHeight, anchorX, anchorY, rows: 20, strikeFrame: 2, animations: WALKER },
});

/** A flyer with today's eight rows (wing beat, attack); the added rows are the monster standing in its pen. */
const flapper = (sheet: string, frameWidth: number, frameHeight: number, anchorX: number, anchorY: number): Trial => ({
  sheet: `monsters/${sheet}-3d@4x.png`,
  layout: {
    frameWidth,
    frameHeight,
    anchorX,
    anchorY,
    rows: 16,
    strikeFrame: 2,
    animations: {
      idle: { first: 8, count: IDLE_FRAMES, ticksPerFrame: IDLE_TICKS },
      walk: { first: 0, count: 3, ticksPerFrame: 3 },
      landed: { first: 8, count: 1, ticksPerFrame: 8 },
      attack: { first: 3, count: 5, ticksPerFrame: 4 },
    },
  },
});

/** For a sheet with more columns than the Flash one it replaces (the painting's `columns`). */
const withColumns = (trial: Trial, columns: number): Trial => ({ ...trial, layout: { ...trial.layout, columns } });

/** By the original (Flash) file, as `REPAINTED_SHEETS`. */
export const MONSTERS_3D: Readonly<Record<string, Trial>> = {
  "monsters/sprite.1.v1.png": walker("pokey", 36, 29, 14, 22), // C1
  "monsters/sprite.12.v2.png": walker("dave", 77, 60, 33, 41), // C12
  "monsters/14.v1.png": flapper("teratorn", 40, 44, 21, 24), // C14
  "monsters/bandito.png": walker("bandito", 41, 40, 17, 29), // C7
  "monsters/fink.png": walker("fink", 46, 42, 21, 31), // C4
  "monsters/eyera.png": walker("eye-ra", 40, 32, 18, 24), // C5
  "monsters/octoooze.png": walker("octo-ooze", 55, 36, 27, 23), // C2
  "monsters/ichi.png": walker("ichi", 47, 38, 21, 29), // C6
  "monsters/sprite.3.v2.png": walker("bolt", 42, 38, 13, 30), // C3
  "monsters/slimeattikus_anim.png": walker("slimeattikus", 64, 48, 34, 32), // C17
  "monsters/slimeattikusmini_anim.png": walker("slimeattikus-mini", 40, 32, 20, 22), // C18
  "monsters/fang.png": walker("fang", 46, 42, 22, 30), // C8
  "monsters/brain.v2.png": walker("brain", 46, 38, 22, 25), // C9
  "monsters/sprite.11.v2.png": walker("project-x", 68, 47, 34, 34), // C11
  "monsters/vorg_anim.png": flapper("vorg", 52, 56, 32, 46), // C16
  "monsters/crabatron.png": walker("crabatron", 57, 39, 25, 30), // C10
  "monsters/zafreeti.v2.png": walker("zafreeti", 76, 88, 38, 47), // C15
  "monsters/rezghul.png": walker("rezghul", 64, 56, 34, 49), // C19
  "monsters/13.png": walker("wormzer", 56, 41, 27, 31), // C13
  "monsters/spurtz.png": withColumns(walker("spurtz", 36, 42, 18, 26), 32), // IC1
  "monsters/zagnoid.png": walker("zagnoid", 76, 58, 32, 38), // IC2
  "monsters/malphus.png": walker("malphus", 63, 47, 31, 27), // IC3
  "monsters/grokus.v2.png": walker("grokus", 68, 51, 33, 30), // IC6
  "monsters/balthazar.png": walker("balthazar", 68, 65, 34, 38.5), // IC5
  "monsters/sabnox.png": walker("sabnox", 58, 48, 29, 29), // IC7
  "monsters/valgos.png": walker("valgos", 67, 44, 17, 25), // IC4
  "monsters/sprite.12.gold.png": walker("dave-gold", 77, 60, 33, 41), // C12Gold
  "monsters/wormzer.png": walker("king-wormzer", 68, 56, 34, 33), // IC8
};

/** The same table as layouts by file, the shape `applyLayout` takes. */
export const MONSTERS_3D_LAYOUTS: Readonly<Record<string, SheetLayoutOverride>> = Object.fromEntries(
  Object.entries(MONSTERS_3D).map(([file, trial]) => [file, trial.layout]),
);

/** A walker's battle file: without the eight idle rows, so as big as its painting, and it stands as the painting does. */
const battle = (name: string, trial: Trial): Trial => ({
  sheet: `monsters/${name}-3d-battle@4x.png`,
  layout: { ...trial.layout, rows: 12, animations: { ...WALKER, idle: { first: 0, count: 1, ticksPerFrame: 8 } } },
});

/**
 * A trial to save graphics memory (`?monsters3d=lean`): these monsters from their battle files (`art3d/monsters/kit/battle.py`).
 * A pen would ask for the full file.
 */
const LEAN: Readonly<Record<string, Trial>> = {
  "monsters/sprite.1.v1.png": battle("pokey", walker("pokey", 36, 29, 14, 22)),
  "monsters/fink.png": battle("fink", walker("fink", 46, 42, 21, 31)),
  "monsters/zafreeti.v2.png": battle("zafreeti", walker("zafreeti", 76, 88, 38, 47)),
};
const LEAN_LAYOUTS: Readonly<Record<string, SheetLayoutOverride>> = {
  ...MONSTERS_3D_LAYOUTS,
  ...Object.fromEntries(Object.entries(LEAN).map(([file, trial]) => [file, trial.layout])),
};

type Mode = "off" | "on" | "lean";
const pageSearch = (): string => (typeof location === "undefined" ? "" : location.search);
let asked: { search: string; mode: Mode } = { search: "", mode: "off" };

const mode = (search: string): Mode => {
  if (!import.meta.env?.DEV) return "off";
  if (search !== asked.search) {
    const value = new URLSearchParams(search).get("monsters3d");
    asked = { search, mode: value === "1" ? "on" : value === "lean" ? "lean" : "off" };
  }
  return asked.mode;
};

/** Whether the 3D monsters are drawn: a development build whose address says `?monsters3d=1` (or `lean`). */
export const monsters3dOn = (search: string = pageSearch()): boolean => mode(search) !== "off";

/** A monster's 3D sheet for its original file when the switch is on; else undefined. */
export const monsters3dSheet = (file: string, search: string = pageSearch()): string | undefined => {
  const now = mode(search);
  if (now === "off") return undefined;
  return ((now === "lean" ? LEAN[file] : undefined) ?? MONSTERS_3D[file])?.sheet;
};

/** The 3D sheets' layouts when the switch is on and this file has one; else undefined. */
export const monsters3dLayouts = (file: string): Readonly<Record<string, SheetLayoutOverride>> | undefined => {
  const now = mode(pageSearch());
  if (now === "off" || !MONSTERS_3D[file]) return undefined;
  return now === "lean" ? LEAN_LAYOUTS : MONSTERS_3D_LAYOUTS;
};
