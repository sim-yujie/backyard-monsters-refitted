import type { DesignedSlot, DesignedYard } from "./designedYardTypes.js";
import { gauntletYards } from "./gauntlet/index.js";
import { molochTierYards } from "./moloch-tiers/index.js";

/**
 * The Inferno yards the owner designed in the tribe yard editor's Inferno
 * mode (`designedYardTypes.ts`): the Gauntlet's pit floors and the new Moloch
 * tiers, by number.
 *
 * Nothing in the game fights them yet (step 1 of the Inferno expansion, 5 Dec
 * 2026): the game-rules work loads them from here. Each `yard` is shaped like
 * a Moloch or Descent yard (`molochTribes.ts`), so it can be fought the same way.
 */

const SHIPPED: Readonly<Record<DesignedSlot, Readonly<Record<number, DesignedYard>>>> = {
  gauntlet: gauntletYards,
  molochTier: molochTierYards,
};

/** Saves made since this server started, over the data files (a server without `--watch` keeps running). */
const savedThisRun: Record<DesignedSlot, Record<number, DesignedYard>> = { gauntlet: {}, molochTier: {} };

/** Whether the data files count; off only in tests ({@link ignoreShippedDesignedYards}). */
let shipped = true;

/** Every saved yard of a kind, by number: the data files', then this run's saves on top. */
export const designedYards = (slot: DesignedSlot): Record<number, DesignedYard> => ({
  ...(shipped ? SHIPPED[slot] : {}),
  ...savedThisRun[slot],
});

/** One saved yard, or undefined when that number has none. */
export const designedYard = (slot: DesignedSlot, n: number): DesignedYard | undefined => designedYards(slot)[n];

/** Records a save made by the editor, so it opens again at once. */
export const rememberDesignedYard = (yard: DesignedYard): void => {
  savedThisRun[yard.slot][yard.n] = yard;
};

/** Forgets this run's saves (tests). */
export const forgetDesignedYards = (): void => {
  savedThisRun.gauntlet = {};
  savedThisRun.molochTier = {};
};

/** Leaves the data files out, so only this run's saves count (tests). */
export const ignoreShippedDesignedYards = (ignore: boolean): void => {
  shipped = !ignore;
};
