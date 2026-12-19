import z from "zod";

import type { GrantedReward } from "../../services/events/grant.js";
import { planGrant } from "../../services/events/grant.js";
import { passLeft, passOpen } from "../../services/events/dailyPass.js";
import {
  ROOKIE_PASS,
  ROOKIE_REWARD,
  rookieState,
  rookieStatus,
  rookieStore,
  type RookiePassStatus,
} from "../../services/events/rookiePass.js";
import { markDiscord, type StarterChecklistStatus } from "../../services/events/starterChecklist.js";
import { nextUtcMidnight } from "../../services/events/schedule.js";
import { yardRefusedErr } from "../../services/yard/yardErrors.js";
import { defineYardAction } from "./yardAction.js";

/**
 * The Rookie Pass's claim and the starter checklist's Discord tap
 * (`services/events/rookiePass.ts`, `services/events/starterChecklist.ts`),
 * yard actions on the main yard: they run under the save row lock, so a
 * coupon's use and the coupon itself commit together.
 *
 * - `events/rookie/claim {}`: today's free -1 h coupon (`storedata.FREESP2.q`
 *   + 1, through `planGrant`). Refusals: `409 noRookiePass` (no pass, or its
 *   days are over), `409 rookieDone` (all 7 claimed), `409 claimedToday
 *   {nextAt}` (today's is claimed: a second tap, another tab).
 * - `events/checklist/discord {}`: ticks "Join the Discord" (the client opens
 *   the invite itself). No refusal: a player the list is not for gets null.
 */

export const RookieClaimSchema = z.object({});
export const ChecklistDiscordSchema = z.object({});

export interface RookieClaimReport {
  granted: GrantedReward[];
  /** The pass after the claim; null once all 7 are claimed (the card goes away). */
  rookiePass: RookiePassStatus | null;
}

export interface ChecklistDiscordReport {
  starterChecklist: StarterChecklistStatus | null;
}

export const rookieClaimAction = defineYardAction({
  schema: RookieClaimSchema,
  run: async ({ save, user, now, em }) => {
    const state = await rookieState(em, user.userid, save, now);
    if (!state || !passOpen(ROOKIE_PASS, state, now)) {
      throw yardRefusedErr("noRookiePass", "The Rookie Pass is not on for you.");
    }
    if (passLeft(ROOKIE_PASS, state, "coupon") <= 0) {
      throw yardRefusedErr("rookieDone", "You have claimed every Rookie Pass coupon.");
    }
    if (!(await rookieStore().claim(em, user.userid, "coupon", now))) {
      throw yardRefusedErr("claimedToday", "You have claimed today's coupon. Come back tomorrow!", {
        nextAt: nextUtcMidnight(now),
      });
    }
    const plan = planGrant(save, ROOKIE_REWARD, now);
    const report: RookieClaimReport = {
      granted: plan.granted,
      rookiePass: rookieStatus(await rookieStore().read(em, user.userid), now),
    };
    return { report, slices: plan.slices };
  },
});

export const checklistDiscordAction = defineYardAction({
  schema: ChecklistDiscordSchema,
  run: async ({ save, user, now, em }) => {
    const report: ChecklistDiscordReport = { starterChecklist: await markDiscord(em, user.userid, save, now) };
    return { report };
  },
});
