import type { Onboarding } from "@/api/types";

/**
 * Whether Bob may offer Skip in the guided start (owner, 11 Dec 2026, card
 * tutorial-first): only for an account whose guide started before Skip was
 * taken away. The server says so in every yard answer (`onboarding.guide.canSkip`)
 * and refuses `guide/skip` for everyone else; this keeps the last word for
 * the screens that have no yard store (Map Room 1, the practice attack).
 * Unknown means no Skip.
 */
let skippable = false;

/** Takes the account's word from a yard answer or the own yard's store. */
export const noteGuideSkip = (onboarding: Onboarding | undefined | null): void => {
  if (onboarding) skippable = onboarding.guide.canSkip === true;
};

/** Whether Bob's bubble shows the Skip link. */
export const guideSkippable = (): boolean => skippable;
