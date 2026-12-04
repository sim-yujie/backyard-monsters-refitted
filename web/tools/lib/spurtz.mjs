/**
 * The Spurtz Cannons have no levels (owner, 30 Nov 2026: "one fixed strength
 * per tier"): plain (136), Gold (151) and Black (137) each have one level,
 * built free, and only an event clear's prize makes a cannon stronger (its
 * tier; `server/src/config/SpurtzConfig.ts`). Every generator keeps each
 * one's level at the Flash level {@link SPURTZ_FIXED_LEVELS} names:
 * `gen-combat-stats.mjs` (damage, shots, health), `gen-repair-times.mjs`,
 * `gen-building-art.mjs` (the art's health steps) and `gen-building-costs.mjs`
 * (one free level).
 */
export const SPURTZ_ONE_LEVEL_TYPES = [136, 137, 151];

/**
 * The level of its own ladder whose numbers each cannon keeps (owner, desk,
 * 30 Nov 2026: "Level 1 as normal spurtz cannon, gold at level 5, and black
 * at ... whatever level is the max"): plain level 1, Gold level 5 (the a2
 * ladder), Black its top, `"top"` (Flash's level 5).
 */
export const SPURTZ_FIXED_LEVELS = { 136: 1, 151: 5, 137: "top" };

/** `ladder` cut to its fixed level's entry, for a Spurtz Cannon; as it is otherwise. */
export const spurtzLadder = (id, ladder) => {
  if (!SPURTZ_ONE_LEVEL_TYPES.includes(id) || ladder.length === 0) return ladder;
  const fixed = SPURTZ_FIXED_LEVELS[id];
  const level = fixed === "top" ? ladder.length : Math.min(fixed, ladder.length);
  return [ladder[level - 1]];
};
