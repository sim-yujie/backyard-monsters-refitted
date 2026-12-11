import { COSTS } from "../../game-data/buildingCosts.js";
import {
  AURORA_BEACON_TYPE,
  FROST_SPIRE_TYPE,
  FROSTMAW_LEVELS,
  HUSH_TOTEM_TYPE,
  ICE_SPIKE_TRAP_TYPE,
  ICICLE_LANCE_TYPE,
  isFrostmawTower,
  RIME_WALL_TYPE,
  SNOWBALL_MORTAR_TYPE,
} from "../../game-rules/combat/frostmaw.js";

/**
 * A live player's yard made a Frostmaw yard of the Frozen Wasteland (owner,
 * 8 Dec 2026: "helper copies live yards read-only, converts, loads into tribe
 * editor for owner tweaks; anonymous").
 *
 * Pure. It takes only what a yard's buildings are (type, level, position) and
 * gives back a Frostmaw yard's `buildingdata`, with nothing of the player in
 * it: no names, no ids, no signs, flags or decorations (a sign carries the
 * player's own words, a flag their country), no job timers, no bunker
 * monsters. The buildings are numbered afresh from 0.
 *
 * Every defence becomes one of Frostmaw's by its role (the brief: splash to
 * Mortar, long range to Lance, slow to Spire):
 *
 * | live                                   | Frostmaw          |
 * |----------------------------------------|-------------------|
 * | Cannon, Laser, Spurtz cannons          | Snowball Mortar   |
 * | Sniper, Railgun, Magma                 | Icicle Lance      |
 * | Tesla, Quake                           | Frost Spire       |
 * | Aerial Defense                         | Aurora Beacon     |
 * | Monster Bunker (first two)             | Hush Totem        |
 * | Monster Bunker (the rest)              | Frost Spire       |
 * | Block, Stone Block                     | Rime Wall         |
 * | Booby Trap, Heavy Trap                 | Ice Spike Trap    |
 *
 * so every yard has at least one Aurora Beacon and one Hush Totem; a yard
 * without an Aerial Defense or a bunker has its tower nearest the Town Hall
 * made the missing one. The yard's first Champion Cage stays, where it was: its
 * Krampus lives there (owner, 11 Dec 2026: "Krampus in a normal Champion Cage
 * on EVERY ring", `wastelandServe.ts`); a second cage does not come along. The
 * Town Hall stays where it is (on the Ice Throne it is the Frost Throne); the
 * other buildings stay as they are.
 *
 * Levels: a tower's own level (1-10) halved, rounded up, then held to the
 * yard's band: toughness `k` gives levels `k` to `k + 1`, the throne (5) all 5.
 */

/** A live building: type, level, X, Y. */
export type LiveBuilding = readonly [t: number, l: number, x: number, y: number];

/** One building of a Frostmaw yard as the yard files keep it. */
export interface FrostBuilding {
  X: number;
  Y: number;
  t: number;
  l?: number;
  id: number;
}

export const TOWN_HALL_TYPE = 14;
const MONSTER_BUNKER_TYPE = 22;

/** Hush Totems a converted yard keeps from its bunkers; further bunkers become Spires. */
export const HUSH_FROM_BUNKERS = 2;

/** Each live defence's Frostmaw type, bunkers aside (see {@link HUSH_FROM_BUNKERS}). */
export const LIVE_TO_FROST: Readonly<Record<number, number>> = {
  17: RIME_WALL_TYPE, // Block
  18: RIME_WALL_TYPE, // Stone Block
  20: SNOWBALL_MORTAR_TYPE, // Cannon Tower
  21: ICICLE_LANCE_TYPE, // Sniper Tower
  23: SNOWBALL_MORTAR_TYPE, // Laser Tower
  24: ICE_SPIKE_TRAP_TYPE, // Booby Trap
  25: FROST_SPIRE_TYPE, // Tesla Tower
  115: AURORA_BEACON_TYPE, // Aerial Defense Tower
  117: ICE_SPIKE_TRAP_TYPE, // Heavy Trap
  118: ICICLE_LANCE_TYPE, // Railgun
  129: FROST_SPIRE_TYPE, // Quake Tower
  130: SNOWBALL_MORTAR_TYPE, // Inferno Cannon
  132: ICICLE_LANCE_TYPE, // Magma Tower
  136: SNOWBALL_MORTAR_TYPE, // Spurtz Cannon
  137: SNOWBALL_MORTAR_TYPE, // Black Spurtz Cannon
  151: SNOWBALL_MORTAR_TYPE, // Golden Spurtz Cannon
};

