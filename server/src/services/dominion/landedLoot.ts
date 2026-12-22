import { MAX_LOOT_PER_RESOURCE } from "../../controllers/base/save/handlers/defenderLootHandler.js";
import { HARVESTER_TYPES, RESOURCE_KEYS } from "../../game-rules/combat/index.js";
import type { BuildingDataMap } from "../../types/BuildingData.js";
import type { DominionBattleResult } from "./battle.js";
import type { Stock } from "./practiceTypes.js";
import type { Site } from "./world.js";

/** What one battle's loot does to both sides. */
export interface LandedLoot {
  /** The attacker's gain, before the camp bonuses. */
  readonly paid: Stock;
  /** What the owner's bank or the camp's stock pays, never positive. */
  readonly bankDelta: Stock;
  /** What each producer gave, by building id. */
  readonly producers: Readonly<Record<string, number>>;
}

/**
 * Takes what the battle won from the producers out of them, never more than
 * each holds, as `stealFromHarvesters` does for a raid. (That file brings the
 * whole server with it, which an event world must load without.)
 */
const takeFromProducers = (buildings: BuildingDataMap, producers: LandedLoot["producers"]) => {
  const left: BuildingDataMap = { ...buildings };
  const stolen: Stock = { r1: 0, r2: 0, r3: 0, r4: 0 };
  for (const [key, building] of Object.entries(buildings)) {
    const type = Number(building.t);
    const held = Math.max(0, Math.trunc(Number(building.st) || 0));
    const taken = Math.min(held, producers[String(building.id ?? key)] ?? 0);
    if (!HARVESTER_TYPES.includes(type) || taken <= 0) continue;
    left[key] = { ...building, st: held - taken };
    stolen[`r${type}` as keyof Stock] += taken;
  }
  return { left, stolen };
};

/**
 * Lands loot by Map Room 2's rules (owner, 22 Dec 2026).
 *
 * - A player's outpost has nothing of its own. The attacker is paid what the
 *   owner's stock holds now, per resource, and the owner loses exactly that.
 * - On a camp or a main yard, what the battle took from a producer leaves that
 *   producer, and the stock pays only the rest. Event homes bank their
 *   production at once, so today only camps have producers with something in.
 *
 * The normal game's rules are `heldToOwnersBank` and `landDefenderLoss`
 * (`base/combat/defenderLoss.ts`, branch fix/camp-outpost-loot). Use those here
 * once both are in one branch. An event battle has no low-level loot bonus.
 */
export const landLoot = (
  kind: Site["kind"], bank: Readonly<Stock>,
  { loot, defenderDelta, harvesterLoss = {} }: Pick<DominionBattleResult, "loot" | "defenderDelta" | "harvesterLoss">,
  buildings?: BuildingDataMap,
): LandedLoot => {
  if (kind === "outpost") {
    const paid = { r1: 0, r2: 0, r3: 0, r4: 0 };
    const bankDelta = { ...paid };
    for (const key of RESOURCE_KEYS) {
      paid[key] = Math.max(0, Math.min(loot[key], Math.floor(bank[key]), MAX_LOOT_PER_RESOURCE));
      if (paid[key]) bankDelta[key] = -paid[key];
    }
    return { paid, bankDelta, producers: {} };
  }
  const { stolen } = takeFromProducers(buildings ?? {}, harvesterLoss);
  const bankDelta = { r1: 0, r2: 0, r3: 0, r4: 0 };
  for (const key of RESOURCE_KEYS) bankDelta[key] = Math.min(0, (defenderDelta[key] ?? 0) + stolen[key]);
  return { paid: { ...loot }, bankDelta, producers: harvesterLoss };
};

/** The yard with that loot gone from its producers. */
export const emptyProducers = (buildings: BuildingDataMap, producers: LandedLoot["producers"]): BuildingDataMap =>
  takeFromProducers(buildings, producers).left;
