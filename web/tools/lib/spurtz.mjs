/**
 * The Spurtz Cannons have no levels (owner, 30 Nov 2026: "one fixed strength
 * per tier"): plain (136), Gold (151) and Black (137) each have one level,
 * built free, and only an event clear's prize makes a cannon stronger (its
 * tier; `server/src/config/SpurtzConfig.ts`). Every generator keeps their one
 * level at Flash's level {@link SPURTZ_FIXED_LEVEL} numbers (the lead's pick
 * (a), desk; (b) was level 3): `gen-combat-stats.mjs` (damage, shots,
 * health), `gen-repair-times.mjs`, `gen-building-art.mjs` (the art's health
 * steps) and `gen-building-costs.mjs` (one free level).
 */
export const SPURTZ_ONE_LEVEL_TYPES = [136, 137, 151];

/** The Flash level whose numbers the one level keeps. */
export const SPURTZ_FIXED_LEVEL = 5;

/** `ladder` cut to the fixed level's entry, for a Spurtz Cannon; as it is otherwise. */
export const spurtzLadder = (id, ladder) =>
  SPURTZ_ONE_LEVEL_TYPES.includes(id) && ladder.length > 0
    ? [ladder[Math.min(SPURTZ_FIXED_LEVEL, ladder.length) - 1]]
    : ladder;
