import type { Save } from "../../../database/models/save.model.js";
import { defenderLootHandler } from "../../../controllers/base/save/handlers/defenderLootHandler.js";
import { BaseType } from "../../../enums/Base.js";
import { RESOURCE_KEYS, type ResourceAmounts } from "../../../game-rules/combat/index.js";
import { landProducerLoot } from "../../inferno/producerLoot.js";
import type { OutpostOwnerSave } from "../getOutpostOwnerSave.js";

/**
 * Takes what an attack looted off its defender, for both landings: the final
 * save (`baseSave.ts`) and the finaliser (`finaliseAttack.ts`).
 *
 * On a main yard, what the battle took out of a producer (`harvesterLoss`)
 * leaves that producer's own unbanked amount (`st`), and the bank pays only
 * for the rest (owner, 22 Dec 2026). Before, the whole loss was charged to the
 * bank and the producers kept theirs, so with an empty bank the same producer
 * loot could be won again and again. An Inferno yard lands the same way
 * (`producerLoot.ts`, bug #119).
 *
 * A producer that holds less than the battle took from it was collected in
 * between (an attack left unsaved past its window no longer locks the yard):
 * that part is in the bank now, so the bank pays it.
 *
 * Every other yard pays from its bank alone, as before: an outpost's
 * producers hold nothing of their own (`outpostHarvesterStock`), and a wild
 * monster camp's are left as they were.
 *
 * Call it inside the landing's transaction, on the rows read under its lock
 * (`beginAttackLanding`) and before `savetime` moves: `st` counts from the
 * stored `savetime`, and so does what is taken from it.
 *
 * @param defender - The attacked yard; a main yard's `buildingdata` is replaced.
 * @param outpostOwnerSave - The owner's main row, whose bank an outpost draws on.
 * @param delta - The whole loss, as a delta that is never positive (`attackLootOf`).
 * @param harvesterLoss - What the server's battle took from each producer, by building id.
 * @returns The row whose bank paid.
 */
export const landDefenderLoss = (
  defender: Save,
  outpostOwnerSave: OutpostOwnerSave | null,
  delta: ResourceAmounts,
  harvesterLoss: Readonly<Record<string, number>> | undefined
): Save | OutpostOwnerSave => {
  const bank = outpostOwnerSave ?? defender;
  if (defender.type !== BaseType.MAIN || !defender.buildingdata || !harvesterLoss) {
    defenderLootHandler(delta, bank);
    return bank;
  }

  const loss: ResourceAmounts = { r1: 0, r2: 0, r3: 0, r4: 0 };
  for (const key of RESOURCE_KEYS) loss[key] = Math.max(0, -delta[key]);
  const { buildingdata, taken } = landProducerLoot(defender.buildingdata, loss, harvesterLoss);
  defender.buildingdata = buildingdata;

  const bankDelta: ResourceAmounts = { r1: 0, r2: 0, r3: 0, r4: 0 };
  for (const key of RESOURCE_KEYS) bankDelta[key] = taken[key] - loss[key];
  defenderLootHandler(bankDelta, bank);
  return bank;
};
