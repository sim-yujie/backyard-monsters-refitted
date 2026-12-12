import { fortifyStepsOf, maxLevel } from "../buildingCosts.js";
import {
  AURORA_BEACON_TYPE,
  FROST_SPIRE_TYPE,
  FROSTMAW_LEVELS,
  FROSTMAW_TOWER_TYPES,
  HUSH_TOTEM_TYPE,
  ICICLE_LANCE_TYPE,
  isFrostmawTower,
  SNOWBALL_MORTAR_TYPE,
} from "../../game-rules/combat/frostmaw.js";
import { WASTELAND_ARMS, WASTELAND_RING_TOUGHNESS, type WastelandSlot } from "./wastelandMap.js";
import { WASTELAND_LEVEL_GROUPS, WASTELAND_RINGS, wastelandLevelGroup } from "./wastelandNumbers.js";

/**
 * Which Frostmaw towers each arm of the Frozen Wasteland holds (owner, 11 Dec
 * 2026): TWO frost tower types per arm, all five on the Ice Throne. Every arm
 * keeps its Rime Walls and Ice Spike Traps.
 *
 * THE ONE PLACE the pairs are set. Arms are counted clockwise from the top
 * (`wastelandMap.ts`, arm index 0-5 = the map's arm 1-6):
 *
 * | arm | frost towers                    |
 * |-----|---------------------------------|
 * | 1   | Frost Spire + Aurora Beacon     |
 * | 2   | Aurora Beacon + Icicle Lance    |
 * | 3   | Icicle Lance + Snowball Mortar  |
 * | 4   | Snowball Mortar + Hush Totem    |
 * | 5   | Hush Totem + Frost Spire        |
 * | 6   | Hush Totem + Aurora Beacon      |
 *
 * A live tower turns frost by its kind (`services/wasteland/frostConvert.ts`:
 * Cannon to Mortar, Sniper to Lance, Quake to Spire, Magma to Hush, Railgun
 * to Beacon). One whose frost type is not one of its arm's two stands as the
 * normal tower it came from ({@link NORMAL_TOWER_FOR} when only the frost
 * type is known), at the ring's normal level ({@link ringLevel}).
 */
export const WASTELAND_ARM_PAIRS: readonly (readonly [number, number])[] = [
  [FROST_SPIRE_TYPE, AURORA_BEACON_TYPE],
  [AURORA_BEACON_TYPE, ICICLE_LANCE_TYPE],
  [ICICLE_LANCE_TYPE, SNOWBALL_MORTAR_TYPE],
  [SNOWBALL_MORTAR_TYPE, HUSH_TOTEM_TYPE],
  [HUSH_TOTEM_TYPE, FROST_SPIRE_TYPE],
  [HUSH_TOTEM_TYPE, AURORA_BEACON_TYPE],
];

if (WASTELAND_ARM_PAIRS.length !== WASTELAND_ARMS) throw new Error("wastelandArms: one pair per arm");

/**
 * The normal tower each frost tower is made from (owner, 11 Dec 2026), read
 * backwards: what a frost tower an arm does not hold stands as. A Snowball
 * Mortar may also have come from a Spurtz cannon; with only the frost type to
 * go on it stands as a Cannon.
 */
export const NORMAL_TOWER_FOR: Readonly<Record<number, number>> = {
  [FROST_SPIRE_TYPE]: 129, // Quake Tower
  [AURORA_BEACON_TYPE]: 118, // Railgun
  [ICICLE_LANCE_TYPE]: 21, // Sniper Tower
  [SNOWBALL_MORTAR_TYPE]: 20, // Cannon Tower
  [HUSH_TOTEM_TYPE]: 132, // Magma Tower
};

/** The frost tower types slot `slot`'s yard may hold: its arm's two, all five on the Ice Throne. */
export const frostTowersOf = (slot: Pick<WastelandSlot, "arm">): readonly number[] => {
  if (slot.arm === null) return FROSTMAW_TOWER_TYPES;
  return WASTELAND_ARM_PAIRS[slot.arm] ?? [];
};

const ringOf = (ring: number): number => Math.max(0, Math.min(WASTELAND_RINGS - 1, Math.floor(ring) || 0));

/** The level a frost tower stands at in ring `ring`: the ring's toughness (1-5). */
export const ringFrostLevel = (ring: number): number =>
  Math.max(1, Math.min(FROSTMAW_LEVELS, WASTELAND_RING_TOUGHNESS[ringOf(ring)] ?? 1));

/**
 * The level a normal defensive tower, Monster Bunker, harvester or Storage
 * Silo of `type` stands at in ring `ring`: its group's
 * (`WASTELAND_LEVEL_GROUPS`), held to the type's own top level.
 */
export const ringLevel = (type: number, ring: number): number => {
  const top = maxLevel(type);
  const level = wastelandLevelGroup(type).levels[ringOf(ring)] ?? 1;
  return top > 0 ? Math.min(level, top) : level;
};

/** Whether a building of `type` can be fortified (the main yard's fortify ladders). */
export const canFortify = (type: number): boolean => fortifyStepsOf(type, "main").length > 0;

/**
 * The fortification a building of `type` holds in ring `ring`: its group's
 * (`WASTELAND_LEVEL_GROUPS`), held to its fortify ladder; 0 when it cannot be
 * fortified.
 */
export const ringFortification = (type: number, ring: number): number =>
  canFortify(type)
    ? Math.min(fortifyStepsOf(type, "main").length, wastelandLevelGroup(type).fortification[ringOf(ring)] ?? 0)
    : 0;

/** One tower group's numbers in a ring, as the Wasteland yard editor shows them. */
export interface RingGroupLevel {
  readonly name: string;
  readonly level: number;
  readonly fort: number;
}

/** Each group's level and fortification in ring `ring` (`WASTELAND_LEVEL_GROUPS`), in the table's order. */
export const ringGroupLevels = (ring: number): RingGroupLevel[] =>
  WASTELAND_LEVEL_GROUPS.map((group) => ({
    name: group.name,
    level: group.levels[ringOf(ring)] ?? 1,
    fort: group.fortification[ringOf(ring)] ?? 0,
  }));

/** One building as a layout spells it: type `t`, level `l`, fortification `fort`, and the rest kept. */
interface ArmBuilding {
  readonly t?: unknown;
  readonly l?: unknown;
  readonly fort?: unknown;
}

/**
 * `buildings` as slot `slot`'s arm holds them: each frost tower the arm does
 * not hold stands as its normal tower ({@link NORMAL_TOWER_FOR}) at the
 * ring's level and fortification. Everything else, the arm's own frost
 * towers, walls and traps included, is kept as it is. Pure; a yard already
 * right comes back equal.
 */
export const armYard = <T extends ArmBuilding>(
  buildings: Readonly<Record<string, T>>,
  slot: Pick<WastelandSlot, "arm" | "ring">,
): Record<string, T> => {
  const allowed = frostTowersOf(slot);
  const out: Record<string, T> = {};
  for (const [key, building] of Object.entries(buildings)) {
    const type = Math.floor(Number(building.t));
    const normal = NORMAL_TOWER_FOR[type];
    if (!isFrostmawTower(type) || allowed.includes(type) || normal === undefined) {
      out[key] = building;
      continue;
    }
    const { fort: _fort, ...rest } = building as T & { fort?: unknown };
    const fort = ringFortification(normal, slot.ring);
    out[key] = { ...rest, t: normal, l: ringLevel(normal, slot.ring), ...(fort > 0 && { fort }) } as unknown as T;
  }
  return out;
};
