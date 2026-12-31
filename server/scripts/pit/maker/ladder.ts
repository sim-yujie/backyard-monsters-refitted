import { IDEAS } from "./ideas/index.js";
import type { Request } from "./tune.js";

/**
 * The floors as they were made: `make.ts --ladder 1-40` makes them again,
 * building for building. Neighbours never share an idea. `nearest`: the floor's
 * row in the table cannot be as hard (or as easy) as `plan.ts` asks with this
 * drawing.
 */
export const LADDER: readonly Request[] = [
  { floor: 1, idea: "bait/fangs" },
  { floor: 2, idea: "road/canal" },
  { floor: 3, idea: "fork/trident" },
  { floor: 4, idea: "maze/turnabout" },
  { floor: 5, idea: "thin-side/breach" },
  { floor: 6, idea: "vaults/rooms" },
  { floor: 7, idea: "camps/hourglass", nearest: true },
  { floor: 8, idea: "shield/crescent" },
  { floor: 9, idea: "bastions/star" },
  { floor: 10, idea: "keep/diamond" },
  { floor: 11, idea: "bait/horseshoe" },
  { floor: 12, idea: "road/avenue", seed: 2, nearest: true },
  { floor: 13, idea: "cross/forts", harder: -1 },
  { floor: 14, idea: "spiral/coil", nearest: true },
  { floor: 15, idea: "maze/lanes", nearest: true },
  { floor: 16, idea: "minefield/belt", seed: 2 },
  { floor: 17, idea: "decoy/false-front", seed: 2 },
  { floor: 18, idea: "keep/moat" },
  { floor: 19, idea: "camps/causeway", seed: 2, nearest: true },
  { floor: 20, idea: "cross/citadel" },
  { floor: 21, idea: "fork/comb" },
  { floor: 22, idea: "pyramid/tiers" },
  { floor: 23, idea: "camps/three" },
  { floor: 24, idea: "chain/diamonds" },
  { floor: 25, idea: "shield/two-faces" },
  { floor: 26, idea: "bastions/castle", seed: 2 },
  { floor: 27, idea: "decoy/shells" },
  { floor: 28, idea: "minefield/belt" },
  { floor: 29, idea: "long-fort/wagons" },
  { floor: 30, idea: "thin-side/breach", seed: 2 },
  { floor: 31, idea: "wings/butterfly" },
  { floor: 32, idea: "wedge/arrow", seed: 2 },
  { floor: 33, idea: "maze/switchback" },
  { floor: 34, idea: "minefield/cordon" },
  { floor: 35, idea: "shield/great-wall" },
  { floor: 36, idea: "decoy/false-front" },
  { floor: 37, idea: "vaults/honeycomb" },
  { floor: 38, idea: "terraces/steps" },
  { floor: 39, idea: "road/jaws" },
  { floor: 40, idea: "keep/round" },
];

/** What a floor gets when nothing is asked for: the ladder's own, or the next idea in turn, never a neighbour's. */
export const usualFor = (floor: number): Request => LADDER.find((one) => one.floor === floor) ?? { floor, idea: IDEAS[(floor * 5) % IDEAS.length]!.name };
