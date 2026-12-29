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
import { designedYard as yard11 } from "./yard-11.js";
import { designedYard as yard12 } from "./yard-12.js";
import { designedYard as yard13 } from "./yard-13.js";
import { designedYard as yard14 } from "./yard-14.js";
import { designedYard as yard15 } from "./yard-15.js";
import { designedYard as yard16 } from "./yard-16.js";
import { designedYard as yard17 } from "./yard-17.js";
import { designedYard as yard18 } from "./yard-18.js";
import { designedYard as yard19 } from "./yard-19.js";
import { designedYard as yard20 } from "./yard-20.js";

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
  11: yard11,
  12: yard12,
  13: yard13,
  14: yard14,
  15: yard15,
  16: yard16,
  17: yard17,
  18: yard18,
  19: yard19,
  20: yard20,
};
