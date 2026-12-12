import type { DesignedYard } from "../designedYardTypes.js";
import { designedYard as yard01 } from "./yard-01.js";
import { designedYard as yard02 } from "./yard-02.js";
import { designedYard as yard03 } from "./yard-03.js";
import { designedYard as yard04 } from "./yard-04.js";
import { designedYard as yard05 } from "./yard-05.js";
import { designedYard as yard06 } from "./yard-06.js";
import { designedYard as yard07 } from "./yard-07.js";
import { designedYard as yard08 } from "./yard-08.js";
import { designedYard as yard09 } from "./yard-09.js";
import { designedYard as yard10 } from "./yard-10.js";

/**
 * Every Gauntlet yard the Inferno yard editor saved, by number (written by
 * `controllers/tribeEditor/infernoEditor.ts`; read by `../designedYards.ts`).
 * One file per yard, `yard-NN.ts`, beside this one.
 */
export const gauntletYards: Readonly<Record<number, DesignedYard>> = {
  1: yard01,
  2: yard02,
  3: yard03,
  4: yard04,
  5: yard05,
  6: yard06,
  7: yard07,
  8: yard08,
  9: yard09,
  10: yard10,
};
