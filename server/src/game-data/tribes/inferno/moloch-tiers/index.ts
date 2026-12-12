import type { DesignedYard } from "../designedYardTypes.js";

/**
 * Every Moloch tier yard the Inferno yard editor saved, by number (written by
 * `controllers/tribeEditor/infernoEditor.ts`; read by `../designedYards.ts`).
 * One file per yard, `yard-NN.ts`, beside this one.
 */
export const molochTierYards: Readonly<Record<number, DesignedYard>> = {};
