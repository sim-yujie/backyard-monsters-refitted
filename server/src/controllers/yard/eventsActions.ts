import type { EntityManager } from "@mikro-orm/core";
import z from "zod";

import type { Save } from "../../database/models/save.model.js";
import { KRALLEN_MAX_LEVEL } from "../../game-data/events/eventRewards.js";
import { eventById, tierNeed, type EventDefinition } from "../../game-data/events/events.js";
import { chooseClaims, ClaimAllSchema, coinLines, needsOwnButton, type ReadyClaim } from "../../services/events/claimAll.js";
import { recordClear } from "../../services/events/eventClears.js";
import { planGrant, type GrantedReward } from "../../services/events/grant.js";
import { krallenStartLevel } from "../../services/events/krallenPenalty.js";
import { krallenLevelOf } from "../../services/events/krallenReward.js";
import { liveEvents } from "../../services/events/liveEvents.js";
import { NO_PROGRESS, type EventProgressStore } from "../../services/events/progressStore.js";
import { ROOKIE_REWARD, rookieState, rookieStatus, rookieStore } from "../../services/events/rookiePass.js";
import { checkInWeekend, weekendCheckinState, type WeekendCheckinState } from "../../services/events/weekendCoins.js";
import {
  claimsUntil,
  eventWindow,
  nextUtcMidnight as nextDayAt,
  statusAt,
  utcDay,
} from "../../services/events/schedule.js";
import { yardBadRequestErr, yardRefusedErr } from "../../services/yard/yardErrors.js";
import { defineYardAction } from "./yardAction.js";

/**
 * The event claims (`game-data/events/events.ts`), as yard actions on the
 * main yard: each runs under the save row lock, records the claim in
 * `bym.event_progress` through the same transaction and pays through the
 * wrapper's outcome (`services/events/grant.ts`), so the claim and its
 * reward commit or roll back together. Bound to routes in `events.ts`; the
 * store is a parameter so tests run without a database.
 *
 * - `events/calendar/claim { event }`: today's calendar reward. One a UTC
 *   day; the next claim is the next day number, whenever the player comes
 *   back (a missed day is not lost, there are just fewer days left to reach
 *   the end). Refusals: `400 unknownEvent`, `409 eventNotActive {startsAt,
 *   endsAt}`, `409 claimedToday {nextAt}`, `409 calendarDone`.
 * - `events/ladder/claim { event, tier }`: one collection-ladder tier, once
 *   the counter reaches it (the Krallen Hunt's goal by her level when the
 *   hunt began, `huntStartLevel`, `tierNeed`), while the event is on or, for an event with
 *   `claimDays`, until that many days after its end (the counter stops at
 *   the end, so only a tier reached in time can be claimed then).
 *   Refusals: `400 unknownEvent`, `400 unknownTier`, `409 eventNotActive`,
 *   `409 tierClaimed`, `409 tierLocked {have, need}`, `409 needsKrallen`
 *   (the 3x mark's loot aura without a Krallen yet). A tier paying Krallen
 *   at her top level is claimed and pays nothing (`granted` says
 *   `raised: false`).
 *
 * - `events/claim-all { fit }`: every reward on the Notice Board's Events tab
 *   that is ready, in one go (`services/events/claimAll.ts`): calendar days,
 *   ladder tiers, the weekend check-in and the Rookie Pass's coupon, each
 *   recorded as its own claim is. Left out: a timed store item and a prize
 *   to pick. `409 nothingToClaim`, `409 wontFit`, `409 nothingFits`.
 *
 * The report says which day or tier was paid and what each reward came to
 * (`granted`; resources after the storage cap).
 */

export const CalendarClaimSchema = z.object({ event: z.string().min(1).max(64) });
export const LadderClaimSchema = z.object({
  event: z.string().min(1).max(64),
  tier: z.coerce.number().int().min(0).max(999),
});

export interface CalendarClaimReport {
  event: string;
  /** The day paid, 1-based. */
  day: number;
  granted: GrantedReward[];
  /** When the next day can be claimed (unix s), or null after the last day. */
  nextAt: number | null;
}

export interface LadderClaimReport {
  event: string;
  tier: number;
  granted: GrantedReward[];
  /** The yard's `rewards` after the claim, when it paid into them. */
  rewards?: Record<string, unknown>;
}

export interface EventsClaimAllReport {
  /** What was claimed: `calendar:<event>`, `tier:<event>:<index>`, `weekend`, `rookie`. */
  claimed: string[];
  granted: GrantedReward[];
  /** The yard's `rewards` after the claims, when they paid into them. */
  rewards?: Record<string, unknown>;
  /** The weekend check-in after it, when it was claimed: the card redraws from it. */
  checkin?: WeekendCheckinState | null;
}

/** A reward Claim All can take: `take` records it, or answers false when it is gone. */
interface EventClaim extends ReadyClaim {
  readonly take: (em: EntityManager) => Promise<boolean>;
  /** The coins are paid by `take` itself (the weekend check-in). */
  readonly paysItself?: boolean;
}

