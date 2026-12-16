import type { WastelandLanded } from "@/api/wastelandAttack";
import {
  FROSTMAW_LINES,
  FROSTMAW_SPEAKER,
  HIDDEN_MOMENTS,
  HIDDEN_SPEAKER,
  type FrostmawMoment,
  type WastelandEndMoment,
} from "./frostmawLines";

/**
 * When Frostmaw speaks (owner, 12 Dec 2026): which moment a screen is at, and
 * what he says there. The words are all in `frostmawLines.ts`.
 *
 * - The chain's steps 1 and 2: on the yard, as the scene ends (`plugins/frostChain.ts`).
 * - Steps 3 to 5: the frozen raid's leaving words on the popup after its result
 *   (`raidAftermath.ts`), where every wild tribe's taunt shows.
 * - The Frozen Wasteland: as every attack there starts, his welcome
 *   (`attack/plugins/wasteland.ts`, owner 13 Dec 2026); after every attack there, the way Moloch speaks after
 *   a Descent battle (owner, 12 Dec 2026): his face and line in a popup over the
 *   attack's end panel once the server has landed it (`attack/plugins/end.ts`,
 *   `ui/frostmaw/frostmawDialogue.ts`), the biggest clear's moment first.
 */

/** What a speaker box shows: who speaks, whether he is still hidden, and his one or two lines. */
export interface FrostmawSaying<M extends FrostmawMoment = FrostmawMoment> {
  readonly moment: M;
  /** "Frostmaw", or "???" before the reveal. */
  readonly speaker: string;
  /** Before the reveal: his silhouette, never his face. */
  readonly hidden: boolean;
  readonly lines: readonly string[];
}

export const frostmawSaying = <M extends FrostmawMoment>(moment: M): FrostmawSaying<M> => {
  const hidden = HIDDEN_MOMENTS.has(moment);
  return { moment, speaker: hidden ? HIDDEN_SPEAKER : FROSTMAW_SPEAKER, hidden, lines: FROSTMAW_LINES[moment] };
};

/** The chain's step whose scene just ended on the yard (1 or 2), as a moment; null for any other. */
export const sceneMoment = (step: number | null): FrostmawMoment | null =>
  step === 1 ? "step1" : step === 2 ? "step2" : null;

/** A frozen raid's chain step (3 to 5) as a moment; null outside the chain. */
export const raidMoment = (chainStep: number | undefined): FrostmawMoment | null =>
  chainStep === 3 ? "step3" : chainStep === 4 ? "step4" : chainStep === 5 ? "step5" : null;

/** A frozen raid's leaving words for the popup after its result, one line; null to keep the tribe's own taunt. */
export const raidTaunt = (chainStep: number | undefined): string | null => {
  const moment = raidMoment(chainStep);
  return moment ? FROSTMAW_LINES[moment].join(" ") : null;
};

/** The Keep ring, counted from the outside (Drift 0, Gate 1, Hollow 2, Keep 3, the Ice Throne 4). */
const KEEP_RING = 3;

/**
 * A Wasteland attack's end, once the server has landed it: what he says of
 * it. The Throne's clear wins, then the whole map (cleared last from an outer
 * camp), then a Keep, then any yard; an attack that left its yard standing is a loss. The server
 * says which ring the yard is and whether this clear was the map's last.
 * A friend's help never clears (owner, 13 Dec 2026): taken to 89%, where
 * helpers stop, the yard is weakened for the caller to finish; short of it,
 * a loss. Neither has the two answers.
 */
export const landingMoment = (
  landed: Pick<WastelandLanded, "cleared" | "throneCleared" | "ring" | "mapCleared"> &
    Partial<Pick<WastelandLanded, "owner" | "capped">>,
): WastelandEndMoment => {
  if (landed.owner !== undefined && landed.owner !== null) return landed.capped ? "yardWeakened" : "yardLost";
  if (!landed.cleared && !landed.throneCleared) return "yardLost";
  // The Throne first (patch 11.10, owner 16 Dec 2026): it opens last, so its clear is nearly always the map's
  // last too, and the map line used to hide "Fine. Keep the chair." for good.
  if (landed.throneCleared || landed.ring === 4) return "throneCleared";
  if (landed.mapCleared) return "mapCleared";
  if (landed.ring === KEEP_RING) return "keepCleared";
  return "yardWon";
};
