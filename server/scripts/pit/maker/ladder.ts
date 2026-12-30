import { IDEAS } from "./ideas/index.js";
import type { Request } from "./tune.js";

/**
 * The floors as they were made: `make.ts --ladder 1-20` makes them again,
 * building for building. Neighbours never share an idea.
 */
export const LADDER: readonly Request[] = [
  { floor: 1, idea: "bait/fangs" },
  { floor: 2, idea: "road/canal" },
  { floor: 3, idea: "fork/trident" },
  { floor: 4, idea: "maze/turnabout" },
  { floor: 5, idea: "thin-side/breach" },
  { floor: 6, idea: "vaults/rooms" },
  { floor: 7, idea: "camps/hourglass" },
  { floor: 8, idea: "shield/crescent" },
  { floor: 9, idea: "bastions/star" },
  { floor: 10, idea: "keep/diamond" },
  { floor: 11, idea: "bait/horseshoe" },
  { floor: 12, idea: "road/avenue", seed: 2 },
  { floor: 13, idea: "cross/forts", harder: -1 },
  { floor: 14, idea: "spiral/coil" },
  { floor: 15, idea: "maze/lanes" },
  { floor: 16, idea: "minefield/belt", seed: 2 },
  { floor: 17, idea: "decoy/false-front", seed: 2 },
  { floor: 18, idea: "keep/moat" },
  { floor: 19, idea: "camps/causeway", seed: 2 },
  { floor: 20, idea: "cross/citadel" },
];

/** What a floor gets when nothing is asked for: the ladder's own, or the next idea in turn, never a neighbour's. */
export const usualFor = (floor: number): Request => LADDER.find((one) => one.floor === floor) ?? { floor, idea: IDEAS[(floor * 5) % IDEAS.length]!.name };
