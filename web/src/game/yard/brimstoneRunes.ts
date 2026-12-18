import { runeAuraRadius, runeHealthPercent, runeSlowPercent } from "@/game/combat/rules";
import { infernoNextOn } from "@/game/inferno/infernoNext";
import type { YardKind } from "./buildingCosts";

/**
 * Brimstone runes (beta 12): the Inferno's own ladder in place of Fortify,
 * four levels on the Under Hall, Resource Pods and the Sharpshooter, Blast,
 * Quake and Magma Towers (owner, desk inferno-numbers, 5 Dec 2026). They are
 * the Inferno yard's fortify ladder (`fort`, `cF`, `/bm/yard/fortify`), so the
 * yard's code is Fortify's; what changes is the words, and what a rune does
 * in a fight (`runeHealthPercent`, `runeSlowPercent` in the combat rules).
 */

/** What runes are called, in the panel and the job bars. */
export const RUNE_NAME = "Brimstone rune";

/**
 * Whether `fort` means a Brimstone rune in a yard of `kind`: the Inferno
 * yard's, while the server's `INFERNO_NEXT` is on (`game/inferno/infernoNext.ts`).
 */
export const runesIn = (kind: YardKind | undefined): boolean => kind === "inferno" && infernoNextOn();

/** A running rune countdown, as the job bar and the panel's heading name it. */
export const RUNE_JOB = "Carving rune";

/** What rune `level` does, short: "+50% health · slows 6% within 90". Empty at 0. */
export const runeEffect = (level: number): string =>
  level > 0
    ? `+${runeHealthPercent(level)}% health · slows attackers ${runeSlowPercent(level)}% within ${runeAuraRadius(level)}`
    : "";

/** The panel's one-line rune state: "None", or "Rune 2 of 4". */
export const runeLevelText = (level: number, max = 4): string => (level > 0 ? `Rune ${level} of ${max}` : "None");
