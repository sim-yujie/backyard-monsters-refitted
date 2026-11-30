/**
 * The Spurtz Cannons, a battle event clear's prize (beta 10, owner 30 Nov
 * 2026), the web's copy of `server/src/config/SpurtzConfig.ts` (a test on each
 * side pins the numbers): up to two cannons, each at its own tier, plain ->
 * Gold -> Black. The cannons won are kept as their tiers in the save's
 * `rewards`; a main yard may build as many of each type as it has won of that
 * tier. Brukkarg War's first prizes (`brukwarSpurtz1-3`, never paid live)
 * still read as cannons won.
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

/** The server's `SECOND_CANNON_TIER` and `UPGRADE_ORDER` (owner, desk event-cannon-two: plain, the lower one first). */
export const SECOND_CANNON_TIER: "plain" | "same" = "plain";
export const UPGRADE_ORDER: "lower" | "both" = "lower";

/** Each tier's cannon by name, tier 1 first. */
export const SPURTZ_TIER_NAMES: readonly string[] = ["Spurtz Cannon", "Gold Spurtz Cannon", "Black Spurtz Cannon"];

/** Reward ids in the save's `rewards` (`server/src/enums/Rewards.ts`). */
export const SPURTZ_CANNONS_REWARD = "spurtzCannons";
export const SPURTZ_REWARD_1 = "brukwarSpurtz1";
export const SPURTZ_REWARD_2 = "brukwarSpurtz2";
export const DIAMOND_SPURTZ_REWARD = "brukwarSpurtz3";

const held = (rewards: unknown, id: string): unknown =>
  rewards && typeof rewards === "object" ? (rewards as Record<string, unknown>)[id] : undefined;

/** Whether `type` is one of the three Spurtz Cannons. */
export const isSpurtzCannonType = (type: number): boolean => SPURTZ_TIER_TYPES.includes(type);

/** The cannon tier `tier` builds, or null outside 1 to the top. */
export const spurtzTypeForTier = (tier: number): number | null => SPURTZ_TIER_TYPES[tier - 1] ?? null;

/** The tier a cannon type is, 1-3, or 0 for any other type. */
export const tierOfSpurtzType = (type: number): number => SPURTZ_TIER_TYPES.indexOf(type) + 1;

/** The cannons the yard has won, as their tiers, in the order won (at most two). */
export const spurtzCannonsOf = (rewards: unknown): number[] => {
  const entry = held(rewards, SPURTZ_CANNONS_REWARD);
  const raw = entry && typeof entry === "object" ? (entry as Record<string, unknown>).value : undefined;
  if (Array.isArray(raw)) {
    return raw
      .map((one) => Math.floor(Number(one)))
      .filter((tier) => Number.isFinite(tier) && tier >= 1)
      .map((tier) => Math.min(tier, SPURTZ_TOP_TIER))
      .slice(0, SPURTZ_CANNON_LIMIT);
  }
  if (held(rewards, DIAMOND_SPURTZ_REWARD)) return [SPURTZ_TOP_TIER, SPURTZ_TOP_TIER].slice(0, SPURTZ_CANNON_LIMIT);
  if (held(rewards, SPURTZ_REWARD_2)) return [1, 1].slice(0, SPURTZ_CANNON_LIMIT);
  if (held(rewards, SPURTZ_REWARD_1)) return [1];
  return [];
};

/** How many of `type` the yard may hold: the cannons won of its tier; 0 when none. */
export const spurtzAllowed = (type: number, rewards: unknown): number => {
  const tier = tierOfSpurtzType(type);
  return tier === 0 ? 0 : spurtzCannonsOf(rewards).filter((one) => one === tier).length;
};

/** The Spurtz types the Defensive tab adds for these rewards (each tier won). */
export const spurtzTypesFor = (rewards: unknown): number[] =>
  SPURTZ_TIER_TYPES.filter((type) => spurtzAllowed(type, rewards) > 0);