/** Everything the Events tab could claim now, in one read of the player's progress. */
const readyEventClaims = async (
  em: EntityManager,
  store: EventProgressStore,
  events: readonly EventDefinition[],
  save: Save,
  userid: number,
  now: number
): Promise<EventClaim[]> => {
  const claims: EventClaim[] = [];
  const open = events.flatMap((event) => {
    const window = eventWindow(event, now);
    const status = statusAt(window, now);
    const active = status === "active";
    return active || (status === "past" && now < claimsUntil(event, window)) ? [{ event, active }] : [];
  });
  const krallenNow = krallenLevelOf(save.champion);
  const progressOf = await store.read(em, userid, open.map(({ event }) => event.id));
  for (const { event, active } of open) {
    const progress = progressOf.get(event.id) ?? NO_PROGRESS;
    const calendar = event.calendar ?? [];
    const day = calendar[progress.calendarDays];
    const today = utcDay(now);
    if (active && day && !(progress.calendarLast !== null && progress.calendarLast >= today) && !needsOwnButton(day.rewards)) {
      claims.push({
        key: `calendar:${event.id}`,
        rewards: day.rewards,
        take: async (tx) => (await store.claimCalendarDay(tx, userid, event.id, today, calendar.length)) !== null,
      });
    }
    // Her level when the hunt began, read once: a mark claimed here must not raise the next one's goal.
    const level = krallenStartLevel(event, progress, krallenNow);
    let krallen = krallenNow > 0;
    (event.ladder?.tiers ?? []).forEach((tier, index) => {
      const need = tierNeed(tier, level);
      if (progress.claimedTiers.includes(index) || progress.counter < need || needsOwnButton(tier.rewards)) return;
      // At her top a mark that pays only her would be spent on nothing, and her aura waits for her (`needsKrallen`).
      const paysHer = tier.rewards.some((reward) => reward.kind === "krallen");
      if (krallenNow >= KRALLEN_MAX_LEVEL && tier.rewards.every((reward) => reward.kind === "krallen")) return;
      if (!krallen && !paysHer && tier.rewards.some((reward) => reward.kind === "krallenAura")) return;
      krallen ||= paysHer;
      claims.push({
        key: `tier:${event.id}:${index}`,
        rewards: tier.rewards,
        take: (tx) => store.claimTier(tx, userid, event.id, index, need),
      });
    });
  }
  const checkin = await weekendCheckinState(em, userid, now);
  if (checkin && !checkin.claimedToday) {
    claims.push({
      key: "weekend",
      rewards: [{ kind: "eventCoins", amount: checkin.amount }],
      paysItself: true,
      take: async (tx) => (await checkInWeekend(tx, userid, now)).refused === undefined,
    });
  }
  if (rookieStatus(await rookieState(em, userid, save, now), now)?.ready) {
    claims.push({ key: "rookie", rewards: ROOKIE_REWARD, take: (tx) => rookieStore().claim(tx, userid, "coupon", now) });
  }
  return claims;
};

/** The coin log's reason for a claim, as the single claims write it. */
const coinReasonOf = (key: string): string => (key.startsWith("calendar:") ? "calendar" : "ladder");

/**
 * The event, on now, or the refusal. `claims`: a ladder claim, which an event
 * with `claimDays` also takes for that long after it ends.
 */
const activeEvent = (
  id: string,
  now: number,
  events: readonly EventDefinition[],
  claims = false
): EventDefinition => {
  const event = eventById(id, events);
  if (!event) throw yardBadRequestErr("There is no such event.", { event: id }, "unknownEvent");
  const window = eventWindow(event, now);
  const status = statusAt(window, now);
  const open = status === "active" || (claims && status === "past" && now < claimsUntil(event, window));
  if (!open) {
    throw yardRefusedErr("eventNotActive", "That event is not on right now.", {
      event: id,
      startsAt: window.startsAt,
      endsAt: window.endsAt,
    });
  }
  return event;
};

/** The fixed list a test passes, or every event now. */
const eventsNow = (fixed: readonly EventDefinition[] | undefined): readonly EventDefinition[] => fixed ?? liveEvents();

/**
 * The two claim actions over `store` (and, for tests, a different event list).
 * Without one, each claim reads {@link liveEvents} then, so a Monster Madness
 * run the owner starts is claimable at once.
 */
