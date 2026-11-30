import {
  SECOND_CANNON_TIER,
  SPURTZ_CANNON_LIMIT,
  SPURTZ_TOP_TIER,
  UPGRADE_ORDER,
  spurtzCannonsOf,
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
 * The prizes on offer depend on the Spurtz Cannons won (`config/SpurtzConfig.ts`,
 * at most two; owner: "if they already have one, they can choose to collect
 * another cannon, upgrade their existing cannon, or get the gem"):
 *
 * - **cannon**: one more Spurtz Cannon, while fewer than two are won. The
 *   first is plain; another arrives at `SECOND_CANNON_TIER`. It waits in
 *   `rewards` and Build → Defensive offers it (level 1 is free and instant).
 * - **upgrade**: a cannon won goes up a tier, none -> plain -> Gold -> Black
 *   (`UPGRADE_ORDER`: the lower-tier one first, or both). The one standing in
 *   the yard becomes the new tier's in place: the same building id, level,
 *   place, damage and any upgrade under way (the three cost the same, as
 *   Flash's plain and Black did). One won but not built yet just goes up.
 * - **crystal**: one champion crystal into the bank, the same
 *   `Reward.MM_CRYSTALS` the Abilities view spends (`championCrystals.ts`).
 *
 * With two Black cannons won, a clear's prize is a crystal only.
 */

/** What the cannon prizes would do for this yard now. */
export interface CannonOffer {
  /** The cannons won, as tiers. */
  readonly cannons: readonly number[];
  /** A new cannon can be won, and its tier. */
  readonly add: number | null;
  /** The cannons a tier up would raise, by index in {@link cannons}; empty when none can go up. */
  readonly upgrade: readonly number[];
}

/** The cannon prizes open to a yard with these `rewards`. */
export const cannonOfferOf = (rewards: unknown): CannonOffer => {
  const cannons = spurtzCannonsOf(rewards);
  const add =
    cannons.length >= SPURTZ_CANNON_LIMIT ? null : cannons.length === 0 || SECOND_CANNON_TIER === "plain" ? 1 : cannons[0]!;
  const below = cannons.map((tier, index) => ({ tier, index })).filter(({ tier }) => tier < SPURTZ_TOP_TIER);
  let upgrade: number[] = [];
  if (below.length > 0) {
    if (UPGRADE_ORDER === "both") upgrade = below.map(({ index }) => index);
    else {
      const lowest = Math.min(...below.map(({ tier }) => tier));
      upgrade = [below.find(({ tier }) => tier === lowest)!.index];
    }
  }
  return { cannons, add, upgrade };
};

export interface ClearPrizePlan {
  readonly prize: ClearPrize;
  /** The yard's `rewards` after it. */
  readonly rewards: JsonObject;
  /** The yard's buildings after it, when a cannon in it changed tier. */
  readonly buildingdata?: BuildingDataMap;
  /** The cannons won now, as tiers. */
  readonly cannons: readonly number[];
  /** The building type the prize concerns: the new cannon's, or the raised one's new type. */
  readonly cannon: number | null;
  /** The ids of the cannons in the yard that changed tier in place. */
  readonly upgraded: readonly string[];
  /** Crystals held now. */
  readonly crystals: number;
}

const baseRewards = (rewards: unknown): JsonObject =>
  rewards && typeof rewards === "object" ? { ...(rewards as JsonObject) } : {};

const withCannons = (rewards: unknown, cannons: readonly number[]): JsonObject => ({
  ...baseRewards(rewards),
  [Reward.SPURTZ_CANNONS]: { id: Reward.SPURTZ_CANNONS, value: [...cannons] },
});

/**
 * The outcome of a clear's `prize` on `save`.
 *
 * Refusals: `409 cannonsFull` (two cannons won already), `409 cannonTop`
 * (no cannon won, or every one is Black: nothing to raise).
 */
export const planClearPrize = (
  save: { rewards?: unknown; buildingdata?: BuildingDataMap | null },
  prize: ClearPrize
): ClearPrizePlan => {
  const offer = cannonOfferOf(save.rewards);
  if (prize === "crystal") {
    const paid = grantCrystals(save.rewards, 1);
    return { prize, rewards: paid.rewards, cannons: offer.cannons, cannon: null, upgraded: [], crystals: paid.held };
  }
  if (prize === "cannon") {
    if (offer.add === null) {
      throw yardRefusedErr("cannonsFull", `You have ${SPURTZ_CANNON_LIMIT} Spurtz Cannons already.`, {
        limit: SPURTZ_CANNON_LIMIT,
      });
    }
    const cannons = [...offer.cannons, offer.add];
    const rewards = withCannons(save.rewards, cannons);
    return { prize, rewards, cannons, cannon: spurtzTypeForTier(offer.add), upgraded: [], crystals: grantCrystals(rewards, 0).held };
  }
  if (offer.upgrade.length === 0) {
    throw yardRefusedErr(
      "cannonTop",
      offer.cannons.length === 0 ? "You have no Spurtz Cannon to upgrade." : "Your Spurtz Cannons are Black already.",
      { cannons: offer.cannons }
    );
  }
  // Each cannon raised turns one standing cannon of its old tier into the new
  // tier's, in place; one won but not built yet just goes up.
  const cannons = [...offer.cannons];
  const buildings: BuildingDataMap = { ...(save.buildingdata ?? {}) };
  const upgraded: string[] = [];
  let cannon: number | null = null;
  for (const index of offer.upgrade) {
    const from = spurtzTypeForTier(cannons[index]!)!;
    cannons[index] = cannons[index]! + 1;
    const to = spurtzTypeForTier(cannons[index]!)!;
    cannon = to;
    const standing = Object.entries(buildings)
      .filter(([id, building]) => building && Number(building.t) === from && !upgraded.includes(id))
      .sort(([, a], [, b]) => (Number(b!.l) || 0) - (Number(a!.l) || 0))[0];
    if (standing) {
      buildings[standing[0]] = { ...standing[1]!, t: to };
      upgraded.push(standing[0]);
    }
  }
  const rewards = withCannons(save.rewards, cannons);
  return {
    prize,
    rewards,
    cannons,
    cannon,
    upgraded,
    crystals: grantCrystals(rewards, 0).held,
    ...(upgraded.length > 0 && { buildingdata: buildings }),
  };
};
