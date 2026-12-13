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

/**
 * Who lands the final blow, in the helper's words: the caller's player name
 * as the Friends list shows it (owner, 13 Dec 2026: "Change 'your friend' to
 * the actual username"), or "your friend" when the name is missing.
 */
export const callerName = (name?: string | null): string => {
  const trimmed = typeof name === "string" ? name.trim() : "";
  return trimmed === "" ? "your friend" : trimmed;
};

/** The same at the start of a sentence: the name as it is, else "Your friend". */
export const CallerName = (name?: string | null): string => {
  const said = callerName(name);
  return said === "your friend" ? "Your friend" : said;
};

/** The helper's line on the Help card. */
export const finalBlowWords = (name?: string | null): string => `Weaken it: ${callerName(name)} lands the final blow.`;

/** The end panel's line (and the map's notice) when the helper's attack reached the cap. */
export const heldWords = (damage: number = HELPER_MAX_DAMAGE, name?: string | null): string =>
  `Weakened to ${Math.min(HELPER_MAX_DAMAGE, Math.floor(damage))}%: ${callerName(name)} lands the final blow.`;

/**
 * The live damage counter of a helper's battle (owner, 13 Dec 2026: "counter
 * = cap"): never past {@link HELPER_MAX_DAMAGE}, so it never shows more than
 * the end panel. A battle on the player's own map shows the fight's figure.
 */
export const heldCounter = (damage: number, helping: boolean): number =>
  helping ? Math.min(HELPER_MAX_DAMAGE, damage) : damage;

/** Whether an attack target is a help on a friend's called Wasteland yard. */
export const isWastelandHelp = (target: { readonly wasteland?: { readonly owner: number | null } } | null | undefined): boolean =>
  target?.wasteland !== undefined && target.wasteland.owner !== null;

/** The end panel's heading then. */
export const HELD_TITLE = "Yard weakened";

/**
 * The end panel's summary of a helper's attack, held at the cap: a fight
 * that went past 89% reads as the yard weakened to 89% for the friend to
 * finish, never as a camp destroyed. Anything under the cap, or an attack on
 * the player's own map, is the summary as it is.
 */
export const heldSummary = (summary: AttackSummary, helping: boolean, name?: string | null): AttackSummary => {
  if (!helping || Math.floor(summary.damagePercent) <= HELPER_MAX_DAMAGE) return summary;
  return {
    ...summary,
    title: HELD_TITLE,
    outcome: heldWords(HELPER_MAX_DAMAGE, name),
    tone: "neutral",
    damagePercent: HELPER_MAX_DAMAGE,
    // "The yard was destroyed." is not what the yard keeps; a retreat or the clock still say so.
    endReason: summary.endReason === "destroyed" ? null : summary.endReason,
  };
};
