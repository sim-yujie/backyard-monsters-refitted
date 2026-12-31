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
  { floor: 7, idea: "cross/forts" },
  { floor: 8, idea: "shield/crescent", seed: 2 },
  { floor: 9, idea: "bastions/star" },
  { floor: 10, idea: "spiral/coil" },
  { floor: 11, idea: "bait/horseshoe" },
  { floor: 12, idea: "keep/moat" },
  { floor: 13, idea: "cross/forts" },
  { floor: 14, idea: "thin-side/breach" },
  { floor: 15, idea: "minefield/belt", seed: 3 },
  { floor: 16, idea: "maze/lanes", seed: 2 },
  { floor: 17, idea: "spiral/coil" },
  { floor: 18, idea: "keep/moat" },
  { floor: 19, idea: "decoy/shells", seed: 3 },
  { floor: 20, idea: "palace/throne", seed: 3 },
  { floor: 21, idea: "fork/comb" },
  { floor: 22, idea: "pyramid/tiers" },
  { floor: 23, idea: "wedge/arrow" },
  { floor: 24, idea: "chain/diamonds", seed: 2 },
  { floor: 25, idea: "keep/moat", seed: 2 },
  { floor: 26, idea: "palace/throne", seed: 5 },
  { floor: 27, idea: "decoy/shells", seed: 3 },
  { floor: 28, idea: "minefield/belt" },
  { floor: 29, idea: "long-fort/wagons" },
  { floor: 30, idea: "thin-side/breach", seed: 6 },
  { floor: 31, idea: "wings/butterfly", seed: 2 },
  { floor: 32, idea: "wedge/arrow", seed: 5 },
  { floor: 33, idea: "maze/switchback", seed: 2 },
  { floor: 34, idea: "minefield/cordon", seed: 5 },
  { floor: 35, idea: "palace/throne" },
  { floor: 36, idea: "keep/moat", seed: 4 },
  { floor: 37, idea: "fork/trident" },
  { floor: 38, idea: "terraces/steps" },
  { floor: 39, idea: "minefield/cordon", seed: 13 },
  { floor: 40, idea: "gatehouse/carpet" },
];

/** What a floor gets when nothing is asked for: the ladder's own, or the next idea in turn, never a neighbour's. */
export const usualFor = (floor: number): Request => LADDER.find((one) => one.floor === floor) ?? { floor, idea: IDEAS[(floor * 5) % IDEAS.length]!.name };
