import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { bandFor, wantedFor } from "../plan.js";
import { effortOf } from "../player.js";
import { hallFor, LAST_FLOOR } from "../table.js";
import { levelCap, likeness, problemsOf, TOO_ALIKE, WALL, type PitBuilding, type PitYard } from "../yard.js";
import { build, type Knobs } from "./build.js";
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
  /** Take the nearest yard when the floor's row in the table cannot be as hard as it should: the owner decides whether the row changes. */
  readonly nearest?: true;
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
  /** What the effort should have been. */
  readonly target: number;
  readonly closest: Likeness | null;
  readonly knobs: Knobs;
  readonly design: string;
}

/** One step of `harder`. */
const HARDER = 1.12;
const STEPS = 32;
/** The mixes of towers to try: about a player's first, then as many against flyers as the shares allow. */
const MIXES: readonly Pick<Knobs, "antiAir">[] = [{}, { antiAir: true }];

const same = (one: PitYard, other: PitYard): boolean => JSON.stringify(one.buildings) === JSON.stringify(other.buildings);

/**
 * The steps to try. More guns do not always make a floor harder, so halving can
 * miss: when nothing beside its answer is right, the best six of every other step follow.
 */
function* stepsFrom(low: number, off: (step: number) => number): Generator<number> {
  const first = [low, low - 1, low + 1, low - 2].filter((step) => step >= 0 && step <= STEPS);
  yield* first;
  const rest = Array.from({ length: STEPS / 2 + 1 }, (_, i) => i * 2).filter((step) => !first.includes(step));
  yield* rest.map((step) => ({ step, by: Math.abs(off(step)) })).sort((a, b) => a.by - b.by || a.step - b.step).slice(0, 6).map(({ step }) => step);
}

/** `say` hears every yard it tries: a floor can take half an hour. */
export const makeFloor = (request: Request, say: (what: string) => void = () => {}): Made => {
  const { floor, harder = 0, seed = 1 } = request;
  if (!Number.isInteger(floor) || floor < 1 || floor > LAST_FLOOR) throw new CannotMake(`--floor must be a whole number from 1 to ${LAST_FLOOR}`);
  if (!Number.isInteger(harder) || Math.abs(harder) > 2) throw new CannotMake("--harder must be a whole number from -2 to 2");
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new CannotMake("--seed must be a whole number, 0 or more");
  const named = designOf(request);
  const name = `${named.idea.name}/${named.design.name}`;
  const at = (knobs: Knobs): PitYard => {
    const { yard, faults } = build(named, floor, seed, knobs);
    const problems = [...faults, ...problemsOf(yard)];
    if (problems.length) throw new CannotMake(`"${name}" with seed ${seed} breaks the rules on floor ${floor}: ${problems.slice(0, 4).join("; ")}`);
    return yard;
  };
  const wanted = wantedFor(floor);
  const target = wanted.effort * HARDER ** harder;
  const plainPlayer = bandFor(floor).plain;
  const plainMost = wanted.plain * HARDER ** Math.max(0, harder);
  const why: string[] = [];
  let nearest: Made | null = null;
  const finish = (made: Made): Made => {
    if (made.closest && Math.max(made.closest.buildings, made.closest.walls) > TOO_ALIKE) throw new CannotMake(`"${name}" with seed ${seed} is too close to a player's yard; try another seed`);
    return made;
  };
  const cap = levelCap(WALL, hallFor(floor));
  for (const mix of MIXES) {
    const called = mix.antiAir ? "more against flyers" : "a player's mix";
    const about = (step: number) => {
      const effort = effortOf(at({ ...mix, power: step / STEPS }), wanted.player, target, 1);
      say(`${called}, power ${step}/${STEPS}: about ${effort}, wanted ${target.toFixed(2)}`);
      return effort;
    };
    let low = 0;
    let high = STEPS;
    // One fight a step here; the steps round the answer get three. All its guns first: when that is far too weak, no step will do.
    if (about(STEPS) < target * 0.65 - 0.1) low = STEPS;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if (about(middle) < target) low = middle + 1;
      else high = middle;
    }
    // That one, then the steps beside it, then the rest: the first that is right for both players.
    let best = -1;
    for (const step of stepsFrom(low, (one) => about(one) - target)) {
      // With few towers both mixes can be the same yard: that one has failed already.
      if (mix.antiAir && same(at({ power: step / STEPS }), at({ ...mix, power: step / STEPS }))) continue;
      // Weaker walls until the player without flyers gets through; the other one hardly notices.
      for (let walls = cap; walls >= 1; walls--) {
        const knobs = { ...mix, power: step / STEPS, walls };
        const yard = at(knobs);
        const effort = effortOf(yard, wanted.player);
        if (Math.abs(effort - target) < Math.abs(best - target)) best = effort;
        const right = effort >= target * 0.9 - 0.1 && effort <= target * 1.15 + 0.1;
        if (!right && !(request.nearest && Math.abs(effort - target) < Math.abs((nearest?.effort ?? Infinity) - target))) break;
        // One fight first, then six: getting stuck once in a while is a dead end too.
        let plain = effortOf(yard, plainPlayer, plainMost, 1);
        if (plain <= plainMost) plain = effortOf(yard, plainPlayer, undefined, 6);
        say(`${called}, power ${step}/${STEPS}, walls ${walls}: ${effort}, without flyers ${plain}`);
        if (plain > plainMost) continue;
        const made: Made = { yard, effort, plain, target, closest: closestPlayer(yard), knobs, design: name };
        if (right) return finish(made);
        nearest = made;
        break;
      }
      // All its guns are too few: fewer will not do either.
      if (low === STEPS && best < target * 0.8 - 0.1) break;
    }
    why.push(`with ${called} the closest is ${best} attacks, not about ${target.toFixed(1)}, or the player without flyers gets stuck`);
  }
  if (nearest) return finish(nearest);
  throw new CannotMake(`"${name}" with seed ${seed} does not fit floor ${floor}: ${why.join("; ")}; try another seed or idea`);
};
