import {
  AURORA_BEACON_TYPE,
  FROST_SPIRE_TYPE,
  FROSTMAW_TOWER_TYPES,
  HUSH_TOTEM_TYPE,
  ICICLE_LANCE_TYPE,
  isFrostmawTower,
  SNOWBALL_MORTAR_TYPE,
} from "../../game-rules/combat/frostmaw.js";
import { WASTELAND_ARMS, type WastelandSlot } from "./wastelandMap.js";

/**
 * Which Frostmaw tower each arm of the Frozen Wasteland holds (owner, 9 Dec
 * 2026, desk wl-numbers / wl-numbers-r2): ONE frost tower type per arm for
 * arms 1-5, arm 6 the walls-and-traps arm with no frost tower, and the Ice
 * Throne all five. Every arm keeps its Rime Walls and Ice Spike Traps.
 *
 * THE ONE PLACE the order is set. Arms are counted clockwise from the top
 * (`wastelandMap.ts`, arm index 0-5 = the map's arm 1-6), in the order the
 * owner saw on the desk picture:
 *
 * | arm | frost tower       |
 * |-----|-------------------|
 * | 1   | Frost Spire       |
 * | 2   | Aurora Beacon     |
 * | 3   | Icicle Lance      |
 * | 4   | Snowball Mortar   |
 * | 5   | Hush Totem        |
 * | 6   | none (walls + traps) |
 *
 * An arm yard's other frost towers stand as the normal tower they were made
 * from (`frostConvert.ts`, read backwards: {@link NORMAL_TOWER_FOR}), so an
 * arm whose frost tower does no damage (the Spire slows, the Beacon heals,
 * the Hush stops healing) still shoots back. The towers keep their places and
 * the ring's level ladder: a frost level `k` (1-5) stands as normal level
 * `2k`, held to the normal tower's top level.
 */
export const WASTELAND_ARM_TOWERS: readonly (number | null)[] = [
  FROST_SPIRE_TYPE,
  AURORA_BEACON_TYPE,
  ICICLE_LANCE_TYPE,
  SNOWBALL_MORTAR_TYPE,
  HUSH_TOTEM_TYPE,
  null,
];

if (WASTELAND_ARM_TOWERS.length !== WASTELAND_ARMS) throw new Error("wastelandArms: one entry per arm");

/** The normal tower a frost tower stands as on an arm that does not hold it, and that tower's top level. */
export const NORMAL_TOWER_FOR: Readonly<Record<number, { readonly type: number; readonly top: number }>> = {
  [FROST_SPIRE_TYPE]: { type: 25, top: 8 }, // Tesla Tower
  [AURORA_BEACON_TYPE]: { type: 115, top: 8 }, // Aerial Defense Tower
  [ICICLE_LANCE_TYPE]: { type: 21, top: 10 }, // Sniper Tower
  [SNOWBALL_MORTAR_TYPE]: { type: 20, top: 10 }, // Cannon Tower
  [HUSH_TOTEM_TYPE]: { type: 23, top: 8 }, // Laser Tower (a Bunker would stand empty: Wasteland yards hold no defenders)
};

/** The frost tower types slot `slot`'s yard may hold: its arm's one, none on arm 6, all five on the Ice Throne. */
export const frostTowersOf = (slot: Pick<WastelandSlot, "arm">): readonly number[] => {
  if (slot.arm === null) return FROSTMAW_TOWER_TYPES;
  const tower = WASTELAND_ARM_TOWERS[slot.arm];
  return tower === null || tower === undefined ? [] : [tower];
};

/** One building as a layout spells it: type `t`, level `l`, and the rest kept. */
interface ArmBuilding {
  readonly t?: unknown;
  readonly l?: unknown;
}

/**
 * `buildings` as slot `slot`'s arm holds them: each frost tower the arm does
 * not hold stands as its normal tower ({@link NORMAL_TOWER_FOR}) at level
 * `2 x` its frost level. Everything else, the arm's own frost tower, walls and
 * traps included, is kept as it is. Pure; a yard already right comes back equal.
 */
export const armYard = <T extends ArmBuilding>(
  buildings: Readonly<Record<string, T>>,
  slot: Pick<WastelandSlot, "arm">,
): Record<string, T> => {
  const allowed = frostTowersOf(slot);
  const out: Record<string, T> = {};
  for (const [key, building] of Object.entries(buildings)) {
    const type = Math.floor(Number(building.t));
    const normal = NORMAL_TOWER_FOR[type];
    if (!isFrostmawTower(type) || allowed.includes(type) || !normal) {
      out[key] = building;
      continue;
    }
    const frostLevel = Math.max(1, Math.floor(Number(building.l ?? 1)) || 1);
    out[key] = { ...building, t: normal.type, l: Math.min(normal.top, 2 * frostLevel) };
  }
  return out;
};
