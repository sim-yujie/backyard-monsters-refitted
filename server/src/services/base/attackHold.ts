import type { Loaded } from "@mikro-orm/core";

import { Save } from "../../database/models/save.model.js";
import { postgres } from "../../server.js";

/**
 * An attack that took its yard by the clock (`settleAndClaim.ts`) holds it
 * until it has landed: a yard its owner could use again before then would be
 * landed on with jobs the battle never saw. The hold is on the row itself
 * (`attackHeldUntil`), so it needs no switch, and it ends by itself.
 */

/**
 * Notes on the row that the attack has something to land, once: called after
 * its checkpoint is stored. An attack nothing was dropped in, or one that
 * lands the old way, holds the yard for its window alone.
 */
export const holdForLanding = async (row: Loaded<Save, never, "basesaveid" | "attackid" | "attacks">): Promise<void> => {
  const last = row.attacks?.at(-1);
  if (!last?.asof || last.fought) return;
  await postgres.em.execute(
    `UPDATE bym.save SET attacks = jsonb_set(attacks, '{-1,fought}', 'true')
      WHERE basesaveid = ? AND attackid = ? AND (attacks->-1->>'asof')::bigint = ?`,
    [row.basesaveid, row.attackid, last.asof]
  );
};

/** Whether the yard is still as the attack on it found it: held, nobody has written its timers since. */
export const asTheAttackFoundIt = (row: Pick<Save, "savetime">, asof: number): boolean => Number(row.savetime) === asof;

/** Gives an attack up that can no longer land: its yard is its owner's again. Nothing if the row has moved on. */
export const giveUpAttack = async (basesaveid: number, attackid: number): Promise<void> => {
  await postgres.em.nativeUpdate(Save, { basesaveid, attackid }, { attackid: 0 });
};
