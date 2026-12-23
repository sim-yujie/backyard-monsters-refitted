import type { ArmTrapsBody } from "../../schemas/YardSchemas.js";
import { costOf } from "../../game-data/buildingCosts.js";
import type { BuildingData, BuildingDataMap, BuildingHealthData, FiredTrap } from "../../types/BuildingData.js";
import type { JsonObject } from "../../types/JsonObject.js";
import { isShort, pointsForBuild, shortfall, sumCosts, yardKindOf, type ResourceAmounts } from "../yardplanner/costs.js";
import { liveFiredTraps, type UsedTrap } from "../yardplanner/firedTraps.js";
import { yardRefusedErr } from "./yardErrors.js";

/**
 * `POST /bm/yard/traps/arm`: used traps armed again on their spot (owner,
 * 22 Dec 2026), one tapped trap or all of them.
 *
 * - The price is the trap's full build price each, in the yard's own
 *   resources, and the same empire points: what the Layout window's Re-arm
 *   always charged and gave.
 * - All or nothing, as Re-arm was: short of the whole price, nothing is armed
 *   and `409 shortfall` says what is missing. The player can still tap traps
 *   one at a time.
 * - The page sends the ids it showed a price for. One that is no longer used
 *   (a second tap, another device) is skipped and not charged; with none left
 *   it is `409 notUsed`. The wrapper runs a player's requests one after the
 *   other under the row lock and refuses while an attack or raid is on, so
 *   nothing is charged twice or armed for free.
 * - A trap comes back under its own building id, so saved layouts still name
 *   it. Its old health entry (the 0 it went off with) goes.
 *
 * Pure: no database, no clock.
 */

/** The parts of a save arming reads. */
export interface ArmTrapsSave {
  type?: string | null;
  buildingdata?: BuildingDataMap | null;
  buildinghealthdata?: BuildingHealthData | null;
  resources?: JsonObject | null;
  firedtraps?: FiredTrap[] | null;
}

/** `report` of `POST /bm/yard/traps/arm`. */
export interface ArmTrapsReport {
  /** The building ids armed. */
  armed: number[];
  cost: ResourceAmounts;
  points: number;
}

/** `buildingdata` and health with `traps` standing armed. */
export const standArmed = (
  save: Pick<ArmTrapsSave, "buildingdata" | "buildinghealthdata">,
  traps: readonly Pick<UsedTrap, "id" | "t" | "X" | "Y">[]
): { buildingdata: BuildingDataMap; buildinghealthdata: BuildingHealthData } => {
  const buildingdata: BuildingDataMap = { ...(save.buildingdata ?? {}) };
  const buildinghealthdata: BuildingHealthData = { ...(save.buildinghealthdata ?? {}) };
  for (const { id, t, X, Y } of traps) {
    // Finished at level 1, as the build route writes a trap.
    buildingdata[String(id)] = { id, t, X, Y } as unknown as BuildingData;
    delete buildinghealthdata[String(id)];
  }
  return { buildingdata, buildinghealthdata };
};

/**
 * Arms the used traps `ids` names.
 *
 * @param save - The caught-up yard (read only).
 * @throws `409 notUsed`, `409 shortfall`.
 */
export const planArmTraps = (save: ArmTrapsSave, { ids }: Pick<ArmTrapsBody, "ids">) => {
  const kind = yardKindOf(save);
  const used = liveFiredTraps(save);
  const wanted = new Set(ids);
  // A type this yard's table does not price (a Heavy Trap in the Inferno) cannot be bought there either.
  const arming = used.filter((trap) => wanted.has(trap.id) && costOf(trap.t, kind)?.costs[0]);
  if (arming.length === 0) {
    throw yardRefusedErr("notUsed", ids.length === 1 ? "That trap is not used any more." : "None of those traps are used any more.");
  }

  const steps = arming.map((trap) => costOf(trap.t, kind)!.costs[0]!);
  const { r1, r2, r3, r4 } = sumCosts(steps);
  const cost: ResourceAmounts = { r1, r2, r3, r4 };
  const missing = shortfall(save.resources, cost);
  if (isShort(missing)) {
    throw yardRefusedErr("shortfall", "You do not have enough resources to arm that many traps.", { shortfall: missing });
  }

  const armed = new Set(arming.map((trap) => trap.id));
  const points = steps.reduce((total, step) => total + pointsForBuild(step), 0);
  const report: ArmTrapsReport = { armed: [...armed], cost, points };
  return {
    report,
    slices: { ...standArmed(save, arming), firedtraps: used.filter((trap) => !armed.has(trap.id)) },
    debit: cost,
    // No `boardPoints`: a trap never counts on an outpost's board (`outpostEarned.ts`).
    points,
  };
};
