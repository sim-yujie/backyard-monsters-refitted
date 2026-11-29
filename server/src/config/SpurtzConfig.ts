import { Reward } from "../enums/Rewards.js";

/**
 * The Spurtz Cannon, a battle event clear's prize (beta 10, owner 30 Nov 2026;
 * `services/events/clearPrize.ts`). ONE tower that goes up in tiers, one tier
 * each time the player picks "cannon" for a clear:
 *
 * - tier 0: none (off the build menu, as for everyone before);
 * - tier 1: the Spurtz Cannon ({@link SPURTZ_TYPE}, Flash's);
 * - tier 2: the Gold Spurtz Cannon ({@link GOLD_SPURTZ_TYPE}, this project's
 *   own, between the two in strength);
 * - tier 3: the Black Spurtz Cannon ({@link BLACK_SPURTZ_TYPE}, Flash's Black
 *   Diamond), the top: every clear after it pays a crystal.
 *
 * A tier up turns every Spurtz Cannon in the yard into the new tier's at its
 * level and place. The tier is kept in the main yard's `rewards`
 * ({@link Reward.SPURTZ_TIER}); a main yard may hold {@link SPURTZ_CANNON_LIMIT}
 * of its tier's cannon and none of the others (`services/yard/build.ts`).
 *
 * Old saves: Brukkarg War's first prizes (`brukwarSpurtz1-3`, 27 Nov 2026,
 * never paid live: 0 players held them on 29 Nov) still read as tiers, 1 for
 * the plain ones and 3 for the Black Diamond. Flash's own ids
 * (`spurtzCannonReward*`, old saves and the sandbox yards, from the Town Hall
 * 9 unlock removed in beta 5.9) open nothing.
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

/**
 * How many Spurtz Cannons a main yard may hold (owner's pick, desk stop point
 * d, 30 Nov 2026: one tower that upgrades). Flash allowed 2.
 */
export const SPURTZ_CANNON_LIMIT = 1;

/** Whether `type` is one of the three Spurtz Cannons. */
export const isSpurtzCannonType = (type: number): boolean => SPURTZ_TIER_TYPES.includes(type);

const held = (rewards: unknown, reward: Reward): unknown =>
  rewards && typeof rewards === "object" ? (rewards as Record<string, unknown>)[reward] : undefined;

/** The player's cannon tier, 0 to {@link SPURTZ_TOP_TIER}, from the yard's `rewards`. */
export const spurtzTierOf = (rewards: unknown): number => {
  const entry = held(rewards, Reward.SPURTZ_TIER);
  const value = Math.floor(Number(entry && typeof entry === "object" ? (entry as Record<string, unknown>).value : 0));
  let tier = Number.isFinite(value) ? Math.min(Math.max(value, 0), SPURTZ_TOP_TIER) : 0;
  // Brukkarg War's first prizes (never paid live), read as tiers.
  if (held(rewards, Reward.BRUKWAR_DIAMOND_SPURTZ)) tier = Math.max(tier, SPURTZ_TOP_TIER);
  if (held(rewards, Reward.BRUKWAR_SPURTZ1) || held(rewards, Reward.BRUKWAR_SPURTZ2)) tier = Math.max(tier, 1);
  return tier;
};

/** The cannon tier `tier` builds, or null for tier 0 (and anything past the top). */
export const spurtzTypeForTier = (tier: number): number | null => SPURTZ_TIER_TYPES[tier - 1] ?? null;

/**
 * How many of `type` a yard with these `rewards` may hold by its cannon
 * tier: {@link SPURTZ_CANNON_LIMIT} of its tier's cannon, 0 of any other type.
 */
export const spurtzAllowed = (type: number, rewards: unknown): number =>
  isSpurtzCannonType(type) && spurtzTypeForTier(spurtzTierOf(rewards)) === type ? SPURTZ_CANNON_LIMIT : 0;
