import type { BaseLoadResponse, BuildingData, FiredTrap, Resources, UpgradeCost } from "@/api/types";
import { costOf, type YardKind } from "./buildingCosts";
import type { YardBuilding } from "./yardModel";

/**
 * Used traps (owner, 22 Dec 2026): a trap that went off stays on its spot,
 * does nothing and still counts in the Build menu, until the player arms it
 * again at its build price.
 *
 * The server keeps them on the save's `firedtraps`, never in `buildingdata`
 * (`server/src/services/yardplanner/firedTraps.ts`), so no battle, Baiter test
 * or replay played from a save can meet one. Only the player's own yard draws
 * them: `readYard` adds them when asked (`ReadYardOptions.usedTraps`), marked
 * {@link YardBuilding.used}.
 */

/** Whether an entry has an id. Every entry a Beta 13 server sends the owner has. */
const known = (trap: FiredTrap): trap is FiredTrap & { id: number } => typeof trap.id === "number" && trap.id > 0;

/** The save's used traps as building records. */
export const usedTrapRecords = (save: Pick<BaseLoadResponse, "firedtraps" | "buildingdata">): BuildingData[] =>
  (save.firedtraps ?? [])
    .filter(known)
    .filter((trap) => !save.buildingdata?.[String(trap.id)])
    .map(({ id, t, X, Y }) => ({ id, t, X, Y }));

/** What arming some traps costs, and whether the yard can pay. */
export interface ArmOffer {
  readonly ids: readonly number[];
  readonly cost: UpgradeCost;
  /** Short of the whole price: nothing is armed then (all or nothing, as Re-arm was). */
  readonly short: boolean;
}

/** The part of the store an offer reads. */
export interface ArmContext {
  readonly yard: { readonly kind: YardKind; readonly buildings: readonly YardBuilding[] };
  readonly resources: Resources;
}

const KEYS = ["r1", "r2", "r3", "r4"] as const;

/** Arming the used traps `ids` names, or every used trap; null when there is none. */
export const armOffer = (context: ArmContext, ids?: readonly number[]): ArmOffer | null => {
  const traps = context.yard.buildings.filter((one) => one.used === true && (!ids || ids.includes(one.id)));
  const cost: UpgradeCost = { r1: 0, r2: 0, r3: 0, r4: 0 };
  const priced: number[] = [];
  for (const trap of traps) {
    const step = costOf(trap.type, 0, context.yard.kind);
    if (!step) continue;
    priced.push(trap.id);
    KEYS.forEach((key, index) => (cost[key] += Number(step[index]) || 0));
  }
  if (priced.length === 0) return null;
  const held = (key: (typeof KEYS)[number]): number => Number(context.resources[key]) || 0;
  return { ids: priced, cost, short: KEYS.some((key) => held(key) < cost[key]) };
};
