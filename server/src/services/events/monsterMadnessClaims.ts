import type { EntityManager } from "@mikro-orm/core";

import { Reward } from "../../enums/Rewards.js";
import type { JsonObject } from "../../types/JsonObject.js";
import { grantCrystals } from "./championCrystals.js";
import { monsterMadnessEvents, monsterMadnessRuns, type MonsterMadnessRun } from "./monsterMadnessRuns.js";
import type { EventProgressStore } from "./progressStore.js";
import { claimsUntil, eventWindow } from "./schedule.js";

/**
 * A crystal is never lost (owner, 29 Nov 2026): a Monster Madness clear left
 * unclaimed when its run's claim window closes is paid on the owner's next
 * load of their main yard, under its row lock (`yard/yardRoute.ts`
 * `catchUpOwnerYard`), and the page shows the usual "Crystal earned" pop-up.
 * Lazy, one player at a time, never a sweep over everyone.
 *
 * - **Which runs.** Those whose claims closed (`claimsUntil`) after the
 *   yard's {@link Reward.MM_SETTLED} mark: one read of their progress rows,
 *   then the mark moves to the last of them, so a later load reads nothing.
 * - **Once.** Each tier is paid through the same `claimTier` a Claim uses,
 *   which takes a tier once: a manual claim and this can never both pay.
 */


/** One clear paid on a load: its run, the crystals it paid, and how many the player holds after. */
export interface CrystalPaidNotice {
  readonly event: string;
  readonly count: number;
  readonly held: number;
}

const settledMark = (rewards: unknown): number => {
  const held = rewards && typeof rewards === "object" ? (rewards as Record<string, unknown>)[Reward.MM_SETTLED] : null;
  const value = held && typeof held === "object" ? Number((held as Record<string, unknown>).value) : 0;
  return Number.isFinite(value) && value > 0 ? value : 0;
};

export const settleMonsterMadnessClaims = async (
  em: EntityManager,
  store: EventProgressStore,
  save: { userid: number; rewards?: unknown },
  now: number,
  runs: readonly MonsterMadnessRun[] = monsterMadnessRuns(),
): Promise<CrystalPaidNotice[]> => {
  const mark = settledMark(save.rewards);
  const closed = monsterMadnessEvents(runs).filter((event) => {
    const window = eventWindow(event, now);
    const until = claimsUntil(event, window);
    return until > mark && now >= until;
  });
  if (closed.length === 0) return [];

  const progress = await store.read(em, save.userid, closed.map((event) => event.id));
  let rewards: unknown = save.rewards;
  const notices: CrystalPaidNotice[] = [];
  let last = mark;
  for (const event of closed) {
    last = Math.max(last, claimsUntil(event, eventWindow(event, now)));
    const row = progress.get(event.id);
    if (!row) continue;
    for (const [index, tier] of (event.ladder?.tiers ?? []).entries()) {
      if (row.counter < tier.need || row.claimedTiers.includes(index)) continue;
      const count = tier.rewards.reduce((sum, reward) => sum + (reward.kind === "crystal" ? reward.count : 0), 0);
      if (count <= 0) continue;
      if (!(await store.claimTier(em, save.userid, event.id, index, tier.need))) continue;
      const granted = grantCrystals(rewards, count);
      rewards = granted.rewards;
      notices.push({ event: event.id, count, held: granted.held });
    }
  }
  save.rewards = { ...(rewards as JsonObject), [Reward.MM_SETTLED]: { id: Reward.MM_SETTLED, value: last } };
  return notices;
};

