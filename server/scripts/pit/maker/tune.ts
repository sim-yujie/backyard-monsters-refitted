import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { attacksFor, fallsTo, fightFloor, strengthFor, type FightReport } from "../fight.js";
import { LAST_FLOOR, likeness, problemsOf, TOO_ALIKE, type PitBuilding, type PitYard } from "../yard.js";
import { build } from "./build.js";
import { DESIGNS, IDEAS, type Named } from "./ideas/index.js";

/**
 * Makes one floor: draws it, then moves `power` by halving until the yard is as
 * strong as the floor should be, and checks the result with whole test battles.
 * No clock and no chance outside the seed: the same request gives the same yard on every machine.
 */
export interface Request {
  readonly floor: number;
  /** `idea` or `idea/design`. */
  readonly idea: string;
  /** -2 to 2, each about 7% weaker or stronger than the floor's usual. */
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
  readonly report: FightReport;
  readonly closest: Likeness | null;
  readonly power: number;
  readonly design: string;
}

export const makeFloor = (request: Request): Made => {
  const { floor, harder = 0, seed = 1 } = request;
  if (!Number.isInteger(floor) || floor < 1 || floor > LAST_FLOOR) throw new CannotMake(`--floor must be a whole number from 1 to ${LAST_FLOOR}`);
  if (!Number.isInteger(harder) || Math.abs(harder) > 2) throw new CannotMake("--harder must be a whole number from -2 to 2");
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new CannotMake("--seed must be a whole number, 0 or more");
  const named = designOf(request);
  const name = `${named.idea.name}/${named.design.name}`;
  const at = (power: number): PitYard => {
    const { yard, faults } = build(named, floor, seed, power);
    const problems = [...faults, ...problemsOf(yard)];
    if (problems.length) throw new CannotMake(`"${name}" with seed ${seed} breaks the rules on floor ${floor}: ${problems.slice(0, 4).join("; ")}`);
    return yard;
  };
  const target = Math.round(strengthFor(floor) * 1.07 ** harder);
  // The least power that holds against the floor's strength, in steps of 1/64.
  let low = 0;
  let high = 64;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (fallsTo(at(middle / 64), target)) low = middle + 1;
    else high = middle;
  }
  const power = low / 64;
  const yard = at(power);
  if (low === 64 && fallsTo(yard, Math.round(target * 0.9))) throw new CannotMake(`"${name}" with seed ${seed} cannot be made strong enough for floor ${floor}; try another seed or idea`);
  if (low === 0 && !fallsTo(yard, Math.round(target * 1.1))) throw new CannotMake(`"${name}" with seed ${seed} is too strong for floor ${floor} at its weakest; try another seed or idea`);
  const report = fightFloor(yard);
  const { least, most } = attacksFor(floor);
  if (report.attacks === null || report.attacks < least || report.attacks > most)
    throw new CannotMake(`"${name}" with seed ${seed} takes the test attacker ${report.attacks ?? "more than 6"} attacks, floor ${floor} should take ${least} to ${most}; try another seed`);
  const closest = closestPlayer(yard);
  if (closest && Math.max(closest.buildings, closest.walls) > TOO_ALIKE) throw new CannotMake(`"${name}" with seed ${seed} is too close to a player's yard; try another seed`);
  return { yard, report, closest, power, design: name };
};
