import { capacity } from "@/game/combat/rules";
import { COMPOUND_CAPACITY_BEFORE_NEXT } from "@/game/yard/buildingCostData";

/** The Compound, Flash's Housing Bunker. */
const COMPOUND_TYPE = 128;

/** One standing Compound: its level, and `kl`, the mark of one from before beta 14. */
export interface CompoundLevels {
  readonly level: number;
  readonly kept?: unknown;
}

/**
 * The room a yard keeps on top of what its Compounds hold together: a Compound
 * from before beta 14 keeps its old room for as long as that is more (owner,
 * 31 Dec 2026). 0 for every other yard. The server counts the same
 * (`bunkerRoom`, `transferRules.ts`).
 */
export const keptCompoundRoom = (compounds: readonly CompoundLevels[], scale: (room: number) => number = (room) => room): number => {
  const together = compounds.reduce((sum, { level }) => sum + scale(capacity(COMPOUND_TYPE, level, "inferno")), 0);
  const old = compounds
    .filter(({ kept }) => Number(kept) >= 1)
    .map(({ level, kept }) => scale(COMPOUND_CAPACITY_BEFORE_NEXT[Math.min(level, Number(kept), COMPOUND_CAPACITY_BEFORE_NEXT.length) - 1] ?? 0));
  return Math.max(0, Math.max(0, ...old) - together);
};
