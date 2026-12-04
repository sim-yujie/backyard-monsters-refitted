import { MOLOCH_ALERT_TITLE, MOLOCH_PORTRAIT } from "@/game/inferno/emergenceText";

/**
 * Moloch's raids on the player's Inferno yard (beta 11,
 * `docs/design/wild-raids.md` §13): the words and picture the surface raid's
 * screens show in their place (neon's direction 1, "ember-tinted alert").
 * The server's tribe is "Inferno"; the game names it Moloch.
 */

/** The open raid's tribe for an Inferno raid (the server's `INFERNO_RAID_TRIBE`). */
export const INFERNO_RAID_TRIBE = "Inferno";

/** Whether a raid, or what one landed, is Moloch's raid on the Inferno yard. */
export const isInfernoRaid = (raid: { readonly tribe: string; readonly inferno?: true } | null | undefined): boolean =>
  raid?.inferno === true || raid?.tribe === INFERNO_RAID_TRIBE;

export const MOLOCH = "Moloch";

/** Moloch's own portrait, as his emergence warning shows it (`portrait_moloch.png`). */
export const INFERNO_RAID_SPLASH = MOLOCH_PORTRAIT;

/** The alert's title: the Inferno's own, as Moloch's emergence warning has it. */
export const INFERNO_ALERT_TITLE = MOLOCH_ALERT_TITLE;

/** The alert's line under Moloch's name; at most 38 characters, so it wraps no deeper than the surface's. */
export const infernoLead = (coming: number): string => `${coming} Inferno monsters are coming!`;

/** The top bar's title after "Prepare defences", as long as "WILD MONSTERS SPOTTED!". */
export const INFERNO_SPOTTED_TITLE = "MOLOCH'S ARMY SPOTTED!";

/** The lock while the raid is fought elsewhere. */
export const INFERNO_LOCK_TITLE = "Moloch is raiding your Inferno yard!";
export const INFERNO_LOCK_LINE = "Your Inferno yard opens again when the raid is over.";

/** The result: a good defence's line, and a poor one's. */
export const INFERNO_GOOD_DEFENCE = "You held off Moloch's raid!";
export const INFERNO_POOR_DEFENCE = {
  title: "Moloch broke through!",
  line: "Moloch's monsters damaged your yard.",
  advice: "Upgrade your Inferno towers and traps to better defend your yard.",
} as const;
export const INFERNO_STOLEN_LABEL = "Moloch took";

/** The frequency popup's taunt and question: the one choice times both yards' raids. */
export const INFERNO_TAUNT = "I'm simply testing your defences. I'll be back!";
export const INFERNO_FREQUENCY_QUESTION = "How often should raids come back?";

/**
 * The three answers' hints on the Inferno: only how often. Moloch's raids
 * are sized by the Inferno level alone (owner, 4 Dec 2026), so "Bigger
 * raids" would be wrong here.
 */
/**
 * "Bring more monsters next time." would promise a bigger army too: on the
 * Inferno the first answer only asks for them sooner (neon r2; the owner may
 * reword it on the desk).
 */
export const INFERNO_MORE_LABEL = "“Come back sooner.”";

export const INFERNO_FREQUENCY_HINTS: Readonly<Record<"more" | "same" | "less", string>> = {
  more: "Every 2 days",
  same: "Every 3 days",
  less: "Every 4 days",
};
