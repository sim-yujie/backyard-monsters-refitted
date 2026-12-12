import type { WastelandLanded } from "@/api/wastelandAttack";
import type { WastelandState } from "@/api/wasteland";
import { FROSTMAW_LINES, FROSTMAW_SPEAKER, HIDDEN_MOMENTS, HIDDEN_SPEAKER, type FrostmawMoment } from "./frostmawLines";

/**
 * When Frostmaw speaks (owner, 12 Dec 2026): which moment a screen is at, and
 * what he says there. The words are all in `frostmawLines.ts`.
 *
 * - The chain's steps 1 and 2: on the yard, as the scene ends (`plugins/frostChain.ts`).
 * - Steps 3 to 5: the frozen raid's leaving words on the popup after its result
 *   (`raidAftermath.ts`), where every wild tribe's taunt shows.
 * - The Frozen Wasteland's map room (`WastelandScene.ts`): on entering, once a
 *   day; back from an attack, every time, the clear's own moment first.
 */

/** What a speaker box shows: who speaks, whether he is still hidden, and his one or two lines. */
export interface FrostmawSaying {
  readonly moment: FrostmawMoment;
  /** "Frostmaw", or "???" before the reveal. */
  readonly speaker: string;
  /** Before the reveal: his silhouette, never his face. */
  readonly hidden: boolean;
  readonly lines: readonly string[];
}

export const frostmawSaying = (moment: FrostmawMoment): FrostmawSaying => {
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

/** The Keep ring, counted from the outside (Drift 0, Gate 1, Hollow 2, Keep 3). */
const KEEP_RING = 3;

/**
 * Back in the map room from a Wasteland attack: what he says of it. The
 * biggest clear wins: the whole map, then the Throne, then a Keep, then any
 * yard; an attack that left its yard standing is a loss. `state` is the map
 * as it is now, with this attack's clear in it.
 */
export const landingMoment = (
  landed: Pick<WastelandLanded, "baseid" | "cleared" | "throneCleared">,
  state: Pick<WastelandState, "yards"> | null,
): FrostmawMoment => {
  if (!landed.cleared && !landed.throneCleared) return "yardLost";
  const yards = state?.yards ?? [];
  if (yards.length > 0 && yards.every((yard) => yard.status === "cleared")) return "mapCleared";
  const yard = yards.find((one) => one.baseid === landed.baseid);
  if (landed.throneCleared || yard?.kind === "throne") return "throneCleared";
  if (yard?.ring === KEEP_RING) return "keepCleared";
  return "yardWon";
};

/** The browser's store, or null where there is none (tests, private mode). */
const store = (): Storage | null => {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
};

const enterKey = (baseid: string): string => `bymr.frostmawEnter.${baseid}`;

/** Today, the player's own calendar day, "2026-12-12". */
const today = (now: Date): string =>
  `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

/**
 * Whether his greeting on entering the room is due: not yet said today in
 * this browser. A greeting twice on two devices is no harm, so it is kept
 * here only, not on the server.
 */
export const enterDue = (baseid: string, now = new Date()): boolean => store()?.getItem(enterKey(baseid)) !== today(now);

/** His greeting said today. */
export const markEnterSaid = (baseid: string, now = new Date()): void => {
  try {
    store()?.setItem(enterKey(baseid), today(now));
  } catch {
    // A full or blocked store: he greets again next time, no harm.
  }
};
