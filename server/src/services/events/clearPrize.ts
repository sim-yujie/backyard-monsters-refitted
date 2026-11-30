import {
  SECOND_CANNON_TIER,
  SPURTZ_CANNON_LIMIT,
  SPURTZ_TOP_TIER,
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
 * A yard wins at most two Spurtz Cannons (`config/SpurtzConfig.ts`), kept as
 * their tiers in `rewards`. The page always shows three cards (owner):
 * cannon 1, cannon 2 and the crystal.
 *
 * - **cannon**: one more Spurtz Cannon, while fewer than two are won. The
 *   first is plain; another arrives at `SECOND_CANNON_TIER` (plain). It waits
 *   in `rewards` and Build → Defensive offers it (level 1 is free and instant).
 * - **upgrade**: the cannon the player picks (`slot`, 0 or 1, in the order
 *   won) goes up a tier, plain -> Gold -> Black. Each slot stands for one
 *   cannon in the yard, matched by {@link matchCannons}; the page names that
 *   building (`cannon`) and the server refuses the pick when its own match
 *   differs (a stale page), so the cannon the player saw is the one that
 *   turns. It turns in place: the same building id, level, place, damage and
 *   any upgrade under way (the three cost the same, as Flash's plain and
 *   Black did). A cannon won but not built yet just goes up.
 * - **crystal**: one champion crystal into the bank, the same
 *   `Reward.MM_CRYSTALS` the Abilities view spends (`championCrystals.ts`).
 *
 * A Black cannon cannot go up; with two Black, a clear's prize is the crystal.
 */

/** One cannon won and the building in the yard that stands for it, if built. */
export interface CannonSlot {
  readonly slot: number;
  readonly tier: number;
  readonly building: { readonly id: number; readonly level: number } | null;
}

const levelOf = (raw: unknown): number => Math.max(0, Math.floor(Number(raw) || 0));

/**
 * Each cannon won, in the order won, with the standing cannon of its tier
 * that stands for it: for each in turn, the highest-level one of that type
 * not taken yet (the lowest id on a tie). The page's `cannonSlots`
 * (`web/src/game/events/clearPicks.ts`) is the same rule.
 */
export const matchCannons = (cannons: readonly number[], buildingdata: BuildingDataMap | null | undefined): CannonSlot[] => {
  const standing = Object.entries(buildingdata ?? {})
    .filter(([, building]) => building)
    .map(([key, building]) => ({ id: Number(building!.id ?? key), type: Number(building!.t), level: levelOf(building!.l) }))
    .filter((one) => Number.isFinite(one.id))
    .sort((a, b) => b.level - a.level || a.id - b.id);
  const taken = new Set<number>();
  return cannons.map((tier, slot) => {
    const type = spurtzTypeForTier(tier);
    const one = standing.find((building) => building.type === type && !taken.has(building.id));
    if (one) taken.add(one.id);
    return { slot, tier, building: one ? { id: one.id, level: one.level } : null };
  });
};

/** The tier a new cannon would arrive at, or null with two won. */
export const nextCannonTier = (cannons: readonly number[]): number | null =>
  cannons.length >= SPURTZ_CANNON_LIMIT ? null : cannons.length === 0 || SECOND_CANNON_TIER === "plain" ? 1 : cannons[0]!;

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

/** Which cannon an upgrade is for: its slot, and the building the page showed for it (none: not built). */
export interface UpgradeTarget {
  readonly slot?: number | undefined;
  readonly cannon?: number | undefined;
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
 * Refusals: `409 cannonsFull` (two won already), `409 noCannon` (no such
 * cannon won), `409 staleCannon` (the building named is not the one standing
 * for that cannon now: the page is out of date), `409 cannonTop` (that cannon
 * is Black).
 */
export const planClearPrize = (
  save: { rewards?: unknown; buildingdata?: BuildingDataMap | null },
  prize: ClearPrize,
  target: UpgradeTarget = {}
): ClearPrizePlan => {
  const cannons = spurtzCannonsOf(save.rewards);
  if (prize === "crystal") {
    const paid = grantCrystals(save.rewards, 1);
    return { prize, rewards: paid.rewards, cannons, cannon: null, upgraded: [], crystals: paid.held };
  }
  if (prize === "cannon") {
    const add = nextCannonTier(cannons);
    if (add === null) {
      throw yardRefusedErr("cannonsFull", `You have ${SPURTZ_CANNON_LIMIT} Spurtz Cannons already.`, {
        limit: SPURTZ_CANNON_LIMIT,
      });
    }
    const after = [...cannons, add];
    const rewards = withCannons(save.rewards, after);
    return { prize, rewards, cannons: after, cannon: spurtzTypeForTier(add), upgraded: [], crystals: grantCrystals(rewards, 0).held };
  }

  const slots = matchCannons(cannons, save.buildingdata);
  const chosen = target.slot === undefined ? undefined : slots[target.slot];
  if (!chosen) throw yardRefusedErr("noCannon", "Pick one of your Spurtz Cannons to upgrade.", { slot: target.slot ?? null });
  if ((chosen.building?.id ?? null) !== (target.cannon ?? null)) {
    throw yardRefusedErr("staleCannon", "Your yard has changed: open the prize again.", {
      slot: chosen.slot,
      cannon: chosen.building?.id ?? null,
    });
  }
  if (chosen.tier >= SPURTZ_TOP_TIER) {
    throw yardRefusedErr("cannonTop", "That Spurtz Cannon is Black already.", { slot: chosen.slot });
  }
  const after = [...cannons];
  after[chosen.slot] = chosen.tier + 1;
  const to = spurtzTypeForTier(chosen.tier + 1)!;
  const rewards = withCannons(save.rewards, after);
  const plan = { prize, rewards, cannons: after, cannon: to, crystals: grantCrystals(rewards, 0).held };
  if (!chosen.building) return { ...plan, upgraded: [] };
  // The cannon standing for it turns in place; everything else about it stays.
  const buildings: BuildingDataMap = { ...(save.buildingdata ?? {}) };
  const key =
    Object.keys(buildings).find((one) => Number(buildings[one]?.id ?? one) === chosen.building!.id) ?? String(chosen.building.id);
  buildings[key] = { ...buildings[key]!, t: to };
  return { ...plan, upgraded: [key], buildingdata: buildings };
};
