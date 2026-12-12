import type { BuildingDataMap } from "../../types/BuildingData.js";
import type { JsonObject } from "../../types/JsonObject.js";
import { HOUSING_BUNKER_BUILDING_TYPE } from "../monsters/transferRules.js";

/**
 * The level 6 Compound grant (beta 12, owner 5 Dec 2026, desk inferno-numbers).
 *
 * Beta 12 cuts a level 6 Compound's room from Flash's 1,820 to 1,500, because a
 * yard may now hold up to three of them. A player who already had a level 6
 * Compound (18 live yards on 12 Dec 2026) loses 320 room on it, so each gets
 * 14 days of the Inferno's Housing Expansion (`EXHI`, 1.25x: 1,875 on the one
 * Compound, at least the 1,820 they had), the owner's pick.
 *
 * It runs on the Inferno yard's catch-up (`catchUpInferno`), after the
 * buildings and before the monsters, so the first catch-up after the update,
 * whichever route runs it (the owner's load, an attack on the yard, a Moloch
 * attack start), already counts the expansion and culls nothing. A Compound
 * whose upgrade to level 6 was paid for and still running counts too.
 *
 * Once only: the first catch-up of every Inferno yard after the update writes
 * {@link COMPOUND_GRANT_KEY} into the yard's own `storedata`, granted or not,
 * and a yard with that entry is never looked at again. So a yard that reaches
 * level 6 later gets nothing, and a second run (two loads at once, a retry)
 * grants nothing more. The entry has no `e`, so the store's expiry never
 * removes it (`expireStoreItems`), as the free speed-up entries (`FREESP2`).
 *
 * Pure: mutates only the save it is handed.
 */

/** The `storedata` entry that marks a yard as looked at: `{ at, q }`, `q` 1 when it was granted. */
export const COMPOUND_GRANT_KEY = "CPD6";

/** The Inferno shop's Housing Expansion (`client/scripts/STORE.as:210`). */
export const INFERNO_HOUSING_EXPANSION = "EXHI";

/** How long the grant runs: 14 days. */
export const COMPOUND_GRANT_SECONDS = 14 * 86_400;

/** The level whose room beta 12 cut. */
const CUT_LEVEL = 6;

/** The parts of an Inferno yard the grant reads and writes. */
export interface CompoundGrantSave {
  buildingdata?: BuildingDataMap | null;
  storedata?: JsonObject | null;
}

/** Whether the yard has a Compound at level 6, or one whose upgrade to it is running. */
export const hasLevelSixCompound = (buildingdata: BuildingDataMap | null | undefined): boolean =>
  Object.values(buildingdata ?? {}).some((building) => {
    if (Number(building?.t) !== HOUSING_BUNKER_BUILDING_TYPE) return false;
    const level = Number(building.l) || 0;
    const upgrading = Number(building.cU) > 0;
    return level >= CUT_LEVEL || (upgrading && level === CUT_LEVEL - 1);
  });

/**
 * Grants a level 6 Compound holder 14 days of `EXHI`, once per yard.
 *
 * An `EXHI` already running is lengthened by the 14 days from its end, its
 * start kept; otherwise a new one runs from `now`. Its `q` is kept as it is
 * (1 for a new one), as a bought one's.
 *
 * @param save - The Inferno yard, mutated in place.
 * @param now - Unix seconds.
 * @returns True when this call granted the expansion.
 */
export const grantCompoundExpansion = (save: CompoundGrantSave, now: number): boolean => {
  if (save.storedata?.[COMPOUND_GRANT_KEY] !== undefined) return false;

  const storedata: JsonObject = { ...(save.storedata ?? {}) };
  const granted = hasLevelSixCompound(save.buildingdata);
  if (granted) {
    const running = storedata[INFERNO_HOUSING_EXPANSION] as JsonObject | undefined;
    const end = Number(running?.e);
    if (Number.isFinite(end) && end > now) {
      storedata[INFERNO_HOUSING_EXPANSION] = { ...running, e: end + COMPOUND_GRANT_SECONDS };
    } else {
      storedata[INFERNO_HOUSING_EXPANSION] = { q: 1, s: now, e: now + COMPOUND_GRANT_SECONDS };
    }
  }
  storedata[COMPOUND_GRANT_KEY] = { at: now, q: granted ? 1 : 0 };
  save.storedata = storedata;
  return granted;
};
