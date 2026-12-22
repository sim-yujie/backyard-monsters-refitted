import type { Save } from "../../../database/models/save.model.js";
import { MAX_LOOT_PER_RESOURCE, defenderLootHandler } from "../../../controllers/base/save/handlers/defenderLootHandler.js";
import { BaseType } from "../../../enums/Base.js";
import {
  LOW_LEVEL_LOOT_CEILING,
  RESOURCE_KEYS,
  lowLevelLootBonus,
  type ResourceAmounts,
} from "../../../game-rules/combat/index.js";
import { landProducerLoot } from "../../inferno/producerLoot.js";
import type { OutpostOwnerSave } from "../getOutpostOwnerSave.js";
import { poolAmounts, type AttackLoot } from "./attackLoot.js";

/**
 * An attack's loot off a player's outpost, held to what its owner has when it
 * lands (owner, 22 Dec 2026). Any other yard's loot comes back as it was.
 *
 * The battle itself takes no more than the bank it started from
 * (`BattleOptions.outpostBank`), so this changes nothing while the bank still
 * covers the owner's loss. It is there for a bank that shrank during the
 * battle: the owner spent, or an attack on another of their outposts, which
 * share the bank, landed first. And for an attack started under older rules,
 * whose producers gave a stock the owner never had.
 *
 * Per resource the owner then loses what the bank has left, and the attacker
 * is credited that with the low-level bonus on it (`ATTACK.as:678-680`).
 *
 * Call it inside the landing's transaction, on the owner's main row as read
 * under its lock (`beginAttackLanding`). Everything the landing writes or
 * tells then reads the answer.
 *
 * @param defender - The attacked yard.
 * @param outpostOwnerSave - The owner's main row, or null when it is gone: nothing to pay from.
 * @param loot - The loot rule's answer ({@link AttackLoot}).
 * @param attackerLevel - The level the battle was fought at (the session's `attackerlevel`).
 */
export const heldToOwnersBank = (
  defender: Pick<Save, "type">,
  outpostOwnerSave: Pick<OutpostOwnerSave, "resources"> | null,
  loot: AttackLoot,
  attackerLevel: number | undefined
): AttackLoot => {
  if (defender.type !== BaseType.OUTPOST) return loot;
  const bank = poolAmounts(outpostOwnerSave?.resources);
  const bonus = lowLevelLootBonus(attackerLevel ?? LOW_LEVEL_LOOT_CEILING);
  const credit: ResourceAmounts = { r1: 0, r2: 0, r3: 0, r4: 0 };
  const defenderDelta: ResourceAmounts = { r1: 0, r2: 0, r3: 0, r4: 0 };
  for (const key of RESOURCE_KEYS) {
    const fought = -loot.defenderDelta[key];
    const lost = Math.min(fought, Math.floor(bank[key]), MAX_LOOT_PER_RESOURCE);
    if (lost > 0) defenderDelta[key] = -lost;
    credit[key] = lost === fought ? loot.credit[key] : Math.min(loot.credit[key], Math.floor(lost * bonus));
  }
  return { ...loot, credit, defenderDelta };
};

/**
 * Takes what an attack looted off its defender, for both landings: the final
 * save (`baseSave.ts`) and the finaliser (`finaliseAttack.ts`).
 *
 * On a main yard and a Map Room 2 wild monster camp, what the battle took out
 * of a producer (`harvesterLoss`) leaves that producer's own unbanked amount
 * (`st`), and the bank pays only for the rest (owner, 22 Dec 2026). Before, the whole loss was charged to the
 * bank and the producers kept theirs, so with an empty bank the same producer
 * loot could be won again and again. An Inferno yard lands the same way
 * (`producerLoot.ts`, bug #119). A camp that regrows (`regrowCamp.ts`) has its
 * producers full again.
 *
 * A producer that holds less than the battle took from it was collected in
 * between (an attack left unsaved past its window no longer locks the yard):
 * that part is in the bank now, so the bank pays it.
 *
 * An outpost pays from its owner's bank alone: its producers hold nothing of
 * their own ({@link heldToOwnersBank}).
 *
 * Call it inside the landing's transaction, on the rows read under its lock
 * (`beginAttackLanding`) and before `savetime` moves: `st` counts from the
 * stored `savetime`, and so does what is taken from it.
 *
 * @param defender - The attacked yard; a main yard's or a camp's `buildingdata` is replaced.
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
  const ownProducers = defender.type === BaseType.MAIN || defender.type === BaseType.TRIBE;
  if (!ownProducers || !defender.buildingdata || !harvesterLoss) {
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
