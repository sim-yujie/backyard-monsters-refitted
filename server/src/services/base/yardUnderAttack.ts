import type { Loaded } from "@mikro-orm/core";
import type { Save } from "../../database/models/save.model.js";
import { isAttackActive } from "./isAttackActive.js";
import { readAttackSession, readAttackSessions } from "./attackSessionStore.js";

/**
 * Whether an attack is running on a yard: its own record, or a live attack
 * session. A route that moves or deletes a yard refuses while one runs, as
 * the attack's save would land on a yard that has moved or no longer exists
 * (`migrateBase.ts`, `migrateToFriend.ts`).
 */
export const yardUnderAttack = async (yard: Save): Promise<boolean> =>
  isAttackActive(yard) || (await readAttackSession(yard.basesaveid)) !== null;

/**
 * {@link yardUnderAttack} for several yards, their sessions read in one Redis
 * round trip instead of one each.
 *
 * @returns Whether each yard is under attack, in the same order.
 */
export const yardsUnderAttack = async (
  yards: readonly Loaded<Save, never, "basesaveid" | "attackid" | "attacks">[]
): Promise<boolean[]> => {
  const sessions = await readAttackSessions(yards.map((yard) => yard.basesaveid));
  return yards.map((yard, index) => isAttackActive(yard) || sessions[index] !== null);
};
