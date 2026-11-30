import type { EntityManager } from "@mikro-orm/core";

import type { EventDefinition } from "../../game-data/events/events.js";
import { Reward } from "../../enums/Rewards.js";
import type { JsonObject } from "../../types/JsonObject.js";
import { recordClear } from "./eventClears.js";
import { monsterMadnessEvents, monsterMadnessRuns, type MonsterMadnessRun } from "./monsterMadnessRuns.js";
import type { EventProgressStore } from "./progressStore.js";
import { claimsUntil, eventWindow } from "./schedule.js";

/**
 * Monster Madness clears (owner, 30 Nov 2026): reaching the run's goal
 * (100M points) CLEARS it, and the clear's prize is one the player picks,
 * the Spurtz Cannon's next tier or a champion crystal (`eventClears.ts`). It
 * replaced the fixed crystal and its pay-out on load (29 Nov 2026).
 *
 * - **At once.** The takeover that reaches the goal records the clear and
 *   ticks the ladder's tier (`takeoverEvents.ts` `countTakeover`, through
 *   {@link clearReachedTiers}), so the Events page offers the pick with no
 *   Claim first. The clear is recorded before the tier is ticked: the
 *   clear's own key is the rule that pays once, so a crash between the two
 *   leaves at worst a tier a Claim (or the catch-up below) ticks later, and
 *   never a tick without its clear.
 * - **Never lost.** `countTakeover` logs and drops a failed write, so the
 *   owner's next load of their main yard after a run's claims closed records
 *   any clear still missing, under the yard's row lock (`yard/yardRoute.ts`
 *   `catchUpOwnerYard`): those runs' progress is read once, then the yard's
 *   {@link Reward.MM_SETTLED} mark moves past them, so a later load reads
 *   nothing. Lazy, one player at a time, never a sweep.
 * - A tier claimed under the old rules (it paid its crystal) is left alone.
 */

/** The ladder tiers of `event` that are its clear, by index. */
const clearTiers = (event: EventDefinition) =>
  (event.ladder?.tiers ?? [])
    .map((tier, index) => ({ tier, index }))
    .filter(({ tier }) => tier.rewards.some((reward) => reward.kind === "eventClear"));

/** Whether a ladder tier of `event` is a clear. */
export const hasClearTier = (event: EventDefinition): boolean => clearTiers(event).length > 0;

/**
 * Records the clear of `event` for each of its clear tiers `counter` has
 * reached and not yet ticked, then ticks it. Returns whether a clear was
 * recorded now. Both writes are single statements that land once.
 */
export const clearReachedTiers = async (
  em: EntityManager,
  store: EventProgressStore,
  userid: number,
  event: EventDefinition,
  counter: number,
  now: number,
  claimed: readonly number[] = []
): Promise<boolean> => {
  let cleared = false;
  for (const { tier, index } of clearTiers(event)) {
    if (counter < tier.need || claimed.includes(index)) continue;
    if (await recordClear(em, userid, event.id, event.kind, now)) cleared = true;
    await store.claimTier(em, userid, event.id, index, tier.need);
  }
  return cleared;
};

const settledMark = (rewards: unknown): number => {
  const held = rewards && typeof rewards === "object" ? (rewards as Record<string, unknown>)[Reward.MM_SETTLED] : null;
  const value = held && typeof held === "object" ? Number((held as Record<string, unknown>).value) : 0;
  return Number.isFinite(value) && value > 0 ? value : 0;
};

/**
 * The catch-up on load: records the clear of every run whose claims closed
 * since the yard's mark and whose goal was reached, if it is missing. Returns
 * the runs it recorded now (normally none: the takeover recorded them).
 */
export const settleMonsterMadnessClears = async (
  em: EntityManager,
  store: EventProgressStore,
  save: { userid: number; rewards?: unknown },
  now: number,
  runs: readonly MonsterMadnessRun[] = monsterMadnessRuns()
): Promise<string[]> => {
  const mark = settledMark(save.rewards);
  const closed = monsterMadnessEvents(runs).filter((event) => {
    const until = claimsUntil(event, eventWindow(event, now));
    return until > mark && now >= until;
  });
  if (closed.length === 0) return [];

  const progress = await store.read(em, save.userid, closed.map((event) => event.id));
  const recorded: string[] = [];
  let last = mark;
  for (const event of closed) {
    last = Math.max(last, claimsUntil(event, eventWindow(event, now)));
    const row = progress.get(event.id);
    if (!row) continue;
    if (await clearReachedTiers(em, store, save.userid, event, row.counter, now, row.claimedTiers)) recorded.push(event.id);
  }
  save.rewards = { ...((save.rewards ?? {}) as JsonObject), [Reward.MM_SETTLED]: { id: Reward.MM_SETTLED, value: last } };
  return recorded;
};
