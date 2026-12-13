import type { AttackSummary } from "@/game/attack/attackSave";

/**
 * A helping friend's attack on a called Frozen Wasteland yard stops at 89%
 * (owner, 13 Dec 2026): only the caller, the map's owner, clears it, so the
 * ring's prize, Frostmaw's two answers and the Ice Throne's Krampus are
 * always theirs. The server holds the yard there (`server/src/services/
 * wasteland/helperCap.ts`, `wasteland.ts` `HELPER_MAX_DAMAGE`); these are the
 * words the helper sees for it.
 */

/** The most damage a helper's attack leaves on a called yard: one short of a clear (90%). */
export const HELPER_MAX_DAMAGE = 89;

/** The helper's line on the Help card and after the fight. */
export const FINAL_BLOW_WORDS = "Weaken it: your friend lands the final blow.";

/** The end panel's line when the helper's attack reached the cap. */
export const heldWords = (damage: number = HELPER_MAX_DAMAGE): string =>
  `Weakened to ${Math.min(HELPER_MAX_DAMAGE, Math.floor(damage))}%: your friend lands the final blow.`;

/** The end panel's heading then. */
export const HELD_TITLE = "Yard weakened";

/**
 * The end panel's summary of a helper's attack, held at the cap: a fight
 * that went past 89% reads as the yard weakened to 89% for the friend to
 * finish, never as a camp destroyed. Anything under the cap, or an attack on
 * the player's own map, is the summary as it is.
 */
export const heldSummary = (summary: AttackSummary, helping: boolean): AttackSummary => {
  if (!helping || Math.floor(summary.damagePercent) <= HELPER_MAX_DAMAGE) return summary;
  return {
    ...summary,
    title: HELD_TITLE,
    outcome: heldWords(),
    tone: "neutral",
    damagePercent: HELPER_MAX_DAMAGE,
    // "The yard was destroyed." is not what the yard keeps; a retreat or the clock still say so.
    endReason: summary.endReason === "destroyed" ? null : summary.endReason,
  };
};
