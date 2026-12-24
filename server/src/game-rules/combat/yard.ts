import { GRID_COST } from "./combatStatsData.js";
import {
  FROSTMAW_FOOTPRINT,
  FROSTMAW_TOWER_TYPES,
  ICE_SPIKE_TRAP_TYPE,
  RIME_WALL_TYPE,
} from "./frostmaw.js";
import { ROOT_FOOTPRINT, ROOT_TOWER_TYPE } from "./brukkarg.js";
import {
  HARVESTER_TYPES,
  hpLadder,
  isTower,
  maxHp,
  outpostHarvesterStock,
  runeLevelOf,
  trapStats,
} from "./stats.js";
import { numberOf } from "./types.js";
import type {
  BuildingHealthMap,
  CombatBuildingData,
  CombatBuildingDataMap,
  CombatTargetKind,
  ResourceAmounts,
} from "./types.js";

/**
 * The yard a battle is fought over, and the geometry every other file reads.
 *
 * `types.ts` already turns a save's two building maps into the shape the Phase
 * A audit reads: id, type, level, position, health, and nothing else, because
 * an audit never asks where a building's edges are. A simulation does. This
 * file is the second projection of the same `buildingdata`: an id-sorted array
 * of {@link EngineBuilding}, each carrying its class, its footprint, its
 * cartesian position and the mutable state a battle changes.
 *
 * The two live side by side rather than one wrapping the other because they
 * answer to different masters. `CombatYard` must reproduce what the *client*
 * saved, absences and all; `EngineYard` must reproduce what the client
 * *simulated*. The engine's result is fed back through `damagePercent()` over a
 * `CombatYard`, so the percentage rule still has exactly one implementation
 * (`docs/design/server-combat.md` §3.1).
 *
 * ## The coordinate spaces
 *
 * A save's `X` and `Y` are already cartesian yard units. `BFOUNDATION.Export`
 * writes `GRID.FromISO(_mc.x, _mc.y)` (`client/scripts/BFOUNDATION.as:2968-2972`)
 * and loading puts the building back on screen at `GRID.ToISO(X, Y)`
 * (`:3040`, `:3050`). Flash's pathing grid, tower range, splash, traps and
 * Eye-ra's blast all work in this cartesian space, each by running a screen
 * position through `PATHING.FromISO`
 * (`client/scripts/com/monsters/pathing/PATHING.as:93-97`, `:677-681`;
 * `client/scripts/Targeting.as:208`, `:236-241`). A creep's position in the
 * engine is in the same units, so none of those tests converts anything.
 *
 * Screen space — a building's `_mc` and a creep's `_tmpPoint` — is
 * {@link screenOf} of it. A tower's circle of range in yard units is therefore
 * a 2:1 ellipse on screen, which is what the Yard Planner's range rings draw.
 *
 * A creep's own reach is the other way round. Flash measures how far a creep
 * or champion can hit from, how close a flyer has to get and how close a
 * defender closes in on screen, between `_tmpPoint` and the building's
 * `_position` (`CreepBase.as:735-741`, `:1543`; `ChampionBase.as:428-429`,
 * `:662`), so those are circles on screen: {@link screenDistanceSquared}.
 *
 * Every building carries its stored `x`/`y` and `cx`/`cy`, the anchor the
 * grid, tower range and traps use. Flash's anchor was `PATHING.FromISO(_mc)`:
 * the stored point after a round trip through the screen, which can sit one
 * unit off it because `GRID.ToISO` floors and `PATHING.FromISO` truncates.
 * Here it is the stored X/Y itself, for walls since patch 7.9 and every
 * building since 8.3 (see {@link buildEngineYard}).
 *
 * ## Fidelity notes
 *
 * 1. **One projection, not two.** The client has two `FromISO` implementations
 *    that disagree by rounding: `PATHING.FromISO` truncates towards zero
 *    (`PATHING.as:677-681`) and `GRID.FromISO` rounds up
 *    (`client/scripts/GRID.as:141-145`), and the client calls one or the other
 *    depending on which class is asking — `Targeting.CreepCellAdd` uses
 *    `GRID`'s (`client/scripts/Targeting.as:44`) while
 *    `Targeting.getCreepsInRange` uses `PATHING`'s (`:208`). The engine uses
 *    `PATHING`'s everywhere. The difference is at most one yard unit, a
 *    twentieth of the narrowest footprint, but it means a creep exactly on a
 *    range boundary can be picked here and not in Flash.
 * 2. **Countdowns are not read.** A building under construction, upgrade or
 *    fortification cannot fire (`client/scripts/BTOWER.as:159-161`), but the
 *    countdown fields are advanced to the reference point by `referenceYard()`
 *    before the audit or the replay sees them (§2.1), so a yard handed to the
 *    engine is already current. Nothing here re-derives them.
 * 3. **Armour is not modelled.** `modifyHealth` scales a hit by `1 - armor`
 *    after fortification (`BFOUNDATION.as:511`), but no props entry in the
 *    Map Room 2 table sets one and the generator extracts none, so the engine
 *    passes 0 and `fortifiedDamage()` reduces to the fortification term.
 */