/** The kinds of building a Frostmaw yard keeps as they are (the main yard's table, `buildingCosts.ts`). */
const KEPT_KINDS = new Set(["resource", "special", "cage"]);
/** Kept kinds that still never come along: the outpost-only and sign types. */
const NEVER = new Set([52, 112, 138, 139, 140]);

/** The Champion Cage: one per Frostmaw yard, for its Krampus. */
export const CHAMPION_CAGE_TYPE = 114;

/** Whether a live building is kept (as it is, or made Frostmaw's). */
export const keepsBuilding = (type: number): boolean => {
  if (type === MONSTER_BUNKER_TYPE || LIVE_TO_FROST[type] !== undefined) return true;
  if (NEVER.has(type)) return false;
  return KEPT_KINDS.has(COSTS[type]?.kind ?? "");
};

/** The levels a yard of `toughness` (1-5) holds its Frostmaw towers to. */
export const frostBand = (toughness: number): readonly [number, number] => {
  const low = Math.max(1, Math.min(FROSTMAW_LEVELS, Math.floor(toughness)));
  return low >= FROSTMAW_LEVELS ? [low, low] : [low, low + 1];
};

/** A live tower level (1-10) as a Frostmaw level in the band. */
export const frostLevel = (liveLevel: number, toughness: number): number => {
  const [low, high] = frostBand(toughness);
  const halved = Math.ceil(Math.max(1, Math.floor(liveLevel)) / 2);
  return Math.max(low, Math.min(high, halved));
};

const whole = (value: number): number => Math.round(Number(value) || 0);

/**
 * `buildings` as a Frostmaw yard of `toughness`, keyed by id from "0".
 * Throws when the yard has no Town Hall (every yard needs exactly one).
 */
export const frostYardFromLive = (
  buildings: readonly LiveBuilding[],
  toughness: number,
): Record<string, FrostBuilding> => {
  const halls = buildings.filter(([t]) => t === TOWN_HALL_TYPE);
  if (halls.length === 0) throw new Error("A yard without a Town Hall cannot be converted.");
  const [, , hallX, hallY] = halls[0]!;
  const distance = ([, , x, y]: LiveBuilding): number => (x - hallX) ** 2 + (y - hallY) ** 2;

  // The Town Hall first, then the rest in their own order; only one Town Hall and one cage.
  const kept: LiveBuilding[] = [halls[0]!];
  let caged = false;
  for (const building of buildings) {
    if (building[0] === TOWN_HALL_TYPE || !keepsBuilding(building[0])) continue;
    if (building[0] === CHAMPION_CAGE_TYPE) {
      if (caged) continue;
      caged = true;
    }
    kept.push(building);
  }

  // Bunkers: the two nearest the Town Hall become Hush Totems, the rest Spires.
  const bunkers = kept.filter(([t]) => t === MONSTER_BUNKER_TYPE).sort((a, b) => distance(a) - distance(b));
  const into = new Map<LiveBuilding, number>();
  bunkers.forEach((bunker, index) => into.set(bunker, index < HUSH_FROM_BUNKERS ? HUSH_TOTEM_TYPE : FROST_SPIRE_TYPE));
  for (const building of kept) {
    const frost = LIVE_TO_FROST[building[0]];
    if (frost !== undefined) into.set(building, frost);
  }

  // At least one Beacon and one Hush: the towers nearest the Town Hall stand in.
  const towersByDistance = kept
    .filter((building) => isFrostmawTower(into.get(building) ?? 0))
    .sort((a, b) => distance(a) - distance(b));
  for (const needed of [AURORA_BEACON_TYPE, HUSH_TOTEM_TYPE]) {
    if ([...into.values()].includes(needed)) continue;
    const spare = towersByDistance.find((building) => {
      const now = into.get(building);
      return now !== AURORA_BEACON_TYPE && now !== HUSH_TOTEM_TYPE;
    });
    if (spare) into.set(spare, needed);
  }

  const out: Record<string, FrostBuilding> = {};
  kept.forEach((building, id) => {
    const [t, l, x, y] = building;
    const frost = into.get(building);
    const type = frost ?? t;
    const level = frost === undefined ? Math.max(1, Math.floor(l)) : isFrostmawTower(frost) ? frostLevel(l, toughness) : 1;
    out[String(id)] = { X: whole(x), Y: whole(y), t: type, ...(level > 1 && { l: level }), id };
  });
  return out;
};

/** How many of each Frostmaw type a converted yard holds (for the table and the tests). */
export const frostCounts = (buildingdata: Readonly<Record<string, FrostBuilding>>): Record<number, number> => {
  const counts: Record<number, number> = {};
  for (const { t } of Object.values(buildingdata)) counts[t] = (counts[t] ?? 0) + 1;
  return counts;
};
