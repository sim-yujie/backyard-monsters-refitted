import { CHRISTMAS_GIFT_TYPE } from "../../game-data/buildingFootprints.js";
import type { BuildingDataMap } from "../../types/BuildingData.js";
import { readSchedule, type GiftFlag } from "./raidSchedule.js";

/**
 * Reading the Christmas present off a yard's own row (`aiattacks.gift`,
 * building 170), with no query: what the load, the landing and a visitor's
 * view share (`christmasGift.ts`).
 */

/** Whether the yard's present is there to unwrap. */
export const giftWaits = (gift: GiftFlag | undefined, now: number): gift is GiftFlag =>
  gift !== undefined && gift.doneAt === undefined && now < gift.expiresAt;

export const hasPresent = (buildingdata: BuildingDataMap | null | undefined): boolean =>
  Object.values(buildingdata ?? {}).some((building) => Number(building?.t) === CHRISTMAS_GIFT_TYPE);

/** `buildingdata` with the present gone. */
export const withoutPresent = (buildingdata: BuildingDataMap): BuildingDataMap =>
  Object.fromEntries(Object.entries(buildingdata).filter(([, building]) => Number(building?.t) !== CHRISTMAS_GIFT_TYPE));

/**
 * The yard as anyone may see it: without a present whose week is over, which
 * stays on the row until its owner next loads.
 */
export const withoutStaleGift = (
  buildingdata: BuildingDataMap | null | undefined,
  aiattacks: unknown,
  now: number
): BuildingDataMap | null | undefined =>
  hasPresent(buildingdata) && !giftWaits(readSchedule(aiattacks).gift, now)
    ? withoutPresent(buildingdata as BuildingDataMap)
    : buildingdata;