/** The `_class` string a props entry carries, which decides targeting. */
export type BuildingClass =
  | "resource"
  | "special"
  | "mushroom"
  | "wall"
  | "tower"
  | "trap"
  | "enemy"
  | "taunt"
  | "immovable"
  | "cage"
  | "decoration"
  | "placeholder";

/** `[from, from + 1, …, to]`, so the class table below reads as a range. */
const span = (from: number, to: number): number[] => {
  const out: number[] = [];
  for (let value = from; value <= to; value += 1) out.push(value);
  return out;
};

/**
 * Every building type, grouped by the `_class` its props entry declares.
 *
 * Transcribed from the per-type comments the combat stats generator writes into
 * `combatStatsData.ts` — each `GRID_COST` and `BUILDING_HP` row names its class
 * — which read it out of `client/scripts/YARD_PROPS.as`. `yard.test.ts`
 * re-parses those comments and fails if this table stops agreeing with them, so
 * the transcription cannot drift away from the generated file.
 *
 * The class matters four times over: `findTarget` skips `decoration`,
 * `immovable` and `enemy` outright (`MonsterBase.as:1072-1085`), a `targetGroup`
 * 2 creep deals double to a `wall` and a `targetGroup` 4 creep double to a
 * `tower` (`CreepBase.as:884-894`), the damage percentage excludes `wall` and
 * `mushroom` from both of its sums (`BFOUNDATION.as:444-451`), and only a
 * `wall` registers as a pathing blocker (`client/scripts/BWALL.as:11-13`).
 */
const CLASS_MEMBERS: Readonly<Record<BuildingClass, readonly number[]>> = {
  resource: [1, 2, 3, 4],
  special: [
    5, 6, 8, 9, 10, 11, 12, 13, 14, 15, 16, 19, 26, 51, 112, 113, 116, 119, 133, 134, 140,
    150,
  ],
  mushroom: [7],
  wall: [17, 18],
  tower: [20, 21, 22, 23, 25, 115, 118, 128, 129, 130, 132, 136, 137, 138, 151],
  trap: [24, 117],
  enemy: [27, 127],
  taunt: [52],
  immovable: [53, 54],
  cage: [114, 139],
  decoration: [...span(28, 50), ...span(55, 111), 120, 121, 131, 135],
  placeholder: span(122, 126),
};

/**
 * The Frostmaw defences' classes (`frostmaw.ts`): five towers, a wall and a
 * trap. Kept apart from {@link CLASS_MEMBERS}, which `yard.test.ts` checks
 * against the generated file's comments, where they have no row.
 */
