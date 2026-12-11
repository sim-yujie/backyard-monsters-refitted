import { COSTS } from "../../game-data/buildingCosts.js";
import { frostTowersOf, ringFortification, ringFrostLevel, ringLevel } from "../../game-data/events/wastelandArms.js";
import type { WastelandSlot } from "../../game-data/events/wastelandMap.js";
import {
  AURORA_BEACON_TYPE,
  FROST_SPIRE_TYPE,
  HUSH_TOTEM_TYPE,
  ICE_SPIKE_TRAP_TYPE,
  ICICLE_LANCE_TYPE,
  isFrostmawTower,
  RIME_WALL_TYPE,
  SNOWBALL_MORTAR_TYPE,
} from "../../game-rules/combat/frostmaw.js";

/**
 * A live player's yard made a Frostmaw yard of the Frozen Wasteland (owner,
 * 8 Dec 2026: "helper copies live yards read-only, converts"; the rules of
 * 11 Dec 2026, round 2).
 *
 * Pure. It takes only what a yard's buildings are (type, level, position) and
 * gives back a Frostmaw yard's `buildingdata` for one slot of the map, with
 * nothing of the player in it: no names, no ids, no signs, flags or
 * decorations (a sign carries the player's own words, a flag their country),
 * no job timers, no bunker monsters. The buildings are numbered afresh from 0.
 *
 * Which towers turn frost (owner, 11 Dec 2026):
 *
 * | live                                   | Frostmaw          |
 * |----------------------------------------|-------------------|
 * | Cannon (and the Spurtz cannons)        | Snowball Mortar   |
 * | Sniper                                 | Icicle Lance      |
 * | Quake                                  | Frost Spire       |
 * | Magma                                  | Hush Totem        |
 * | Railgun                                | Aurora Beacon     |
 * | Block, Stone Block                     | Rime Wall         |
 * | Booby Trap, Heavy Trap                 | Ice Spike Trap    |
 *
 * Tesla, Laser and Aerial Defense stay normal towers; Monster Bunkers stay
 * normal bunkers (empty: a Wasteland yard has no defenders). A tower turns
 * frost only when its frost type is one of the slot's arm's two
 * (`wastelandArms.ts`; all five on the Ice Throne); otherwise it stays the
 * normal tower it is.
 *
 * Levels, so every ring is even with no hand tuning:
 * - a frost tower stands at the ring's toughness (1-5);
 * - every normal defensive tower, Monster Bunker, harvester and Storage Silo
 *   at its group's level for the ring (`WASTELAND_LEVEL_GROUPS`, owner, 11 Dec
 *   2026: a Drift Cannon 4, an Ice Throne Cannon 8+F4, a bunker 1 to 5, a
 *   harvester 6 to 10), held to its own top level;
 * - every building that can be fortified at its group's fortification for
 *   the ring (Drift 0 ... Ice Throne 4);
 * - walls and traps level 1; every other building keeps its own level.
 *
 * The yard's first Champion Cage stays, where it was: its Krampus lives there
 * (owner, 11 Dec 2026: "Krampus in a normal Champion Cage on EVERY ring",
 * `wastelandServe.ts`); a second cage does not come along. The Town Hall
 * stays where it is (on the Ice Throne it is the Frost Throne).
 */

/** A live building: type, level, X, Y. */
export type LiveBuilding = readonly [t: number, l: number, x: number, y: number];

/** One building of a Frostmaw yard as the yard files keep it. */
export interface FrostBuilding {
  X: number;
  Y: number;
  t: number;
  l?: number;
  /** Fortification, 1-4; absent for none. */
  fort?: number;
  id: number;
}

export const TOWN_HALL_TYPE = 14;

/** Each live building's Frostmaw type when it turns frost (towers only when their arm holds that type). */
export const LIVE_TO_FROST: Readonly<Record<number, number>> = {
  17: RIME_WALL_TYPE, // Block
  18: RIME_WALL_TYPE, // Stone Block
  20: SNOWBALL_MORTAR_TYPE, // Cannon Tower
  21: ICICLE_LANCE_TYPE, // Sniper Tower
  24: ICE_SPIKE_TRAP_TYPE, // Booby Trap
  117: ICE_SPIKE_TRAP_TYPE, // Heavy Trap
  118: AURORA_BEACON_TYPE, // Railgun
  129: FROST_SPIRE_TYPE, // Quake Tower
  130: SNOWBALL_MORTAR_TYPE, // Inferno Cannon (as the Cannon)
  132: HUSH_TOTEM_TYPE, // Magma Tower
  136: SNOWBALL_MORTAR_TYPE, // Spurtz Cannon (as the Cannon)
  137: SNOWBALL_MORTAR_TYPE, // Black Spurtz Cannon (as the Cannon)
  151: SNOWBALL_MORTAR_TYPE, // Golden Spurtz Cannon (as the Cannon)
};

