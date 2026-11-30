import { Reward } from "../enums/Rewards.js";

/**
 * The Spurtz Cannons, a battle event clear's prize (beta 10, owner 30 Nov
 * 2026; `services/events/clearPrize.ts`). A main yard may hold up to
 * {@link SPURTZ_CANNON_LIMIT} of them (owner: "each yard can only have two
 * spurtz cannon"), each at its own tier:
 *
 * - tier 1: the Spurtz Cannon ({@link SPURTZ_TYPE}, Flash's);
 * - tier 2: the Gold Spurtz Cannon ({@link GOLD_SPURTZ_TYPE}, this project's
 *   own, between the two in strength);
 * - tier 3: the Black Spurtz Cannon ({@link BLACK_SPURTZ_TYPE}, Flash's Black
 *   Diamond), the top.
 *
 * A clear's prize may be a new cannon (while fewer than the limit are won;
 * it arrives at {@link SECOND_CANNON_TIER}), a tier up for a cannon won
 * ({@link UPGRADE_ORDER}: which one), or a crystal; once every cannon is won
 * and Black, a crystal only. A tier up turns the cannon standing in the yard
 * into the new tier's at its level and place.
 *
 * The cannons won are kept in the main yard's `rewards` as their tiers
 * ({@link Reward.SPURTZ_CANNONS}, `{ value: [2, 1] }`); a main yard may build
 * as many of each type as it has won of that tier (`services/yard/build.ts`).
 *
 * Old saves: Brukkarg War's first prizes (`brukwarSpurtz1-3`, 27 Nov 2026,
 * never paid live: 0 players held them on 29 Nov) still read as cannons won:
 * 1 plain, 2 plain, then 2 Black. Flash's own ids (`spurtzCannonReward*`, old
 * saves and the sandbox yards, from the Town Hall 9 unlock removed in beta
 * 5.9) open nothing.
 *
 * The web's copy is `web/src/game/yard/spurtzReward.ts` (a test on each side
 * pins the numbers).
 */
export const SPURTZ_TYPE = 136;
export const GOLD_SPURTZ_TYPE = 151;
export const BLACK_SPURTZ_TYPE = 137;

/** The cannon each tier builds, tier 1 first. */
export const SPURTZ_TIER_TYPES: readonly number[] = [SPURTZ_TYPE, GOLD_SPURTZ_TYPE, BLACK_SPURTZ_TYPE];

/** The top tier: Black. */
export const SPURTZ_TOP_TIER = SPURTZ_TIER_TYPES.length;

/** How many Spurtz Cannons a main yard may hold (owner, 30 Nov 2026: two). */
export const SPURTZ_CANNON_LIMIT = 2;

/**
 * The tier a cannon won after the first arrives at (desk event-cannon-two,
 * waiting on the owner; the lead's pick for now): `"plain"`, or `"same"` as
 * the first's.
 */
export const SECOND_CANNON_TIER: "plain" | "same" = "plain";

/**
 * Which cannon a tier up goes to when two are won (desk event-cannon-two,
 * waiting on the owner; the lead's pick for now): `"lower"`, the lower-tier
 * one first; or `"both"`, every cannon below the top one tier up.
 */
export const UPGRADE_ORDER: "lower" | "both" = "lower";

/** Whether `type` is one of the three Spurtz Cannons. */
export const isSpurtzCannonType = (type: number): boolean => SPURTZ_TIER_TYPES.includes(type);

/** The cannon tier `tier` builds, or null for anything outside 1 to the top. */
export const spurtzTypeForTier = (tier: number): number | null => SPURTZ_TIER_TYPES[tier - 1] ?? null;

/** The tier of a cannon type, 1 to the top, or 0 for any other type. */
export const tierOfSpurtzType = (type: number): number => SPURTZ_TIER_TYPES.indexOf(type) + 1;

const held = (rewards: unknown, reward: Reward): unknown =>
  rewards && typeof rewards === "object" ? (rewards as Record<string, unknown>)[reward] : undefined;

/**
 * The cannons the yard has won, as their tiers (1 to the top), in the order
 * won, at most {@link SPURTZ_CANNON_LIMIT}; from `rewards`.
 */
export const spurtzCannonsOf = (rewards: unknown): number[] => {
  const entry = held(rewards, Reward.SPURTZ_CANNONS);
  const raw = entry && typeof entry === "object" ? (entry as Record<string, unknown>).value : undefined;
  if (Array.isArray(raw)) {
    return raw
      .map((one) => Math.floor(Number(one)))
      .filter((tier) => Number.isFinite(tier) && tier >= 1)
      .map((tier) => Math.min(tier, SPURTZ_TOP_TIER))
      .slice(0, SPURTZ_CANNON_LIMIT);
  }
  // Brukkarg War's first prizes (never paid live), read as cannons won.
  if (held(rewards, Reward.BRUKWAR_DIAMOND_SPURTZ)) return [SPURTZ_TOP_TIER, SPURTZ_TOP_TIER].slice(0, SPURTZ_CANNON_LIMIT);
  if (held(rewards, Reward.BRUKWAR_SPURTZ2)) return [1, 1].slice(0, SPURTZ_CANNON_LIMIT);
  if (held(rewards, Reward.BRUKWAR_SPURTZ1)) return [1];
  return [];
};

/**
 * How many of `type` a yard with these `rewards` may hold: the cannons won
 * of its tier; 0 for a type that is not a Spurtz Cannon.
 */
export const spurtzAllowed = (type: number, rewards: unknown): number => {
  const tier = tierOfSpurtzType(type);
  return tier === 0 ? 0 : spurtzCannonsOf(rewards).filter((one) => one === tier).length;
};