const FROSTMAW_CLASS: Readonly<Record<number, BuildingClass>> = (() => {
  const table: Record<number, BuildingClass> = {};
  for (const type of FROSTMAW_TOWER_TYPES) table[type] = "tower";
  table[RIME_WALL_TYPE] = "wall";
  table[ICE_SPIKE_TRAP_TYPE] = "trap";
  // Brukkarg's Root Tower (`brukkarg.ts`) has no row there either.
  table[ROOT_TOWER_TYPE] = "tower";
  return table;
})();

const CLASS_OF: Readonly<Record<number, BuildingClass>> = (() => {
  const table: Record<number, BuildingClass> = {};
  for (const name of Object.keys(CLASS_MEMBERS) as BuildingClass[]) {
    for (const type of CLASS_MEMBERS[name]) table[type] = name;
  }
  return table;
})();

/** The props `_class` of a building type; an unknown type reads as scenery. */
export const buildingClass = (type: number): BuildingClass =>
  CLASS_OF[type] ?? FROSTMAW_CLASS[type] ?? "decoration";

/**
 * Whether this type registers on the pathing grid as something to walk into.
 *
 * `BWALL` is the only class that calls `PATHING.RegisterBuilding`
 * (`client/scripts/BWALL.as:11-13`, `:30`), so a wall is the only building a
 * path is cut short by; everything else is walked around or through, priced by
 * its cost rectangles alone.
 */
export const blocksPathing = (type: number): boolean => buildingClass(type) === "wall";

/**
 * Whether a building belongs to `BASE._buildingsMain`, the pool group 1 uses.
 *
 * `BFOUNDATION.Place` files a building by class (`BFOUNDATION.as:1926-1946`):
 * a wall goes to `_buildingsWalls` alone, a trap to `_buildingsTowers` alone, a
 * tower to both `_buildingsTowers` and `_buildingsMain`, a gift or taunt to
 * `_buildingsGifts`, a cage nowhere, and everything else to `_buildingsMain`.
 * `findTarget`'s fall-through then filters that pool down again, dropping
 * `decoration`, `immovable` and `enemy` (`MonsterBase.as:1073-1085`).
 *
 * The consequence is worth spelling out, because it drives the whole shape of a
 * battle: **a creep never chooses a wall**. It walks at something behind the
 * wall and the pathing grid hands it the wall that is in the way
 * (`grid.ts`, `PATHING.as:445-452`). Only a `targetGroup` 2 specialist picks
 * one on purpose.
 */
export const isMainTarget = (kind: BuildingClass): boolean =>
  kind === "resource" || kind === "special" || kind === "tower" || kind === "placeholder";

/** A footprint in yard units. */
export interface Footprint {
  readonly w: number;
  readonly h: number;
}

/**
 * The `_footprint[0]` rectangle of every type a battle can touch.
 *
 * Transcribed from `server/src/game-data/buildingFootprints.ts`, itself derived
 * from `docs/specs/base-building.md` §2 and the generated art extract;
 * `yard.test.ts` asserts every row against it. Only the 52 non-decoration types
 * are carried, because a decoration is never a target and never blocks: an
 * absent type falls back to its pathing rectangle and then to the 40 x 40
 * default `buildingFootprints.ts` uses. The last, 150, is this project's own
 * Observatory, 100 x 100 like the Hatchery Control Center.
 */
