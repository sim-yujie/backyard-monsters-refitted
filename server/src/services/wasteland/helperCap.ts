import { countsTowardDamage, damagePercent, healthOf } from "../../game-rules/combat/damagePercent.js";
import { toCombatYard, type BuildingHealthMap, type CombatBuildingData } from "../../game-rules/combat/types.js";
import { HELPER_MAX_DAMAGE } from "./wasteland.js";

/**
 * A helping friend's attack held at {@link HELPER_MAX_DAMAGE} (owner, 13 Dec
 * 2026: only the caller clears a called yard). The fight itself is not
 * changed: the server's replay is the battle as it was fought, and the
 * helper keeps its loot. What the yard KEEPS for the next attack is held
 * back instead, so the map, the View and the caller's own attack all start
 * from the same 89%: a yard's damage is a pure function of its buildings'
 * health (`damagePercent.ts`), so the health has to say 89% too.
 *
 * The health this attack took is given back, a building at a time, until the
 * yard is under the clear: the biggest buildings first (the Town Hall, then
 * the silos; the fewest buildings stand again), each back to at most the
 * health it had before the attack, the last only as far as it needs. So the
 * caller always has something left to knock down, and nothing stands
 * stronger than this attack found it.
 */

/** What the yard keeps after a helper's attack. */
export interface HelperCapped {
  /** The health map to keep: the fight's own when it stayed under the cap. */
  readonly health: BuildingHealthMap;
  /** The yard's damage over that map, 0-100, not cut to a whole number. */
  readonly damage: number;
  /** Health was given back: the fight passed the cap. */
  readonly capped: boolean;
}

/**
 * The health a helper's attack leaves on the yard: `after` as it is when its
 * damage stays under the clear, else with health given back from what the
 * attack took (`before` → `after`) until it does.
 *
 * @param buildingdata - The yard as the attack's start served it (the replay's defender).
 * @param before - Its `buildinghealthdata` at the start (what earlier attacks left).
 * @param after - The replay's `buildinghealthdata` at the end.
 * @param firedTraps - The traps the fight set off (the replay's `firedTraps`): out of the sum, as the replay leaves them.
 */
export const helperCappedHealth = (
  buildingdata: Readonly<Record<string, CombatBuildingData>> | null | undefined,
  before: BuildingHealthMap,
  after: BuildingHealthMap,
  firedTraps: readonly number[] = [],
): HelperCapped => {
  const fired = new Set(firedTraps);
  // The replay's own kind for a Wasteland yard (`wastelandReplayInput`).
  const yard = toCombatYard({ kind: "tribe", buildingdata: buildingdata ?? {}, buildinghealthdata: before });
  const fought = damagePercent(yard, after, fired);
  if (Math.floor(fought) <= HELPER_MAX_DAMAGE) return { health: after, damage: fought, capped: false };

  const counted = yard.buildings.filter((building) => countsTowardDamage(building, after, fired));
  const totalMax = counted.reduce((sum, building) => sum + building.maxHp, 0);
  let total = counted.reduce((sum, building) => sum + healthOf(building, after), 0);
  // The least health standing for a damage under the clear: 100 - 100 * total / max < HELPER_MAX_DAMAGE + 1.
  const needed = Math.floor((totalMax * (100 - HELPER_MAX_DAMAGE - 1)) / 100) + 1;

  const health: Record<string, number> = { ...after };
  const back = counted
    .map((building) => ({ building, took: healthOf(building, before) - healthOf(building, after) }))
    .filter(({ took }) => took > 0)
    .sort((one, other) => other.building.maxHp - one.building.maxHp || one.building.id - other.building.id);
  for (const { building, took } of back) {
    if (total >= needed) break;
    const give = Math.min(took, Math.ceil(needed - total));
    health[String(building.id)] = Math.min(building.maxHp, healthOf(building, after) + give);
    total += give;
  }

  const damage = damagePercent(yard, health, fired);
  // Never past the cap: with nothing more to give back (a yard the cap did not hold before), what it had.
  if (Math.floor(damage) > HELPER_MAX_DAMAGE) return { health: { ...before }, damage: damagePercent(yard, before, fired), capped: true };
  return { health, damage, capped: true };
};
