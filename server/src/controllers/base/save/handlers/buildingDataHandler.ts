import { SaveKeys } from "../../../../enums/SaveKeys.js";
import { Save } from "../../../../database/models/save.model.js";
import { getCurrentDateTime } from "../../../../utils/getCurrentDateTime.js";
import { liveFiredTraps } from "../../../../services/yardplanner/firedTraps.js";
import {
  FIRED_TRAP_MAX,
  type BuildingDataMap,
  type FiredTrap,
} from "../../../../types/BuildingData.js";

enum Building {
  TRAP = 24,
  HEAVY_TRAP = 117,
}

/**
 * Updates buildingdata after an attack in a server-authoritative way.
 *
 * Non-trap buildings are never modified by attacks — their type, level, and
 * position are taken directly from the DB, so a hacker cannot modify them
 * by tampering with the network payload.
 *
 * The only legitimate change an attack makes to buildingdata is removing
 * triggered traps (types 24 and 117). We detect which traps were triggered
 * by checking which trap keys are absent from the client's submission.
 *
 * A triggered trap is not lost: it moves to `save.firedtraps` as
 * `{ t, X, Y, at, id }` and stands there as "used" until the player arms it
 * again (`services/yardplanner/firedTraps.ts`), newest last and capped at
 * {@link FIRED_TRAP_MAX}.
 *
 * @param {Record<string, any> | null} buildingData - The building data submitted by the attacker
 * @param {Save} save - The defender's save record
 */
export const buildingDataHandler = (buildingData: Record<string, any> | null, save: Save) => {
  if (!buildingData) return;

  const savedBuildingData = save.buildingdata || {};

  const result: BuildingDataMap = {};
  const fired: FiredTrap[] = [];
  const at = getCurrentDateTime();

  for (const [key, building] of Object.entries(savedBuildingData)) {
    const isTrap = building.t === Building.TRAP || building.t === Building.HEAVY_TRAP;

    if (isTrap) {
      // Keep the trap only if the client still reports it as present.
      // Absent = triggered during the attack, so we drop it.
      if (buildingData[key]) result[key] = building;
      else {
        fired.push({
          t: Number(building.t),
          X: Number(building.X),
          Y: Number(building.Y),
          at,
          id: Number(building.id ?? key),
        });
      }
    } else {
      // Non-trap buildings are never modified by attacks - always keep DB value.
      result[key] = building;
    }
  }

  save[SaveKeys.BUILDINGDATA] = result;

  if (fired.length > 0) {
    const kept = Array.isArray(save.firedtraps) ? save.firedtraps : [];
    // Older entries the yard has no place for go (`liveFiredTraps`): a trap
    // rebuilt by hand on an old one's spot that has now fired again is one
    // used trap, not two (player report 2026-11-12, 24 + 17 = 41).
    save.firedtraps = liveFiredTraps({
      type: save.type,
      buildingdata: result,
      buildinghealthdata: save.buildinghealthdata,
      firedtraps: [...kept, ...fired],
    }).slice(-FIRED_TRAP_MAX);
  }
};