const FOOTPRINTS: Readonly<Record<number, Footprint>> = {
  1: { w: 70, h: 70 },
  2: { w: 70, h: 70 },
  3: { w: 70, h: 70 },
  4: { w: 70, h: 70 },
  5: { w: 90, h: 90 },
  6: { w: 80, h: 80 },
  7: { w: 30, h: 30 },
  8: { w: 100, h: 100 },
  9: { w: 80, h: 80 },
  10: { w: 100, h: 100 },
  11: { w: 90, h: 90 },
  12: { w: 70, h: 70 },
  13: { w: 100, h: 100 },
  14: { w: 130, h: 130 },
  15: { w: 160, h: 160 },
  16: { w: 100, h: 100 },
  17: { w: 20, h: 20 },
  18: { w: 20, h: 20 },
  19: { w: 80, h: 80 },
  20: { w: 70, h: 70 },
  21: { w: 70, h: 70 },
  22: { w: 90, h: 90 },
  23: { w: 70, h: 70 },
  24: { w: 20, h: 20 },
  25: { w: 70, h: 70 },
  26: { w: 100, h: 100 },
  27: { w: 140, h: 140 },
  // The Christmas present (beta 13), this project's own, sized as the Trojan Horse.
  171: { w: 140, h: 140 },
  51: { w: 90, h: 90 },
  52: { w: 40, h: 40 },
  53: { w: 10, h: 10 },
  54: { w: 10, h: 10 },
  112: { w: 130, h: 130 },
  113: { w: 80, h: 80 },
  114: { w: 160, h: 160 },
  115: { w: 70, h: 70 },
  116: { w: 100, h: 100 },
  117: { w: 20, h: 20 },
  118: { w: 70, h: 70 },
  119: { w: 100, h: 100 },
  127: { w: 190, h: 160 },
  128: { w: 160, h: 160 },
  129: { w: 70, h: 70 },
  130: { w: 70, h: 70 },
  132: { w: 70, h: 70 },
  133: { w: 100, h: 100 },
  134: { w: 100, h: 100 },
  136: { w: 70, h: 70 },
  137: { w: 70, h: 70 },
  138: { w: 130, h: 130 },
  139: { w: 130, h: 130 },
  140: { w: 130, h: 130 },
  150: { w: 100, h: 100 },
  151: { w: 70, h: 70 },
};

/** The 40 x 40 `DEFAULT_FOOTPRINT` of `server/src/game-data/buildingFootprints.ts`. */
export const DEFAULT_FOOTPRINT: Footprint = { w: 40, h: 40 };

/**
 * The two classes whose footprint differs on an Inferno yard
 * (`BASE.isInfernoMainYardOrOutpost`): the Under Hall, 160 against the Town
 * Hall's 130 (`client/scripts/BUILDING14.as:18`), and the Inferno Academy, 80
 * against 100 (`client/scripts/BUILDING26.as:22`).
 */
const INFERNO_FOOTPRINTS: Readonly<Record<number, Footprint>> = {
  14: { w: 160, h: 160 },
  26: { w: 80, h: 80 },
};

/**
 * A type's footprint, falling back to its pathing rectangle then the default.
 * On an Inferno yard the Under Hall and Academy take their Inferno sizes.
 */
export const footprintOf = (type: number, kind: CombatTargetKind = "main"): Footprint => {
  const inferno = kind === "inferno" ? INFERNO_FOOTPRINTS[type] : undefined;
  if (inferno) return inferno;
  const known = FOOTPRINTS[type];
  if (known) return known;
  const frost = FROSTMAW_FOOTPRINT[type];
  if (frost) return { w: frost, h: frost };
  if (type === ROOT_TOWER_TYPE) return { w: ROOT_FOOTPRINT, h: ROOT_FOOTPRINT };
  const rect = GRID_COST[type]?.[0];
  if (rect) return { w: rect[2], h: rect[3] };
  return DEFAULT_FOOTPRINT;
};

/* ── Coordinates ──────────────────────────────────────────────────────────── */

/** A point in yard units, or on screen where a name says so. */
export interface Cart {
  readonly x: number;
  readonly y: number;
}

/**
 * A screen point to yard units.
 *
 * `PATHING.FromISO` (`PATHING.as:677-681`), whose two locals are declared `int`,
 * so each component truncates towards zero (and a -0 is written as 0).
 */
export const fromIso = (x: number, y: number): Cart => ({
  x: Math.trunc(x * 0.5 + y) + 0,
  y: Math.trunc(y - x * 0.5) + 0,
});

/**
 * Where a creep stands for a range test: `PATHING.FromISO(_tmpPoint)`
 * (`Targeting.as:236`). A creep's engine position is the exact yard point of
 * its screen position, so the conversion is only the truncation.
 */
