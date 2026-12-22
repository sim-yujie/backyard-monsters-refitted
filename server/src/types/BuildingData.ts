export interface BuildingData {
  x: number;              // x position
  y: number;              // y position
  t: number;              // building type
  id: number;             // building ID
  l?: number;             // current level
  fort?: number;          // fortification level
  cB?: number;            // countdown build
  cU?: number;            // countdown upgrade
  cF?: number;            // countdown fortify
  cL?: number;            // length in seconds of the running build/upgrade, as started (#136); not `cT`, which BEXPIRABLE uses
  wd?: number;            // Builder's Weekend: the running upgrade or fortify was bought this many % off; its cancel gives back that price
  hp?: number;            // health, only when damaged (not written on MR3)
  rE?: number;            // repairing flag
  prefab?: number;        // kit type for outpost buildings
  [key: string]: unknown; // allow for future expansion without breaking type safety
}

/**
 * A base's buildingdata column: every building on the base, keyed by building id.
 */
export type BuildingDataMap = Record<string, BuildingData>;

/**
 * A base's buildinghealthdata column: current health keyed by building id.
 * The client only writes buildings below full health, and 0 for traps that have fired.
 */
export type BuildingHealthData = Record<string, number>;

/**
 * An outpost's `save.incomedata` column (migration `20261211_AddOutpostIncomeData`):
 * `b` is its `buildingdata` cut down to the entries the outpost income can
 * count (or the column's value as it stands when it is not an object), `v`
 * the format. Written by a database trigger only.
 */
export interface OutpostIncomeData {
  v: number;
  b: BuildingDataMap | null;
}

/**
 * One used trap: a trap that went off and waits on its spot to be armed again
 * (owner, 22 Dec 2026).
 *
 * It is kept here, on `save.firedtraps`, and never in `buildingdata`, so no
 * battle and nothing served to anyone but the owner can meet it
 * (`services/yardplanner/firedTraps.ts`). `X`/`Y` are spelled as `buildingdata`
 * spells them. `at` is unix seconds, the moment it went off.
 *
 * `id` is the building id it had and gets back when armed, so a saved layout
 * still names it. Entries written before Beta 13 have none; the first
 * catch-up of the yard gives them one.
 */
export interface FiredTrap {
  t: number;
  X: number;
  Y: number;
  at: number;
  id?: number;
}

/** How many used traps a save holds (more than any yard's limit); the oldest fall off the front. */
export const FIRED_TRAP_MAX = 200;