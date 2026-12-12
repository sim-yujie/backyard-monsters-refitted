import type { DesignedYard } from "../designedYardTypes.js";
import { designedYard as yard01 } from "./yard-01.js";

/**
 * Every Gauntlet yard the Inferno yard editor saved, by number (written by
 * `controllers/tribeEditor/infernoEditor.ts`; read by `../designedYards.ts`).
 * One file per yard, `yard-NN.ts`, beside this one.
 */
export const gauntletYards: Readonly<Record<number, DesignedYard>> = {
  1: yard01,
};
