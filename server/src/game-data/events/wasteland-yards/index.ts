import type { WastelandYard } from "../wastelandYardTypes.js";
import { wastelandYard as yard37 } from "./yard-37.js";
import { wastelandYard as yard38 } from "./yard-38.js";
import { wastelandYard as yard39 } from "./yard-39.js";
import { wastelandYard as yard40 } from "./yard-40.js";
import { wastelandYard as yard41 } from "./yard-41.js";
import { wastelandYard as yard42 } from "./yard-42.js";
import { wastelandYard as yard43 } from "./yard-43.js";

/**
 * Every Frozen Wasteland yard saved, by number (written by
 * `controllers/tribeEditor/wastelandEditor.ts` and `scripts/wasteland/importLiveYards.ts`;
 * read by `../wastelandYards.ts`). One file per yard, `yard-NN.ts`, beside this one.
 */
export const wastelandYardFiles: Readonly<Record<number, WastelandYard>> = {
  37: yard37,
  38: yard38,
  39: yard39,
  40: yard40,
  41: yard41,
  42: yard42,
  43: yard43,
};