/** The kinds of building a Frostmaw yard keeps (the main yard's table, `buildingCosts.ts`). */
const KEPT_KINDS = new Set(["resource", "special", "cage", "tower", "wall", "trap"]);
/** Kept kinds that still never come along: the outpost-only and sign types. */
const NEVER = new Set([52, 112, 138, 139, 140]);
/** The kinds whose level is the ring's: defensive towers, and below the harvesters and the silo. */
const RING_LEVEL_KINDS = new Set(["tower"]);
/** Harvesters (Twig Snapper, Pebble Shiner, Putty Squisher, Goo Factory) and the Storage Silo. */
const RING_LEVEL_TYPES = new Set([1, 2, 3, 4, 6]);

/** The Champion Cage: one per Frostmaw yard, for its Krampus. */
export const CHAMPION_CAGE_TYPE = 114;

/** Whether a live building is kept (as it is, or made Frostmaw's). */
export const keepsBuilding = (type: number): boolean => {
  if (LIVE_TO_FROST[type] !== undefined) return true;
  if (NEVER.has(type)) return false;
  return KEPT_KINDS.has(COSTS[type]?.kind ?? "");
};

/** Whether a building of `type` stands at its ring's level ({@link ringLevel}). */
export const takesRingLevel = (type: number): boolean =>
  RING_LEVEL_TYPES.has(type) || (RING_LEVEL_KINDS.has(COSTS[type]?.kind ?? "") && !isFrostmawTower(type));

const whole = (value: number): number => Math.round(Number(value) || 0);

/**
 * The buildings a yard keeps, in the order it keeps them: its Town Hall first,
 * then the rest in their own order; only one Town Hall and one cage. Throws
 * when the yard has no Town Hall (every yard needs exactly one).
 */
export const keptLiveBuildings = (buildings: readonly LiveBuilding[]): LiveBuilding[] => {
  const hall = buildings.find(([t]) => t === TOWN_HALL_TYPE);
  if (!hall) throw new Error("A yard without a Town Hall cannot be converted.");
  const kept: LiveBuilding[] = [hall];
  let caged = false;
  for (const building of buildings) {
    if (building[0] === TOWN_HALL_TYPE || !keepsBuilding(building[0])) continue;
    if (building[0] === CHAMPION_CAGE_TYPE) {
      if (caged) continue;
      caged = true;
    }
    kept.push(building);
  }
  return kept;
};

/** The slot a yard is made for: its ring (levels) and arm (frost pair). */
export type FrostSlot = Pick<WastelandSlot, "ring" | "arm">;

/** One live building as it stands in `slot`'s yard (without its id). */
export const frostBuildingOf = (
  [t, l, x, y]: LiveBuilding,
  slot: FrostSlot,
  allowed: readonly number[] = frostTowersOf(slot),
): Omit<FrostBuilding, "id"> => {
  const frost = LIVE_TO_FROST[t];
  let type = t;
  let level = Math.max(1, Math.floor(l) || 1);
  if (frost !== undefined && !isFrostmawTower(frost)) {
    // Walls and traps: always frost, one level.
    type = frost;
    level = 1;
  } else if (frost !== undefined && allowed.includes(frost)) {
    type = frost;
    level = ringFrostLevel(slot.ring);
  } else if (takesRingLevel(t)) {
    level = ringLevel(t, slot.ring);
  }
  const fort = ringFortification(type, slot.ring);
  return { X: whole(x), Y: whole(y), t: type, ...(level > 1 && { l: level }), ...(fort > 0 && { fort }) };
};

/**
 * A building of a Frostmaw yard (already converted) at `ring`'s levels: a
 * frost tower at the ring's toughness, a building that takes the ring's level
 * at its group's ({@link takesRingLevel}), the fortification its group's;
 * walls, traps and every other building keep their level. The saved Keep and
 * Ice Throne yards are brought to new ring numbers with it
 * (`scripts/wasteland/relevelYards.ts`). Pure.
 */
export const relevelledBuilding = <T extends { t: number; l?: number; fort?: number }>(building: T, ring: number): T => {
  let level = Math.max(1, Math.floor(Number(building.l ?? 1)) || 1);
  if (isFrostmawTower(building.t)) level = ringFrostLevel(ring);
  else if (takesRingLevel(building.t)) level = ringLevel(building.t, ring);
  const fort = ringFortification(building.t, ring);
  // Set in place, so a saved yard file keeps its keys' order.
  const out: { t: number; l?: number; fort?: number } = { ...building };
  if (level > 1) out.l = level;
  else delete out.l;
  if (fort > 0) out.fort = fort;
  else delete out.fort;
  return out as T;
};

/**
 * `buildings` as the Frostmaw yard of `slot` (its ring and arm), keyed by id
 * from "0". Throws when the yard has no Town Hall.
 */
export const frostYardFromLive = (buildings: readonly LiveBuilding[], slot: FrostSlot): Record<string, FrostBuilding> => {
  const allowed = frostTowersOf(slot);
  const out: Record<string, FrostBuilding> = {};
  keptLiveBuildings(buildings).forEach((building, id) => {
    out[String(id)] = { ...frostBuildingOf(building, slot, allowed), id };
  });
  return out;
};

/** How many of each type a converted yard holds (for the tables and the tests). */
export const frostCounts = (buildingdata: Readonly<Record<string, FrostBuilding>>): Record<number, number> => {
  const counts: Record<number, number> = {};
  for (const { t } of Object.values(buildingdata)) counts[t] = (counts[t] ?? 0) + 1;
  return counts;
};
