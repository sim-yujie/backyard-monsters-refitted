import { wastelandYardFiles } from "./wasteland-yards/index.js";
import type { WastelandYard } from "./wastelandYardTypes.js";

/**
 * The Frozen Wasteland's saved yards, by number (1-43,
 * `wastelandYardTypes.ts`): the data files, then the tribe yard editor's
 * saves made since this server started on top (so a save opens again at once
 * on a server without `--watch`).
 *
 * Static data in memory: serving a yard reads no database (design for scale).
 */

const savedThisRun: Record<number, WastelandYard> = {};

/** Whether the data files count; off only in tests ({@link ignoreShippedWastelandYards}). */
let shipped = true;

export const wastelandYards = (): Record<number, WastelandYard> => ({
  ...(shipped ? wastelandYardFiles : {}),
  ...savedThisRun,
});

/** Wasteland yard `n`, or undefined when it has none saved. */
export const wastelandYard = (n: number): WastelandYard | undefined => wastelandYards()[n];

/** Records an editor save, so it opens (and is fought) at once. */
export const rememberWastelandYard = (yard: WastelandYard): void => {
  savedThisRun[yard.n] = yard;
};

/** Forgets this run's saves (tests). */
export const forgetWastelandYards = (): void => {
  for (const key of Object.keys(savedThisRun)) delete savedThisRun[Number(key)];
};

/** Whether the data files count (the yard pools follow it too, `wastelandYardPools.ts`). */
export const shippedWastelandYardsOn = (): boolean => shipped;

/** Leaves the data files out, so only this run's saves count (tests). */
export const ignoreShippedWastelandYards = (ignore: boolean): void => {
  shipped = !ignore;
};
