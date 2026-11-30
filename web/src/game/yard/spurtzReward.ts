/**
 * The Spurtz Cannon, a battle event clear's prize (beta 10, owner 30 Nov
 * 2026), the web's copy of `server/src/config/SpurtzConfig.ts` (a test on each
 * side pins the numbers): ONE tower that goes up a tier each time the player
 * picks "cannon" for a clear, none -> plain -> Gold -> Black. Off the build
 * menu until then; a main yard may build {@link SPURTZ_CANNON_LIMIT} of its
 * tier's cannon and none of the others. Brukkarg War's first prizes
 * (`brukwarSpurtz1-3`, never paid live) still read as tiers.
 */
export const SPURTZ_TYPE = 136;
export const GOLD_SPURTZ_TYPE = 151;
export const BLACK_SPURTZ_TYPE = 137;

/** The cannon each tier builds, tier 1 first. */
export const SPURTZ_TIER_TYPES: readonly number[] = [SPURTZ_TYPE, GOLD_SPURTZ_TYPE, BLACK_SPURTZ_TYPE];

/** The top tier: Black. */
export const SPURTZ_TOP_TIER = SPURTZ_TIER_TYPES.length;

/** How many Spurtz Cannons a main yard may hold (owner's pick). */
export const SPURTZ_CANNON_LIMIT = 1;

/** Each tier's cannon by name, tier 1 first. */
export const SPURTZ_TIER_NAMES: readonly string[] = ["Spurtz Cannon", "Gold Spurtz Cannon", "Black Spurtz Cannon"];

/** Reward ids in the save's `rewards` (`server/src/enums/Rewards.ts`). */
export const SPURTZ_TIER_REWARD = "spurtzTier";
export const SPURTZ_REWARD_1 = "brukwarSpurtz1";
export const SPURTZ_REWARD_2 = "brukwarSpurtz2";
export const DIAMOND_SPURTZ_REWARD = "brukwarSpurtz3";

const held = (rewards: unknown, id: string): unknown =>
  rewards && typeof rewards === "object" ? (rewards as Record<string, unknown>)[id] : undefined;

/** Whether `type` is one of the three Spurtz Cannons. */
export const isSpurtzCannonType = (type: number): boolean => SPURTZ_TIER_TYPES.includes(type);

/** The player's cannon tier, 0 to {@link SPURTZ_TOP_TIER}. */
export const spurtzTierOf = (rewards: unknown): number => {
  const entry = held(rewards, SPURTZ_TIER_REWARD);
  const value = Math.floor(Number(entry && typeof entry === "object" ? (entry as Record<string, unknown>).value : 0));
  let tier = Number.isFinite(value) ? Math.min(Math.max(value, 0), SPURTZ_TOP_TIER) : 0;
  if (held(rewards, DIAMOND_SPURTZ_REWARD)) tier = Math.max(tier, SPURTZ_TOP_TIER);
  if (held(rewards, SPURTZ_REWARD_1) || held(rewards, SPURTZ_REWARD_2)) tier = Math.max(tier, 1);
  return tier;
};

/** The cannon tier `tier` builds, or null for tier 0. */
export const spurtzTypeForTier = (tier: number): number | null => SPURTZ_TIER_TYPES[tier - 1] ?? null;

/** The tier a cannon type is, 1-3, or 0 for any other type. */
export const tierOfSpurtzType = (type: number): number => SPURTZ_TIER_TYPES.indexOf(type) + 1;

/** How many of `type` the yard may hold by its cannon tier; 0 when none. */
export const spurtzAllowed = (type: number, rewards: unknown): number =>
  isSpurtzCannonType(type) && spurtzTypeForTier(spurtzTierOf(rewards)) === type ? SPURTZ_CANNON_LIMIT : 0;

/** The Spurtz type the Defensive tab adds for these rewards (none, or the tier's one). */
export const spurtzTypesFor = (rewards: unknown): number[] =>
  SPURTZ_TIER_TYPES.filter((type) => spurtzAllowed(type, rewards) > 0);
