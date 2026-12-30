import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { bandFor, wantedFor } from "../plan.js";
import { effortOf } from "../player.js";
import { LAST_FLOOR, likeness, problemsOf, TOO_ALIKE, type PitBuilding, type PitYard } from "../yard.js";
import { build } from "./build.js";
import { DESIGNS, IDEAS, type Named } from "./ideas/index.js";

/**
 * Makes one floor: draws it, then moves `power` by halving until the player the
 * floor is made for (`../plan.ts`) needs as many attacks as it should take, and
 * checks that a player without flyers gets through too.
 * No clock and no chance outside the seed: the same request gives the same yard on every machine.
 */
export interface Request {
  readonly floor: number;
  /** `idea` or `idea/design`. */
  readonly idea: string;
  /** -2 to 2, each an eighth fewer or more attacks than the floor's usual. */
  readonly harder?: number;
  readonly seed?: number;
}

/** What went wrong, in words for whoever asked. */
export class CannotMake extends Error {}

export interface Likeness { readonly buildings: number; readonly walls: number }

const playerFile = fileURLToPath(new URL("../player-yards.local.json", import.meta.url));

/** The closest player yard, or null when their file is not on this PC. */
export const closestPlayer = (yard: PitYard): Likeness | null => {
  if (!existsSync(playerFile)) return null;
  const players = JSON.parse(readFileSync(playerFile, "utf8")) as { buildings: PitBuilding[] }[];
  return players.map((one) => likeness(yard.buildings, one.buildings)).reduce((most, now) => (Math.max(now.buildings, now.walls) > Math.max(most.buildings, most.walls) ? now : most), { buildings: 0, walls: 0 });
};

/** The design a request means; an idea alone lets the seed choose among its designs. */
export const designOf = ({ floor, idea, seed = 1 }: Request): Named => {
  const exact = DESIGNS.get(idea);
  if (exact) {
    if ((exact.design.from ?? 1) > floor) throw new CannotMake(`"${idea}" needs more than floor ${floor} has to build with; it works from floor ${exact.design.from}`);
    return exact;
  }
  const named = IDEAS.find((one) => one.name === idea);
  if (!named) throw new CannotMake(`no idea called "${idea}"; the ideas are: ${[...DESIGNS.keys()].join(", ")}`);
  const fit = named.designs.filter((one) => (one.from ?? 1) <= floor);
  if (!fit.length) throw new CannotMake(`"${idea}" needs more than floor ${floor} has to build with; it works from floor ${Math.min(...named.designs.map((one) => one.from ?? 1))}`);
  return { idea: named, design: fit[seed % fit.length]! };
};

export interface Made {
  readonly yard: PitYard;
  /** Attacks, in parts, for the player the floor is made for, and for the one without flyers. */
  readonly effort: number;
  readonly plain: number;
  readonly closest: Likeness | null;
  readonly power: number;
  readonly ground: number;
  readonly design: string;
}

/** One step of `harder`. */
const HARDER = 1.12;
const STEPS = 32;
/** The share of the drawing's guns against walkers only that stay; the others become guns that hit flyers too. */
const GROUND = [1, 0.75, 0.5, 0.25, 0] as const;

export const makeFloor = (request: Request): Made => {
  const { floor, harder = 0, seed = 1 } = request;
  if (!Number.isInteger(floor) || floor < 1 || floor > LAST_FLOOR) throw new CannotMake(`--floor must be a whole number from 1 to ${LAST_FLOOR}`);
  if (!Number.isInteger(harder) || Math.abs(harder) > 2) throw new CannotMake("--harder must be a whole number from -2 to 2");
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new CannotMake("--seed must be a whole number, 0 or more");
  const named = designOf(request);
  const name = `${named.idea.name}/${named.design.name}`;
  const at = (power: number, ground: number): PitYard => {
    const { yard, faults } = build(named, floor, seed, power, ground);
    const problems = [...faults, ...problemsOf(yard)];
    if (problems.length) throw new CannotMake(`"${name}" with seed ${seed} breaks the rules on floor ${floor}: ${problems.slice(0, 4).join("; ")}`);
    return yard;
  };
  const wanted = wantedFor(floor);
  const target = wanted.effort * HARDER ** harder;
  const plainPlayer = bandFor(floor).plain;
  const plainMost = wanted.plain * HARDER ** Math.max(0, harder);
  const why: string[] = [];
  // As drawn first; fewer guns that only hit walkers when the player without flyers would get stuck.
  for (const ground of GROUND) {
    let low = 0;
    let high = STEPS;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if (effortOf(at(middle / STEPS, ground), wanted.player, target) < target) low = middle + 1;
      else high = middle;
    }
    // That one or a step or two below it: the closest that is right for both players.
    const near = [low, low - 1, low - 2]
      .filter((step) => step >= 0)
      .map((step) => ({ power: step / STEPS, effort: effortOf(at(step / STEPS, ground), wanted.player) }))
      .sort((a, b) => Math.abs(a.effort - target) - Math.abs(b.effort - target));
    const right = near.filter(({ effort }) => effort >= target * 0.9 - 0.1 && effort <= target * 1.15 + 0.1);
    if (!right.length) why.push(`with ground guns ${ground} it takes ${near[0]!.effort} attacks, not about ${target.toFixed(1)}`);
    for (const { power, effort } of right) {
      const yard = at(power, ground);
      // Twice as many fights: getting stuck once in a while is a dead end too.
      let plain = effortOf(yard, plainPlayer, plainMost, 6);
      if (plain <= plainMost) plain = effortOf(yard, plainPlayer, undefined, 6);
      if (plain > plainMost) {
        why.push(`with ground guns ${ground} a player without flyers needs ${plain === Infinity ? "too many" : plain} attacks, at most ${plainMost.toFixed(1)}`);
        continue;
      }
      const closest = closestPlayer(yard);
      if (closest && Math.max(closest.buildings, closest.walls) > TOO_ALIKE) throw new CannotMake(`"${name}" with seed ${seed} is too close to a player's yard; try another seed`);
      return { yard, effort, plain, closest, power, ground, design: name };
    }
  }
  throw new CannotMake(`"${name}" with seed ${seed} does not fit floor ${floor}: ${why.join("; ")}; try another seed or idea`);
};
