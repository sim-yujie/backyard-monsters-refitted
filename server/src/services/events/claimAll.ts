import z from "zod";

import type { EventReward } from "../../game-data/events/eventRewards.js";
import type { CoinChange } from "../../controllers/yard/yardAction.js";
import { addAmounts, noAmounts, RESOURCE_KEYS } from "../base/economy/resourceBudget.js";
import { fitCredit, type CreditSave } from "../yard/credit.js";
import { yardRefusedErr } from "../yard/yardErrors.js";
import type { ResourceAmounts } from "../yardplanner/costs.js";

/**
 * "Claim All" on the Notice Board (owner, 31 Dec 2026: one button per tab,
 * and ask first when a reward does not fit in storage). The Today tab's is
 * `quests/claim-all` (`controllers/yard/questsActions.ts`), the Events tab's
 * `events/claim-all` (`controllers/yard/eventsActions.ts`). Each finds what
 * is claimable under the yard's row lock; {@link chooseClaims} then says
 * which of it is paid, working the resources out together against the one
 * free room, and the action pays them in one grant (`grant.ts`).
 *
 * The body's `fit`:
 * - `ask` (the first press): everything, if nothing would be lost; else
 *   `409 wontFit { lost, ready, fitting }` and nothing is claimed.
 * - `all`: everything; what does not fit is lost, as with a single claim.
 * - `fits`: each reward in turn that fits whole in the room left; the others
 *   stay claimable. `409 nothingFits` when none does.
 *
 * Left out, and claimed with their own button: a reward that starts a timer
 * (a timed store buff begins at once) and one that needs a choice (a battle
 * event clear's prize): {@link needsOwnButton}.
 */

export const ClaimAllSchema = z.object({ fit: z.enum(["ask", "all", "fits"]).default("ask") });
export type ClaimFit = z.infer<typeof ClaimAllSchema>["fit"];

/** One reward that could be claimed now. */
export interface ReadyClaim {
  /** What it is, for the answer: `login`, `daily:0`, `bonus:weekly`, `calendar:<event>`, `tier:<event>:1`. */
  readonly key: string;
  readonly rewards: readonly EventReward[];
}

/** Whether a claim with these rewards is left out of Claim All. */
export const needsOwnButton = (rewards: readonly EventReward[]): boolean =>
  rewards.some((reward) => reward.kind === "shopItem" || reward.kind === "eventClear");

/** The resources of `rewards`, added up. */
const resourcesOf = (rewards: readonly EventReward[]): ResourceAmounts => {
  const sum = noAmounts();
  for (const reward of rewards) if (reward.kind === "resources") addAmounts(sum, { ...noAmounts(), ...reward.amounts });
  return sum;
};

const anyOf = (amounts: ResourceAmounts): boolean => RESOURCE_KEYS.some((key) => amounts[key] > 0);

/** The claims that fit whole, taken in order, each against the room the ones before it left. */
const fittingClaims = <T extends ReadyClaim>(save: CreditSave, claims: readonly T[]): T[] => {
  let taken = noAmounts();
  return claims.filter((claim) => {
    const own = resourcesOf(claim.rewards);
    if (!anyOf(own)) return true;
    const sum = { ...taken };
    addAmounts(sum, own);
    // A resource this claim does not pay may be over the cap already: only its own count.
    const { overflow } = fitCredit(save, sum);
    if (RESOURCE_KEYS.some((key) => own[key] > 0 && overflow[key] > 0)) return false;
    taken = sum;
    return true;
  });
};

/**
 * Which of `claims` one press pays.
 *
 * @throws `409 nothingToClaim`, `409 wontFit { lost, ready, fitting }`, `409 nothingFits`.
 */
export const chooseClaims = <T extends ReadyClaim>(save: CreditSave, claims: readonly T[], fit: ClaimFit): T[] => {
  if (claims.length === 0) throw yardRefusedErr("nothingToClaim", "There is nothing left to claim.");
  if (fit === "all") return [...claims];
  const fitting = fittingClaims(save, claims);
  if (fit === "fits") {
    if (fitting.length === 0) throw yardRefusedErr("nothingFits", "None of these rewards fit in your storage.");
    return fitting;
  }
  const { overflow } = fitCredit(save, resourcesOf(claims.flatMap((claim) => claim.rewards)));
  if (anyOf(overflow)) {
    throw yardRefusedErr("wontFit", "Some of these rewards do not fit in your storage.", {
      lost: overflow,
      ready: claims.length,
      fitting: fitting.length,
    });
  }
  return [...claims];
};

/** Each claim's event coins as its own line in the coin log, as single claims write them. */
export const coinLines = (claims: readonly ReadyClaim[], reasonOf: (key: string) => string): CoinChange[] =>
  claims.flatMap((claim) =>
    claim.rewards.flatMap((reward) =>
      reward.kind === "eventCoins" && reward.amount > 0 ? [{ amount: reward.amount, reason: reasonOf(claim.key) }] : []
    )
  );
