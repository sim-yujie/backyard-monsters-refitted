import { capacity, type CombatTargetKind } from "@/game/combat/rules";
import { COMPOUND_CAPACITY_BEFORE_NEXT } from "@/game/yard/buildingCostData";
import { infernoNextOn } from "./infernoNext";

/** The Compound, Flash's Housing Bunker. */
const COMPOUND_TYPE = 128;

/**
 * The combat rules' `capacity` with the Compound's room as the switch has
 * it: beta 12's 1,500 at level 6 while the next part is open, else Flash's
 * 1,820 (owner, 18 Dec 2026: "compound=keep" until the bigger yard opens).
 * The server counts the same (`housingBunkerCapacity`).
 */
export const capacityNow = (type: number, level: number, kind: CombatTargetKind = "main"): number => {
  if (infernoNextOn() || kind !== "inferno" || type !== COMPOUND_TYPE) return capacity(type, level, kind);
  const ladder = COMPOUND_CAPACITY_BEFORE_NEXT;
  const clamped = Math.max(1, Math.min(Math.floor(level), ladder.length));
  return ladder[clamped - 1] ?? 0;
};
