import { sendAttackLeft } from "@/api/base";
import { isRowlessTarget } from "@/game/attack/attackCheckpoint";
import type { AttackTarget } from "@/game/attack/attackTarget";

/**
 * Tells the server an attack is over with nothing to save, so the yard is free
 * at once. Nothing for a fight the server keeps no attack for (a practice
 * attack, a replay). Never rejects: a call that is lost is made good by the
 * player's next load, or by the attack's window running out.
 *
 * @param token - The Bearer token from when the attack was open; a sign-out clears the live one first.
 */
export const tellAttackLeft = async (
  target: AttackTarget,
  token: string | null,
  send: typeof sendAttackLeft = sendAttackLeft,
): Promise<void> => {
  const attackid = Number(target.load?.attackid);
  if (!Number.isSafeInteger(attackid) || attackid <= 0) return;
  const row = Number(target.load?.basesaveid);
  const hasRow = Number.isSafeInteger(row) && row > 0;
  if (!hasRow && !isRowlessTarget(target)) return;
  try {
    await send({ basesaveid: hasRow ? row : 0, baseid: target.baseid, attackid }, token);
  } catch {
    // The next load, or the window, frees the yard.
  }
};
