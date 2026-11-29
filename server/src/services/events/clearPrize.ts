import {
  SPURTZ_TOP_TIER,
  isSpurtzCannonType,
  spurtzTierOf,
  spurtzTypeForTier,
} from "../../config/SpurtzConfig.js";
import { Reward } from "../../enums/Rewards.js";
import type { BuildingDataMap } from "../../types/BuildingData.js";
import type { JsonObject } from "../../types/JsonObject.js";
import { yardRefusedErr } from "../yard/yardErrors.js";
import { grantCrystals } from "./championCrystals.js";
import type { ClearPrize } from "./eventClears.js";

/**
 * What a battle event clear's prize does to the main yard (beta 10, owner
 * 30 Nov 2026; the clears themselves are `eventClears.ts`). Pure: each
 * function hands back fresh slices for the yard action to write
 * (`controllers/yard/clearPick.ts`).
 *
 * - **Crystal**: one champion crystal into the bank, the same
 *   `Reward.MM_CRYSTALS` the Abilities view spends (`championCrystals.ts`:
 *   spare ones stay banked, owned champions only, levels 3/4/5).
 * - **Cannon**: the Spurtz Cannon's next tier (`config/SpurtzConfig.ts`):
 *   none -> plain -> Gold -> Black. Every Spurtz Cannon standing in the yard
 *   becomes the new tier's in place: the same building id, level, place,
 *   damage and any upgrade under way (the three cost the same, as Flash's
 *   plain and Black did), so nothing else about it moves. With none standing,
 *   the tier waits in `rewards` and the build menu offers that tier's cannon
 *   (level 1 is free and instant, as Flash's).
 * - Once the cannon is Black, a clear's prize is a crystal: the cannon is
 *   refused (`409 cannonTop`) and the page offers only the crystal.
 */

export interface ClearPrizePlan {
  readonly prize: ClearPrize;
  /** The yard's `rewards` after it. */
  readonly rewards: JsonObject;
  /** The yard's buildings after it, when a cannon in it changed tier. */
  readonly buildingdata?: BuildingDataMap;
  /** The cannon tier now, 0-3. */
  readonly tier: number;
  /** The building type the tier builds now (null at tier 0). */
  readonly cannon: number | null;
  /** The ids of the cannons that changed tier in place. */
  readonly upgraded: readonly string[];
  /** Crystals held now. */
  readonly crystals: number;
}

const baseRewards = (rewards: unknown): JsonObject =>
  rewards && typeof rewards === "object" ? { ...(rewards as JsonObject) } : {};

/** Whether a clear's prize can still be the cannon: it is not Black yet. */
export const canRaiseCannon = (rewards: unknown): boolean => spurtzTierOf(rewards) < SPURTZ_TOP_TIER;

/**
 * The Spurtz Cannon one tier up: the tier in `rewards`, and every Spurtz
 * Cannon in `buildingdata` turned into the new tier's type, all else kept.
 *
 * @throws `409 cannonTop` when it is Black already.
 */
export const raiseCannonTier = (save: { rewards?: unknown; buildingdata?: BuildingDataMap | null }) => {
  const before = spurtzTierOf(save.rewards);
  if (before >= SPURTZ_TOP_TIER) {
    throw yardRefusedErr("cannonTop", "Your Spurtz Cannon is Black already: take a crystal.", { tier: before });
  }
  const tier = before + 1;
  const cannon = spurtzTypeForTier(tier)!;
  const rewards: JsonObject = {
    ...baseRewards(save.rewards),
    [Reward.SPURTZ_TIER]: { id: Reward.SPURTZ_TIER, value: tier },
  };
  const upgraded: string[] = [];
  const buildings: BuildingDataMap = { ...(save.buildingdata ?? {}) };
  for (const [id, building] of Object.entries(buildings)) {
    if (!building || !isSpurtzCannonType(Number(building.t)) || Number(building.t) === cannon) continue;
    buildings[id] = { ...building, t: cannon };
    upgraded.push(id);
  }
  return { rewards, tier, cannon, upgraded, ...(upgraded.length > 0 && { buildingdata: buildings }) };
};

/**
 * The outcome of a clear's `prize` on `save`.
 *
 * @throws `409 cannonTop` for the cannon once it is Black.
 */
export const planClearPrize = (
  save: { rewards?: unknown; buildingdata?: BuildingDataMap | null },
  prize: ClearPrize
): ClearPrizePlan => {
  if (prize === "crystal") {
    const paid = grantCrystals(save.rewards, 1);
    const tier = spurtzTierOf(paid.rewards);
    return { prize, rewards: paid.rewards, tier, cannon: spurtzTypeForTier(tier), upgraded: [], crystals: paid.held };
  }
  const raised = raiseCannonTier(save);
  return { prize, ...raised, crystals: grantCrystals(raised.rewards, 0).held };
};