export const eventsActions = (store: EventProgressStore, fixed?: readonly EventDefinition[]) => ({
  calendarClaim: defineYardAction({
    schema: CalendarClaimSchema,
    run: async ({ save, user, body, now, em }) => {
      const event = activeEvent(body.event, now, eventsNow(fixed));
      const calendar = event.calendar ?? [];
      if (calendar.length === 0) {
        throw yardBadRequestErr("That event has no calendar.", { event: event.id }, "unknownEvent");
      }

      const today = utcDay(now);
      const day = await store.claimCalendarDay(em, user.userid, event.id, today, calendar.length);
      if (day === null) {
        const progress = (await store.read(em, user.userid, [event.id])).get(event.id);
        if ((progress?.calendarDays ?? 0) >= calendar.length) {
          throw yardRefusedErr("calendarDone", "You have claimed every day of this calendar.", { event: event.id });
        }
        throw yardRefusedErr("claimedToday", "You have claimed today's reward. Come back tomorrow!", {
          event: event.id,
          nextAt: nextDayAt(now),
        });
      }

      const plan = planGrant(save, calendar[day - 1]!.rewards, now);
      const report: CalendarClaimReport = {
        event: event.id,
        day,
        granted: plan.granted,
        nextAt: day < calendar.length ? nextDayAt(now) : null,
      };
      return {
        report,
        credit: plan.credit,
        grantShiny: plan.grantShiny,
        grantCoins: { amount: plan.grantCoins, reason: "calendar" },
        slices: plan.slices,
      };
    },
  }),

  ladderClaim: defineYardAction({
    schema: LadderClaimSchema,
    run: async ({ save, user, body, now, em }) => {
      const event = activeEvent(body.event, now, eventsNow(fixed), true);
      const tier = event.ladder?.tiers[body.tier];
      if (!tier) throw yardBadRequestErr("There is no such tier.", { event: event.id, tier: body.tier }, "unknownTier");

      // The Krallen Hunt's goal follows her level when the hunt began, under
      // the save lock: the 3x mark stays 3x the goal the player started
      // with after the first mark raised her (owner, 13 Nov 2026).
      const krallenNow = krallenLevelOf(save.champion);
      // Her loot aura needs her: without a Krallen the 3x mark waits for the
      // first mark's claim rather than being spent on nothing.
      if (krallenNow === 0 && tier.rewards.some((reward) => reward.kind === "krallenAura")) {
        throw yardRefusedErr("needsKrallen", "Win Krallen first.", { event: event.id, tier: body.tier });
      }
      const before = (await store.read(em, user.userid, [event.id])).get(event.id);
      const level = krallenStartLevel(event, before ?? NO_PROGRESS, krallenNow);
      const need = tierNeed(tier, level);
      if (!(await store.claimTier(em, user.userid, event.id, body.tier, need))) {
        const progress = (await store.read(em, user.userid, [event.id])).get(event.id);
        if (progress?.claimedTiers.includes(body.tier)) {
          throw yardRefusedErr("tierClaimed", "You have claimed that reward already.", { event: event.id, tier: body.tier });
        }
        throw yardRefusedErr("tierLocked", "You have not collected enough for that reward yet.", {
          event: event.id,
          tier: body.tier,
          have: progress?.counter ?? 0,
          need,
        });
      }

      const plan = planGrant(save, tier.rewards, now);
      // A clear tier (Monster Madness's goal): the clear and its prize to pick
      // (`eventClears.ts`). Normally the takeover that reached it did this
      // already and ticked the tier, so a Claim finds it claimed.
      if (tier.rewards.some((reward) => reward.kind === "eventClear")) {
        await recordClear(em, user.userid, event.id, event.kind, now);
      }
      // The yard's prizes after it (a Korath power, Monster Madness crystals): the
      // page keeps them in its save, which a yard answer does not carry.
      const report: LadderClaimReport = {
        event: event.id,
        tier: body.tier,
        granted: plan.granted,
        ...(plan.slices.rewards && { rewards: plan.slices.rewards }),
      };
      return {
        report,
        credit: plan.credit,
        grantShiny: plan.grantShiny,
        grantCoins: { amount: plan.grantCoins, reason: "ladder" },
        slices: plan.slices,
      };
    },
  }),

  claimAll: defineYardAction({
    schema: ClaimAllSchema,
    run: async ({ save, user, body, now, em }) => {
      const ready = await readyEventClaims(em, store, eventsNow(fixed), save, user.userid, now);
      const taken: EventClaim[] = [];
      for (const claim of chooseClaims(save, ready, body.fit)) {
        // Only what was recorded just now is paid.
        if (await claim.take(em)) taken.push(claim);
      }
      const plan = planGrant(save, taken.flatMap((claim) => claim.rewards), now);
      const report: EventsClaimAllReport = {
        claimed: taken.map((claim) => claim.key),
        granted: plan.granted,
        ...(plan.slices.rewards && { rewards: plan.slices.rewards }),
        ...(taken.some((claim) => claim.key === "weekend") && { checkin: await weekendCheckinState(em, user.userid, now) }),
      };
      return {
        report,
        credit: plan.credit,
        grantShiny: plan.grantShiny,
        grantCoins: coinLines(taken.filter((claim) => !claim.paysItself), coinReasonOf),
        slices: plan.slices,
      };
    },
  }),
});
