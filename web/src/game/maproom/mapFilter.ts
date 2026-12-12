import { AREA_ZONE_SIZE } from "@/config";
import { CellType, isPlayerCell, type AreaCellGrid, type MapCell, type PlayerCell, type WildMonsterCell } from "@/api/types";

/**
 * The map filter (owner, 9 Dec 2026: "better filters, more MR2"): one panel behind the tool row's
 * Filter button, which grew out of the Starter Kit filter (#334).
 *
 * Two groups, each switched on by narrowing it:
 * - **Your outposts**: the Starter Kit, and "idle workers only".
 * - **Monster camps**: not destroyed or destroyed, and one or more tribes (owner, 9 Dec: no level range).
 *
 * With nothing narrowed the map is as it always was. With a group narrowed, a cell stays bright
 * only if it matches a narrowed group; everything else is dimmed, as the kit filter always did.
 * So "Mega" alone dims every camp, and "Kozu" alone dims every outpost, while both together keep
 * the Mega outposts and the Kozu camps bright.
 *
 * "Destroyed" is the world's own state of a camp, shared by every player (`WildMonsterCell.d`):
 * someone (anyone) brought it to 90 % damage, and it grows back 12 hours after its last save. It
 * is not "cleared by me" - the server keeps no such record for Map Room 2.
 */

/** An outpost's Starter Kit (issue #334), as the tower is tinted. */
export const OutpostKit = {
  NONE: "none",
  REGULAR: "regular",
  MEGA: "mega",
  ULTRA: "ultra",
} as const;
export type OutpostKit = (typeof OutpostKit)[keyof typeof OutpostKit];

/** `PlayerCell.kit`'s server ids (0..3), as the client's {@link OutpostKit}. */
const KIT_BY_ID: Record<number, OutpostKit> = {
  0: OutpostKit.NONE,
  1: OutpostKit.REGULAR,
  2: OutpostKit.MEGA,
  3: OutpostKit.ULTRA,
};
export const kitOf = (id: number | undefined): OutpostKit => KIT_BY_ID[id ?? 0] ?? OutpostKit.NONE;

/** The kit part of the map filter (#334): keeps the viewer's own outposts in one kit. */
export const KitFilter = {
  ALL: "all",
  NONE: "none",
  REGULAR: "regular",
  MEGA: "mega",
  ULTRA: "ultra",
} as const;
export type KitFilter = (typeof KitFilter)[keyof typeof KitFilter];

/** Which camps the filter keeps. */
export const CampState = {
  ALL: "all",
  STANDING: "standing",
  DESTROYED: "destroyed",
} as const;
export type CampState = (typeof CampState)[keyof typeof CampState];

/** Map Room 2's four tribes, in the server's order (`server/src/enums/Tribes.ts`; tribe = (x + y) % 4). */
export const MAP_TRIBES = ["Legionnaire", "Kozu", "Abunakki", "Dreadnaut"] as const;

export interface MapFilter {
  /** The Starter Kit of the viewer's own outposts (#334). */
  readonly kit: KitFilter;
  /** Only the viewer's own outposts whose worker is free (`PlayerCell.wi`). */
  readonly idleOnly: boolean;
  readonly camps: CampState;
  /** The tribes kept; empty keeps all four. */
  readonly tribes: readonly string[];
}

export const NO_FILTER: MapFilter = {
  kit: KitFilter.ALL,
  idleOnly: false,
  camps: CampState.ALL,
  tribes: [],
};

/**
 * Where "Only idle workers" is kept: in this browser, so it lasts until the player turns it off,
 * across leaving the map and reloads (owner, 9 Dec 2026, Review Desk). Not per account, like "My range".
 */
export const IDLE_ONLY_KEY = "bymr.map.idleOnly";

type KeyStore = Pick<Storage, "getItem" | "setItem">;

const browserStore = (): KeyStore | undefined => {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
};

/** Whether "Only idle workers" was on when the player last left it. Off at first. */
export const readIdleOnly = (store: KeyStore | undefined = browserStore()): boolean => {
  try {
    return store?.getItem(IDLE_ONLY_KEY) === "1";
  } catch {
    return false;
  }
};

export const writeIdleOnly = (on: boolean, store: KeyStore | undefined = browserStore()): void => {
  try {
    store?.setItem(IDLE_ONLY_KEY, on ? "1" : "0");
  } catch {
    // Private windows and full storage: the choice lasts this visit only.
  }
};

