/**
 * How the Planner puts walls down (owner, 31 Dec 2026): `row` draws a line,
 * corner to corner (`plannerWallLine.ts`); `single` puts one wall down per
 * click, the next off the stack in hand at once, as every other building.
 */
export type WallMode = "row" | "single";

/** The walls being put down, for the bar's Row / Single switch. */
export interface PlannerWallsState {
  readonly mode: WallMode;
  /** Walls of that type and level left in the drawer, the one in hand included. */
  readonly left: number;
}

const WALL_MODE_KEY = "bymr.planner.wallMode";

/** The store, or null where there is none. Reading the property can throw. */
const defaultStorage = (): Storage | null => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};

/** The player's last choice; Row until they make one. */
export const loadWallMode = (storage: Storage | null = defaultStorage()): WallMode => {
  try {
    return storage?.getItem(WALL_MODE_KEY) === "single" ? "single" : "row";
  } catch {
    return "row";
  }
};

/** Remembers it. A blocked or full store is not worth an error. */
export const saveWallMode = (mode: WallMode, storage: Storage | null = defaultStorage()): void => {
  try {
    storage?.setItem(WALL_MODE_KEY, mode);
  } catch {
    // The only consequence is that it is back at Row next time.
  }
};