export const rangePointOf = (x: number, y: number): Cart => ({
  x: Math.trunc(x) + 0,
  y: Math.trunc(y) + 0,
});

/** Yard units to a screen point, `PATHING.ToISO` with a zero offset (`:671-675`). */
export const toIso = (x: number, y: number): Cart => ({
  x: Math.trunc(x - y),
  y: Math.trunc((x + y) * 0.5),
});

/**
 * Where the Flash client drew a point of `buildingdata` space on screen:
 * `GRID.ToISO(X, Y, 0)` (`client/scripts/GRID.as:135-139`), which is how a
 * building's `_mc.x`/`_mc.y` are set from its stored `X`/`Y`
 * (`BFOUNDATION.as:3040-3051`). The client's blast and drop-zone ellipses are
 * all measured in this space, so a test that has to agree with them runs here.
 * It floors, where {@link toIso} truncates.
 */
export const screenOf = (x: number, y: number): Cart => ({
  x: Math.floor(x - y) + 0,
  y: Math.floor((x + y) * 0.5) + 0,
});

/**
 * A creep's `_tmpPoint`: the screen point of a yard position, exact.
 *
 * Unlike {@link screenOf} it does not floor: a creep's screen position is a
 * float in Flash, and the engine's yard position is its exact counterpart.
 */
export const screenPointOf = (x: number, y: number): Cart => ({
  x: x - y,
  y: (x + y) * 0.5,
});

/**
 * The squared distance on screen between two yard points.
 *
 * What Flash's creep-side tests measure (see the coordinate spaces above):
 * `(dx - dy)² + ((dx + dy) / 2)²`, the length of the difference once it is
 * drawn. A yard circle is not a screen circle, so the two are not
 * interchangeable: along a yard axis a screen pixel is 0.89 yard units,
 * straight across the screen 0.71 and straight down it 1.41.
 */