/**
 * The filter a map visit opens with. Only "Only idle workers" is kept (owner, 9 Dec 2026, Review
 * Desk: "remember it until I turn it off"); the Starter Kit, camps and tribes start at none on
 * every visit, as the owner first asked (9 Dec 2026).
 */
export const openingFilter = (store?: KeyStore): MapFilter => ({ ...NO_FILTER, idleOnly: readIdleOnly(store) });

/** Whether the outposts group narrows anything. */
export const outpostGroupOn = (filter: MapFilter): boolean => filter.kit !== KitFilter.ALL || filter.idleOnly;

/** Whether the camps group narrows anything. */
export const campGroupOn = (filter: MapFilter): boolean => filter.camps !== CampState.ALL || filter.tribes.length > 0;

/** Whether the filter dims anything at all. */
export const filterOn = (filter: MapFilter): boolean => outpostGroupOn(filter) || campGroupOn(filter);

export const sameFilter = (a: MapFilter, b: MapFilter): boolean =>
  a.kit === b.kit &&
  a.idleOnly === b.idleOnly &&
  a.camps === b.camps &&
  a.tribes.length === b.tribes.length &&
  a.tribes.every((tribe) => b.tribes.includes(tribe));

/** Whether a camp is destroyed now (`d`), not counting one whose regrow time has passed. */
export const campDestroyed = (cell: WildMonsterCell, nowSeconds = Date.now() / 1000): boolean =>
  cell.d === 1 && !(typeof cell.rg === "number" && cell.rg > 0 && cell.rg <= nowSeconds);

/** Whether a player cell is one of the viewer's own outposts the outposts group keeps. */
export const outpostMatches = (cell: PlayerCell, filter: MapFilter): boolean => {
  if (cell.mine !== 1 || cell.b !== CellType.OUTPOST) return false;
  if (filter.kit !== KitFilter.ALL && kitOf(cell.kit) !== filter.kit) return false;
  if (filter.idleOnly && cell.wi !== 1) return false;
  return true;
};

/** Whether a camp is one the camps group keeps. */
export const campMatches = (cell: WildMonsterCell, filter: MapFilter, nowSeconds?: number): boolean => {
  if (filter.camps !== CampState.ALL) {
    const destroyed = campDestroyed(cell, nowSeconds);
    if (filter.camps === CampState.DESTROYED ? !destroyed : destroyed) return false;
  }
  return filter.tribes.length === 0 || filter.tribes.includes(cell.n);
};

const isCampCell = (cell: MapCell): cell is WildMonsterCell => cell.b === CellType.WILD_MONSTER;

/**
 * Whether a loaded cell stays bright. Water, fog and other players' yards are dimmed whenever the
 * filter is on; with only one group narrowed, the other group's cells are dimmed too.
 */
export const cellMatchesFilter = (cell: MapCell, filter: MapFilter, nowSeconds?: number): boolean => {
  if (!filterOn(filter)) return true;
  if (isPlayerCell(cell)) return outpostGroupOn(filter) && outpostMatches(cell, filter);
  if (isCampCell(cell)) return campGroupOn(filter) && campMatches(cell, filter, nowSeconds);
  return false;
};

export interface FilterCount {
  readonly outposts: number;
  readonly camps: number;
}

/**
 * How many loaded cells the filter keeps bright. Each cell is counted once, from the zone that
 * owns it (zones share their edge row and column). Only what the map has loaded: zones out of
 * sight or never visited are not counted.
 */
export const countMatches = (
  zones: Iterable<{ originX: number; originY: number; data: AreaCellGrid }>,
  filter: MapFilter,
  nowSeconds?: number,
): FilterCount => {
  let outposts = 0;
  let camps = 0;
  if (!filterOn(filter)) return { outposts, camps };
  for (const zone of zones) {
    for (const [xKey, column] of Object.entries(zone.data)) {
      const x = Number(xKey);
      if (x < zone.originX || x >= zone.originX + AREA_ZONE_SIZE) continue;
      for (const [yKey, cell] of Object.entries(column)) {
        const y = Number(yKey);
        if (y < zone.originY || y >= zone.originY + AREA_ZONE_SIZE) continue;
        if (!cellMatchesFilter(cell, filter, nowSeconds)) continue;
        if (isPlayerCell(cell)) outposts++;
        else camps++;
      }
    }
  }
  return { outposts, camps };
};
