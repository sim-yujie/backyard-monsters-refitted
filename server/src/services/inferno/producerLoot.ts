import { HARVESTER_TYPES, RESOURCE_KEYS, type ResourceAmounts } from "../../game-rules/combat/index.js";
import type { BuildingDataMap } from "../../types/BuildingData.js";
import { stealFromHarvesters } from "../raids/raidLanding.js";

/** An attack's loss, taken out of the yard's producers as far as they gave it. */
export interface ProducerLoot {
  /** The yard with the looted amounts out of its producers. */
  buildingdata: BuildingDataMap;
  /** What really left the producers, per resource. */
  taken: ResourceAmounts;
  /** What is left for the owner's bank to pay. */
  bankLoss: ResourceAmounts;
}

/**
 * Splits what an attack on an Inferno yard took between the yard's producers
 * and its owner's bank, and empties the producers (bug #119).
 *
 * The battle loots a producer out of what it holds itself (`st`,
 * `BRESOURCE.as:93-134`), which was never in the bank. Charged to the bank,
 * that loot was paid only as far as the bank held as much, and the producer
 * kept it. Here each producer pays what the battle took from it, never more
 * than it holds now, and the bank pays only for the rest. Moloch's raid
 * lands the same way (`infernoRaidLanding.ts`).
 *
 * @param before - The yard's stored `buildingdata`.
 * @param loss - What the attack took in all, each amount at least 0. It can be
 *   less than the replay's (`attackLootOf`): the producers then pay it first.
 * @param harvesterLoss - What the server's battle took from each producer, by building id.
 */
export const landProducerLoot = (
  before: BuildingDataMap,
  loss: ResourceAmounts,
  harvesterLoss: Readonly<Record<string, number>> | undefined
): ProducerLoot => {
  const bankLoss: ResourceAmounts = { ...loss };
  const typeOf = new Map(Object.entries(before).map(([key, building]) => [String(building?.id ?? key), Number(building?.t)]));
  const share: Record<string, number> = {};
  for (const [id, gave] of Object.entries(harvesterLoss ?? {})) {
    const type = typeOf.get(id);
    if (type === undefined || !HARVESTER_TYPES.includes(type)) continue;
    const key = `r${type}` as keyof ResourceAmounts;
    share[id] = Math.min(Math.max(0, Math.trunc(gave)), bankLoss[key]);
    bankLoss[key] -= share[id];
  }
  const { buildingdata, stolen } = stealFromHarvesters(before, share);
  return { buildingdata, taken: stolen, bankLoss };
};

/** Two sets of amounts together. */
export const addAmounts = (one: ResourceAmounts, other: ResourceAmounts): ResourceAmounts => {
  const sum = { ...one };
  for (const key of RESOURCE_KEYS) sum[key] += other[key];
  return sum;
};