export const screenDistanceSquared = (
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number => {
  const dx = ax - bx;
  const dy = ay - by;
  const across = dx - dy;
  const down = (dx + dy) * 0.5;
  return across * across + down * down;
};

/**
 * The yard point of a building's drawn top corner, `_position` (`sx`/`sy`)
 * taken back to the yard. Its footprint runs `w` along yard x and `h` along
 * yard y from there, exactly the tiles the planner draws.
 */
const footprintOrigin = (building: EngineBuilding): Cart => ({
  x: building.sx * 0.5 + building.sy,
  y: building.sy - building.sx * 0.5,
});

/**
 * The squared reach distance from a yard point to a building: yard units
 * squared to the nearest point of its footprint, 0 on or inside it.
 *
 * Patch 7.9 (owner, 18 Nov 2026): a champion or ranged creep reaches a
 * building `range` yard units from its nearest tile, the same on every side.
 * Flash measured screen pixels to the top corner (`CreepBase.as:735-741`,
 * `ChampionBase.as:428-429`), which let a champion stand up to 64 units off
 * the back tiles at range 45 but made it walk right up to the front ones.
 * Only `+ - * /` here, so the server and every browser agree to the bit.
 */
export const reachSquared = (x: number, y: number, building: EngineBuilding): number => {
  const origin = footprintOrigin(building);
  const u = x - origin.x;
  const v = y - origin.y;
  const du = u < 0 ? -u : u > building.w ? u - building.w : 0;
  const dv = v < 0 ? -v : v > building.h ? v - building.h : 0;
  return du * du + dv * dv;
};

/**
 * Whether a creep at a yard position can reach a building from there:
 * `range` yard units from its nearest tile ({@link reachSquared}). The line
 * of sight past walls is checked apart from this (`canShootBuilding`).
 */
export const reachesBuilding = (
  x: number,
  y: number,
  building: EngineBuilding,
  range: number,
): boolean => reachSquared(x, y, building) <= range * range;

/**
 * The footprint point nearest a yard position, where a creep's line of
 * sight to the building ends (the engine moves it onto the building's own
 * pathing cells).
 */
export const sightPointOf = (x: number, y: number, building: EngineBuilding): Cart => {
  const origin = footprintOrigin(building);
  const u = x - origin.x;
  const v = y - origin.y;
  return {
    x: origin.x + (u < 0 ? 0 : u > building.w ? building.w : u),
    y: origin.y + (v < 0 ? 0 : v > building.h ? building.h : v),
  };
};

/** `GLOBAL.QuickDistance`: the plain euclidean distance (`GLOBAL.as:2022-2026`). */
export const distance = (ax: number, ay: number, bx: number, by: number): number =>
  Math.sqrt(distanceSquared(ax, ay, bx, by));

/** The same without the square root, which is what every range test uses. */
export const distanceSquared = (ax: number, ay: number, bx: number, by: number): number => {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy;
};

/* ── Buildings ────────────────────────────────────────────────────────────── */

/** A building as the engine holds it: geometry, class and mutable state. */
export interface EngineBuilding {
  readonly id: number;
  readonly type: number;
  readonly level: number;
  readonly kind: BuildingClass;
  /** Yard units, exactly as `buildingdata` spells them. */
  readonly x: number;
  readonly y: number;
  /**
   * The anchor as the grid and range tests see it: the stored X/Y, the cells
   * the building is drawn on (walls since patch 7.9, every building since
   * 8.3). Flash used `PATHING.FromISO(_mc)`, up to a cell off it.
   */
  readonly cx: number;
  readonly cy: number;
  /** Where Flash drew the anchor, `_position`: {@link screenOf} the stored X/Y. */
  readonly sx: number;
  readonly sy: number;
  readonly w: number;
  readonly h: number;
  /** `_middle`, half the footprint height (`BFOUNDATION.as:678`). */
  readonly middle: number;
  readonly maxHp: number;
  /** Ceiling of the save/readout projection, including an unfinished level 0. */
  readonly reportedMaxHp?: number;
  /** Fortify level, 0 to 4; always 0 on an Inferno yard, where `fort` is the {@link rune}. */
  readonly fortification: number;
  /**
   * Brimstone rune, 0 to 4 (beta 12, `runeHealthPercent` in `stats.ts`): an
   * Inferno yard's `fort`, which it reads in place of Fortify. 0 elsewhere.
   */
  readonly rune: number;
  /** Building, upgrading or fortifying: a busy tower cannot fire (`BTOWER.as:159-161`). */
  readonly busy: boolean;
  /** Whether this type carries a `stats` block and shoots back. */
  readonly tower: boolean;
  /** Whether this type is a one-shot trap. */
  readonly trap: boolean;
  /** Mutable: current health, 0 once destroyed. */
  hp: number;
  /** Mutable: a trap that has already gone off. */
  fired: boolean;
  /** Mutable: a harvester whose buffer is empty, which `targetGroup` 3 skips; never storage. */
  looted: boolean;
  /**
   * Mutable: a harvester that was empty when the yard loaded and that no
   * attacker has hit since. Flash's `_looted` starts false
   * (`BFOUNDATION.as:198`) and only a hit that finds the buffer empty sets it
   * (`BRESOURCE.as:121-125`), so to Flash's Krallen (patch 8.6,
   * `TargetContext.flashKrallen`) it is still unlooted. Every other creep
   * reads {@link looted}, set at load, as before.
   */
  emptyUnhit: boolean;
  /** Mutable: the unbanked buffer still in a harvester. */
  stored: number;
  /** Mutable: a tower under a siege Jar is not a valid target (`BTOWER.as:251-253`). */
  jarred: boolean;
}

/** The yard a battle mutates. */
export interface EngineYard {
  /** Id-sorted, which is the iteration order every rule uses (§3.4 rule 4). */
  readonly buildings: readonly EngineBuilding[];
  /** Id to index into {@link buildings}. */
  readonly byId: ReadonlyMap<number, number>;
  /** The defender's resource pool, which storage buildings hand out of. */
  readonly resources: ResourceAmounts;
  /** What the yard is, which scales what storage gives up. */
  readonly kind: CombatTargetKind;
  /**
   * The map cell's height, `i`, which stretches tower range on an outpost
   * (`stats.ts` `towerRange`); 0 when the load named none.
   */
  readonly height: number;
}

/** What {@link buildEngineYard} is handed. */
export interface EngineYardInput {
  /** `buildingdata`, either the stored id-keyed map or a plain array. */
  readonly buildingdata: CombatBuildingDataMap | readonly CombatBuildingData[];
  /** `buildinghealthdata`: id to current health, an absent id meaning full. */
  readonly buildinghealthdata?: BuildingHealthMap | null;
  readonly resources?: Partial<ResourceAmounts> | null;
  readonly kind?: CombatTargetKind;
  /** The map cell's height, as the attack load served it (`cellheight`). */
  readonly height?: number | null;
}

/**
 * The maximum health of one building, with the trap's single-level ladder.
 *
 * A trap's `hp` is on its props entry like any other building's and `TRAP_STATS`
 * carries it too; the two agree, so this prefers the ladder and falls back to
 * the trap table for a type whose ladder the generator did not find. On an
 * outpost the outpost table's ladder is read (`stats.ts` `maxHp`).
 */
export const buildingMaxHp = (
  type: number,
  level: number,
  kind: CombatTargetKind = "main",
): number => {
  const fromLadder = maxHp(type, level, kind);
  if (fromLadder > 0) return fromLadder;
  return trapStats(type)?.hp ?? 0;
};

/** Whether a type has any health at all, which three of 140 props entries lack. */
export const hasHealth = (type: number, kind: CombatTargetKind = "main"): boolean =>
  hpLadder(type, kind).length > 0 || trapStats(type) !== undefined;

/**
 * Turn stored `buildingdata` into the yard the engine simulates.
 *
 * Entries are sorted by id, because the engine's iteration order is the
 * digest's iteration order and a `for…in` over the stored map would be at the
 * mercy of how each runtime orders integer-like keys (§3.4 rule 4). An entry
 * with no `id` takes its map key, which is what the stored shape means. Levels
 * and health use the same two defaults `toCombatYard()` applies: an absent `l`
 * is level 1 and an absent health entry is full health.
 *
 * On an outpost every ladder is the outpost table's, and a harvester holds
 * the buffer an attack gives it rather than its `st`
 * ({@link outpostHarvesterStock}).
 */
export const buildEngineYard = (input: EngineYardInput): EngineYard => {
  const raw = input.buildingdata;
  const list: Array<{ id: number; data: CombatBuildingData }> = Array.isArray(raw)
    ? (raw as readonly CombatBuildingData[]).map((data, index) => ({
        id: Math.floor(numberOf(data.id ?? index)),
        data,
      }))
    : Object.entries(raw as CombatBuildingDataMap)
        .filter(([, data]) => Boolean(data) && typeof data === "object")
        .map(([key, data]) => ({ id: Math.floor(numberOf(data.id ?? key)), data }));

  list.sort((one, other) => one.id - other.id);

  const health = input.buildinghealthdata ?? {};
  const yardKind = input.kind ?? "main";
  const buildings: EngineBuilding[] = [];

  for (const { id, data } of list) {
    const type = Math.floor(numberOf(data.t));
    const rawLevel = Math.floor(numberOf(data.l));
    const level = rawLevel > 0 ? rawLevel : 1;
    const footprint = footprintOf(type, yardKind);
    const onScreen = screenOf(numberOf(data.X), numberOf(data.Y));
    // Every building sits on the grid exactly where it is drawn: its stored
    // X/Y, not the screen round trip Flash used. Where X - Y is an odd
    // multiple of 5, the round trip lands one unit low and drops the whole
    // footprint one cell up-left of the drawing. Patch 7.9 (owner, 18 Nov
    // 2026; `wallStairLeak.test.ts`) moved walls onto their stored X/Y, which
    // left such a building's target cells under the wall beside it: the route
    // ended outside the wall and a melee monster hit the building through it
    // (bug #61, player arC). Patch 8.3 (owner's fix A, 23 Nov 2026;
    // `shiftedBuildingWall.test.ts`) anchors every building the same way. A
    // deliberate break from Flash: on its 10-unit drag lattice (X - Y a
    // multiple of 10) both give the same point, but off it a building's
    // footprint, tower scan point and range now sit a cell from where Flash
    // had them.
    const anchor = { x: numberOf(data.X), y: numberOf(data.Y) };
    const ceiling = buildingMaxHp(type, level, yardKind);
    const fort = Math.max(0, Math.floor(numberOf(data.fort)));
    const reported = health[String(id)];
    const hp =
      reported === undefined ? ceiling : Math.max(0, Math.min(ceiling, numberOf(reported)));
    const kind = buildingClass(type);
    const trap = kind === "trap";
    const banked =
      yardKind === "outpost"
        ? outpostHarvesterStock(type, level, hp, ceiling)
        : Math.max(0, numberOf(data.st));
    buildings.push({
      id,
      type,
      level,
      kind,
      x: numberOf(data.X),
      y: numberOf(data.Y),
      cx: anchor.x,
      cy: anchor.y,
      sx: onScreen.x,
      sy: onScreen.y,
      w: footprint.w,
      h: footprint.h,
      middle: footprint.h * 0.5,
      maxHp: ceiling,
      reportedMaxHp: maxHp(type, rawLevel > 0 ? rawLevel
        : data.l === undefined && data.cB === undefined ? 1 : Math.max(0, rawLevel), yardKind),
      // On an Inferno yard `fort` is the Brimstone rune (beta 12), never Fortify.
      fortification: yardKind === "inferno" ? 0 : fort,
      rune: yardKind === "inferno" ? runeLevelOf(fort) : 0,
      busy: numberOf(data.cB) > 0 || numberOf(data.cU) > 0 || numberOf(data.cF) > 0,
      tower: isTower(type),
      trap,
      hp,
      fired: trap && reported === 0,
      // Only a harvester runs dry: `_looted` starts false (`BFOUNDATION.as:198`)
      // and only `BRESOURCE.Loot` sets it (`BRESOURCE.as:121-125`), so storage,
      // which hands out of the pool, is never looted (issue #225), and nor is
      // anything that holds no loot at all. A wall read as looted made a
      // group 3 creep (Brain, Bolt) drop it as stale every tick and re-path,
      // and each fresh route's unchecked first step walked it through the wall.
      looted: HARVESTER_TYPES.includes(type) && banked <= 0,
      emptyUnhit: HARVESTER_TYPES.includes(type) && banked <= 0,
      stored: banked,
      jarred: false,
    });
  }

  const byId = new Map<number, number>();
  buildings.forEach((building, index) => byId.set(building.id, index));

  const pool = input.resources ?? {};
  return {
    buildings,
    byId,
    resources: {
      r1: Math.max(0, numberOf(pool.r1)),
      r2: Math.max(0, numberOf(pool.r2)),
      r3: Math.max(0, numberOf(pool.r3)),
      r4: Math.max(0, numberOf(pool.r4)),
    },
    kind: yardKind,
    height: Math.max(0, Math.trunc(numberOf(input.height))),
  };
};

/** Whether a building is still standing and able to be hit. */
export const isAlive = (building: EngineBuilding): boolean =>
  building.hp > 0 && !building.fired;

/**
 * Where a tower measures its range from: the middle of its footprint.
 *
 * `FindTargets` scans from `_position + (0, h / 2)` through `PATHING.FromISO`
 * (`BTOWER.as:394`, `Targeting.as:208`). Half a footprint down the screen is
 * half a footprint along both yard axes, so the point is the anchor plus
 * `h / 2` on each. Every footprint height is even, so nothing truncates.
 */
export const towerScanPoint = (building: EngineBuilding): Cart => ({
  x: building.cx + building.h / 2,
  y: building.cy + building.h / 2,
});
