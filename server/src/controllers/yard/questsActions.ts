import type { EntityManager } from "@mikro-orm/core";
import z from "zod";

import type { Save } from "../../database/models/save.model.js";
import { logger } from "../../utils/logger.js";
import { chooseClaims, ClaimAllSchema, coinLines, needsOwnButton, type ReadyClaim } from "../../services/events/claimAll.js";
import { planGrant, type GrantedReward } from "../../services/events/grant.js";
import { readQuestFacts } from "../../services/quests/facts.js";
import { sqlHasFriend } from "../../services/quests/friends.js";
import {
  claimBonus,
  claimLogin,
  claimQuest,
  questPlayerOf,
  questsJson,
  swapDaily,
  updateQuests,
  type QuestPeriod,
  type QuestRecord,
  type QuestRefusal,
  type QuestResult,
} from "../../services/quests/state.js";
import { questsView, type QuestsView } from "../../services/quests/view.js";
import { nextUtcMidnight } from "../../services/quests/period.js";
import { creditDailyQuest } from "../../services/alliance/allianceProgress.js";
import { yardRefusedErr } from "../../services/yard/yardErrors.js";
import { defineYardAction } from "./yardAction.js";

/**
 * The quest window's yard actions (beta 6, `services/quests/state.ts`). All
 * run on the main yard under its row lock (no `outposts` policy), so a claim
 * and its reward commit or roll back together, and pay through the wrapper's
 * outcome (`planGrant`: resources clamped to the storage cap, Shiny as
 * `grantShiny`, speed-ups into `storedata`). Rewards are never paid on their
 * own: each needs one of these Claim calls.
 *
 * - `quests/state {}`: the window's read. Checks whether the player has a
 *   friend to help (the weekly social quest's choice), picks today's and this
 *   week's quests when the day or week has turned, and answers the view.
 * - `quests/login/claim {}`: today's login card day. `409 claimedToday {nextAt}`.
 * - `quests/claim { period, slot }`: one finished quest. `409 noSuchQuest`,
 *   `409 notDone`, `409 claimed`.
 * - `quests/bonus/claim { period }`: the all-done bonus. `409 bonusNotReady`, `409 bonusClaimed`.
 * - `quests/claim-all { fit }`: all of the above that is ready, in one go
 *   (`services/events/claimAll.ts`): each claimed and recorded as its own
 *   claim is. `409 nothingToClaim`, `409 wontFit`, `409 nothingFits`.
 * - `quests/swap { slot }`: the free daily swap, to a kind the player can
 *   still do today: whether a friend can take a gift and a player's yard is
 *   in reach are read now (`services/quests/facts.ts`). `409 noSwapsLeft`,
 *   `409 cannotSwap`, `409 nothingToSwapTo`.
 *
 * Every report is `{ quests: QuestsView, granted? }`, the view built after
 * the wrapper has counted the request's own progress
 * (`reportAfterAchievements`, which runs after the quests are recorded).
 */

export const QuestsStateSchema = z.object({}).passthrough();
export const QuestClaimSchema = z.object({
  period: z.enum(["daily", "weekly"]),
  slot: z.coerce.number().int().min(0).max(9),
});
export const QuestBonusSchema = z.object({ period: z.enum(["daily", "weekly"]) });
export const QuestSwapSchema = z.object({ slot: z.coerce.number().int().min(0).max(9) });

export interface QuestsReport {
  quests: QuestsView;
  /** What a claim paid (resources after the storage cap). */
  granted?: GrantedReward[];
  /** The login day claimed, 1-7. */
  day?: number;
  /** Claim All: what was claimed (`login`, `daily:0`, `bonus:weekly`). */
  claimed?: string[];
}

/** Whether the player has a friend to help or gift; a stand-in for tests. */
export type HasFriend = (em: EntityManager, userid: number, now: number) => Promise<boolean>;

const MESSAGES: Record<QuestRefusal, string> = {
  claimedToday: "You have claimed today's login reward. Come back tomorrow!",
  noSuchQuest: "There is no such quest.",
  notDone: "That quest is not finished yet.",
  claimed: "You have claimed that reward already.",
  bonusNotReady: "Finish every quest first.",
  bonusClaimed: "You have claimed that bonus already.",
  noSwapsLeft: "You have used today's free swap.",
  cannotSwap: "Only an unfinished quest can be swapped.",
  nothingToSwapTo: "There is no other quest to swap to.",
};

const refuse = (reason: QuestRefusal, detail: object = {}): never => {
  throw yardRefusedErr(reason, MESSAGES[reason], detail);
};

/** The main save's record, rolled over to `now`. */
const current = (save: Save, now: number, hasFriend?: boolean): QuestRecord =>
  updateQuests(save, now, null, hasFriend).record;

const viewOf = (save: Save, now: number): QuestsView => questsView(current(save, now), now);

/** One line per login claim, so "when did I claim day N?" can be answered from the log (owner, 13 Nov 2026). */
const logLogin = (userid: number, day: number, shiny: number, total: number): void =>
  logger.info(`Quests: ${userid} claimed login day ${day} (+${shiny} Shiny, ${total} days in all)`);

/** A reward Claim All can take: `take` marks it claimed on the record so far. */
interface QuestClaim extends ReadyClaim {
  /** The daily or weekly quest or bonus; the login card has none. */
  readonly period?: QuestPeriod;
  readonly quest?: boolean;
  readonly take: (record: QuestRecord) => QuestResult<unknown>;
}

