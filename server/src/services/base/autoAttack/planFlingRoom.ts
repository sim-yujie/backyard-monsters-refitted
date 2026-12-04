import type { Save } from "../../../database/models/save.model.js";
import { autoAttackRefusedErr } from "../../../errors/errors.js";
import { bucketCost, type FlingLog, type MonsterLevels } from "../../../game-rules/combat/index.js";
import { surfaceArmyLevels } from "../../inferno/surfaceLevels.js";
import { championRoomOf } from "../combat/flingRoom.js";
import { flingRoomAtStart } from "../combat/flingRoomAtStart.js";
import { planLog, planNeeds, type AttackPlan, type OwnedChampion } from "./attackPlan.js";

/**
 * Repeat attack and the fling room (patch 10.1, owner 4 Dec 2026). A plan
 * was recorded under the room its hand attack had, 2,250 before 10.1; the
 * room now follows the attacker's Flinger level (`flingRoomAtStart`). A plan
 * whose biggest fling is more than the room the player has now is refused,
 * in the camp window's plan check and again by the run, before the putty fee
 * and before anything moves. It is never trimmed: the player plays the camp
 * once by hand to record a plan that fits.
 *
 * A fling counts as the new rule counts a hand attack's (`flingsOverRoom`
 * with the champion-first mark): its monsters at the levels they fight at,
 * plus the flung champion's own room at the level it has now (`planLog`).
 */

/** The plan's biggest fling against the room the player has now. */
export interface PlanOverRoom {
  /** The biggest fling of the plan, in bucket units, champion included. */
  readonly biggest: number;
  /** What one fling may carry now. */
  readonly room: number;
}

/**
 * The biggest fling of a log: monsters plus the champion's own room.
 *
 * @param log - The log as it would be fought (`planLog`).
 * @param levels - The monster levels it would be fought at.
 */
export const biggestFling = (log: Pick<FlingLog, "events">, levels: MonsterLevels | undefined): number => {
  let biggest = 0;
  for (const event of log.events) {
    if (event.kind !== "fling") continue;
    biggest = Math.max(biggest, bucketCost(event.monsters, levels) + championRoomOf(event.champion));
  }
  return biggest;
};

/**
 * Whether a plan's biggest fling is over the room the player has now: null
 * when it fits (or when no Flinger level can be read, which leaves the
 * attack held to 2,250 as the session will be).
 *
 * @param attacker - The attacker's main save (its champions, academy, Flinger).
 * @param plan - The stored plan.
 * @param reaching - The yards whose Flinger reaches the camp (`ownYardsInReach`).
 */
export const planOverRoom = async (
  attacker: Pick<Save, "baseid" | "flinger" | "champion" | "academy" | "baseid_inferno">,
  plan: AttackPlan,
  reaching: readonly string[]
): Promise<PlanOverRoom | null> => {
  const room = await flingRoomAtStart(attacker, reaching);
  if (room === undefined) return null;
  const levels = await surfaceArmyLevels(attacker, { plan: { ...planNeeds(plan).monsters } });
  const biggest = biggestFling(planLog(plan, 0, attacker.champion as OwnedChampion[] | null), levels);
  return biggest > room ? { biggest, room } : null;
};

/**
 * The run's check: refuses the plan with `flingRoom` when its biggest fling
 * is over the room (see {@link planOverRoom}). Call it before the fee.
 *
 * @throws {ClientSafeError} `autoAttackRefusedErr("flingRoom", { biggest, room })`.
 */
export const requirePlanInRoom = async (
  attacker: Parameters<typeof planOverRoom>[0],
  plan: AttackPlan,
  reaching: readonly string[]
): Promise<void> => {
  const over = await planOverRoom(attacker, plan, reaching);
  if (over) throw autoAttackRefusedErr("flingRoom", over);
};
