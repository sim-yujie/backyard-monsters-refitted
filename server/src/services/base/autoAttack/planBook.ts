import type { SavedPlan } from "../../../game-rules/autoAttack/verdict.js";
import { AttackPlanRow } from "../../../database/models/attackplan.model.js";
import { postgres } from "../../../server.js";
import { getCurrentDateTime } from "../../../utils/getCurrentDateTime.js";
import { parseStoredPlan, savedPlanOf, type CampKey } from "./attackPlan.js";
import { LAST_SLOT, findAttackPlan } from "./attackPlanStore.js";
import { lastRepeatStart, repeatStartsInWindow } from "./repeatCap.js";

/**
 * A player's saved Repeat attacks as their map keeps them for the session
 * (`web/src/game/autoAttack/planBook.ts`), so that clicking a camp asks
 * nothing. It only ever decides what a window says: a Repeat's press is
 * checked against the server's own rows (`autoAttack.ts`).
 */

/**
 * When the newest saved plan was recorded and when the newest Repeat attack
 * started, unix seconds, 0 for none. Both only grow, so a map holding
 * an older pair knows its book is behind.
 */
export type PlanStamp = readonly [recordedAt: number, startedAt: number];

export interface PlanBookAnswer {
  readonly plans: readonly SavedPlan[];
  /** When each Repeat attack still counted by the cap started, unix seconds. */
  readonly starts: readonly number[];
  readonly stamp: PlanStamp;
}

/** Every saved plan of a player's (one a tribe and level, 80 at most). */
export const planBookOf = async (userid: number): Promise<PlanBookAnswer> => {
  const [rows, starts] = await Promise.all([
    postgres.em.find(AttackPlanRow, { userid, slot: LAST_SLOT }, { disableIdentityMap: true }),
    repeatStartsInWindow(postgres.em, userid, getCurrentDateTime()),
  ]);
  const plans: SavedPlan[] = [];
  let newest = 0;
  for (const row of rows) {
    const recordedAt = Math.floor(new Date(row.recorded_at).getTime() / 1000);
    newest = Math.max(newest, recordedAt);
    const plan = parseStoredPlan(row.plan);
    if (!plan) continue;
    plans.push(savedPlanOf(row, { plan, baseid: row.baseid, recordedAt }));
  }
  return { plans, starts, stamp: [newest, starts.at(-1) ?? 0] };
};

/** The plan a player has just recorded, for the answer to the save that recorded it. */
export const savedPlanFor = async (userid: number, key: CampKey): Promise<SavedPlan | null> => {
  const stored = await findAttackPlan(userid, key);
  return stored && savedPlanOf(key, stored);
};

/** The book's {@link PlanStamp} alone, for the player's own main yard load: two index reads. */
export const planStampOf = async (userid: number): Promise<PlanStamp> => {
  const [plans, started] = await Promise.all([
    postgres.em.execute<{ at: string | number | null }[]>(
      `SELECT floor(extract(epoch FROM max(recorded_at))) AS at FROM bym.attack_plan WHERE userid = ? AND slot = ?`,
      [userid, LAST_SLOT]
    ),
    lastRepeatStart(postgres.em, userid),
  ]);
  return [Number(plans[0]?.at ?? 0), started];
};