/** Everything on the Today tab that can be claimed now: the login day, finished quests, all-done bonuses. */
const readyClaims = (record: QuestRecord, now: number): QuestClaim[] => {
  const claims: QuestClaim[] = [];
  const login = claimLogin(record, now);
  if (login.ok) {
    claims.push({ key: "login", rewards: [{ kind: "shiny", amount: login.value.shiny }], take: (to) => claimLogin(to, now) });
  }
  for (const period of ["daily", "weekly"] as const) {
    for (const { slot } of record[period]?.quests ?? []) {
      const quest = claimQuest(record, period, slot);
      if (!quest.ok || needsOwnButton(quest.value.rewards)) continue;
      const take = (to: QuestRecord) => claimQuest(to, period, slot);
      claims.push({ key: `${period}:${slot}`, period, quest: true, rewards: quest.value.rewards, take });
    }
    const bonus = claimBonus(record, period);
    if (bonus.ok) {
      const take = (to: QuestRecord) => claimBonus(to, period);
      claims.push({ key: `bonus:${period}`, period, rewards: [{ kind: "shiny", amount: bonus.value.shiny }], take });
    }
  }
  return claims;
};

export const questsActions = (hasFriend: HasFriend = sqlHasFriend) => ({
  state: defineYardAction({
    schema: QuestsStateSchema,
    run: async ({ save, user, now, em }) => {
      const friend = await hasFriend(em, user.userid, now).catch(() => undefined);
      const record = current(save, now, friend);
      const report: QuestsReport = { quests: questsView(record, now) };
      return { report, slices: { dailyquests: questsJson(record) } };
    },
    reportAfterAchievements: (save: Save): QuestsReport => ({ quests: viewOf(save, Math.floor(Number(save.savetime))) }),
  }),

  loginClaim: defineYardAction({
    schema: QuestsStateSchema,
    run: ({ save, user, now }) => {
      const result = claimLogin(current(save, now), now);
      if (!result.ok) return refuse(result.reason, { nextAt: nextUtcMidnight(now) });
      logLogin(user.userid, result.value.day, result.value.shiny, result.record.login.total);
      const plan = planGrant(save, [{ kind: "shiny", amount: result.value.shiny }], now);
      const report: QuestsReport = { quests: questsView(result.record, now), granted: plan.granted, day: result.value.day };
      return {
        report,
        grantShiny: plan.grantShiny,
        slices: { ...plan.slices, dailyquests: questsJson(result.record) },
      };
    },
  }),

  claim: defineYardAction({
    schema: QuestClaimSchema,
    run: async ({ save, user, body, now, em }) => {
      const result = claimQuest(current(save, now), body.period, body.slot);
      if (!result.ok) return refuse(result.reason, { period: body.period, slot: body.slot });
      // A daily quest counts towards "Finish daily quests" (no points: owner, 12 Nov 2026).
      if (body.period === "daily") await creditDailyQuest(em, user.userid, now);
      const plan = planGrant(save, result.value.rewards, now);
      const report: QuestsReport = { quests: questsView(result.record, now), granted: plan.granted };
      return {
        report,
        credit: plan.credit,
        grantShiny: plan.grantShiny,
        grantCoins: { amount: plan.grantCoins, reason: "quest" },
        slices: { ...plan.slices, dailyquests: questsJson(result.record) },
      };
    },
  }),

  bonusClaim: defineYardAction({
    schema: QuestBonusSchema,
    run: ({ save, body, now }) => {
      const result = claimBonus(current(save, now), body.period);
      if (!result.ok) return refuse(result.reason, { period: body.period });
      const plan = planGrant(save, [{ kind: "shiny", amount: result.value.shiny }], now);
      const report: QuestsReport = { quests: questsView(result.record, now), granted: plan.granted };
      return {
        report,
        grantShiny: plan.grantShiny,
        slices: { ...plan.slices, dailyquests: questsJson(result.record) },
      };
    },
  }),

  claimAll: defineYardAction({
    schema: ClaimAllSchema,
    run: async ({ save, user, body, now, em }) => {
      let record = current(save, now);
      const claims = chooseClaims(save, readyClaims(record, now), body.fit);
      for (const claim of claims) {
        const result = claim.take(record);
        if (!result.ok) return refuse(result.reason);
        record = result.record;
        // Recorded as each single claim records it.
        if (claim.key === "login") {
          const { day, shiny } = result.value as { day: number; shiny: number };
          logLogin(user.userid, day, shiny, record.login.total);
        }
        if (claim.quest && claim.period === "daily") await creditDailyQuest(em, user.userid, now);
      }
      const plan = planGrant(save, claims.flatMap((claim) => claim.rewards), now);
      const report: QuestsReport = {
        quests: questsView(record, now),
        granted: plan.granted,
        claimed: claims.map((claim) => claim.key),
      };
      return {
        report,
        credit: plan.credit,
        grantShiny: plan.grantShiny,
        grantCoins: coinLines(claims, () => "quest"),
        slices: { ...plan.slices, dailyquests: questsJson(record) },
      };
    },
  }),

  swap: defineYardAction({
    schema: QuestSwapSchema,
    run: async ({ save, body, now, em }) => {
      const record = current(save, now);
      const facts = await readQuestFacts(em, save, now);
      const player = questPlayerOf(save, record.hasFriend, {
        canGift: facts?.canGift,
        attackable: facts?.attackable ?? record.attackable,
      });
      const result = swapDaily(record, player, body.slot);
      if (!result.ok) return refuse(result.reason, { slot: body.slot });
      const report: QuestsReport = { quests: questsView(result.record, now) };
      return { report, slices: { dailyquests: questsJson(result.record) } };
    },
  }),
});
