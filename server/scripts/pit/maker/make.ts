import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { bandFor, wantedFor } from "../plan.js";
import { savedIdea, writeGameFile } from "./gameFile.js";
import { DESIGNS } from "./ideas/index.js";
import { LADDER, usualFor } from "./ladder.js";
import { CannotMake, makeFloor, type Request } from "./tune.js";

/**
 * Makes pit floors.
 *
 *   bun scripts/pit/maker/make.ts --ideas
 *   bun scripts/pit/maker/make.ts --floor 23 [--idea maze] [--harder 1] [--seed 2] --out <file.json>
 *   … --nearest         takes the nearest yard when the table's row cannot be as hard as the floor should be
 *   … --magma           Magma Towers for Sharpshooters from the start, easier on a player without flyers
 *   … --save            puts it in the game's files too (`gauntlet/yard-NN.ts`)
 *   bun scripts/pit/maker/make.ts --ladder 1-5 --out <folder> [--save]     the saved floors again
 */
const USAGE = "use --ideas, or --floor <n> [--idea <name>] [--harder <-2..2>] [--seed <n>] --out <file.json> [--nearest] [--magma] [--save], or --ladder <from-to> --out <folder> [--save]";

const whole = (name: string, value: string): number => {
  if (!/^-?\d+$/.test(value)) throw new CannotMake(`${name} must be a whole number, not "${value}"`);
  return Number(value);
};

const makeOne = (request: Request, out: string, save: boolean): void => {
  const { yard, effort, plain, target, closest, knobs, design } = makeFloor(request, (what) => console.error(`  floor ${request.floor}: ${what}`));
  mkdirSync(dirname(resolve(out)), { recursive: true });
  // One building a line, so a change reads well.
  const { buildings, ...head } = yard;
  writeFileSync(out, `${JSON.stringify(head, null, 2).slice(0, -2)},\n  "buildings": [\n${buildings.map((one) => `    ${JSON.stringify(one)}`).join(",\n")}\n  ]\n}\n`);
  const count = (test: (t: number) => boolean) => buildings.filter(([t]) => test(t)).length;
  const like = closest ? `${Math.round(Math.max(closest.buildings, closest.walls) * 100)}% like the closest player yard` : "NOT compared with players' yards (their file is not on this PC)";
  console.log(
    `floor ${yard.floor} | ${design} | seed ${yard.seed} | hall ${yard.hall} | ${buildings.length} buildings | ${count((t) => [21, 129, 130, 132].includes(t))} towers | ${count((t) => t === 17)} walls | ${count((t) => t === 24)} traps | ` +
      `${count((t) => t === 128)} Compounds | ${Object.entries(yard.monsters).map(([id, n]) => `${n} ${id}`).join(" ")} | knobs ${JSON.stringify(knobs)} | ` +
      `attacks: ${effort} (wanted ${target.toFixed(2)}) for ${wantedFor(yard.floor).player.name}, ${plain} for ${bandFor(yard.floor).plain.name} | ${like}`,
  );
  if (!save) return;
  const idea = design.split("/")[0];
  for (const next of [yard.floor - 1, yard.floor + 1]) if (savedIdea(next) === idea) throw new CannotMake(`not saved: floor ${next} already has the idea "${idea}", and neighbours never share one`);
  console.log(`  in the game: ${writeGameFile(yard, design)}`);
};

const main = (args: string[]): void => {
  const given = new Map<string, string>();
  const flags = new Set<string>();
  for (let i = 0; i < args.length; i++) {
    const name = args[i]!;
    if (["--ideas", "--save", "--nearest", "--magma"].includes(name)) flags.add(name);
    else if (["--floor", "--idea", "--harder", "--seed", "--out", "--ladder"].includes(name)) {
      const value = args[++i];
      if (value === undefined || value.startsWith("--")) throw new CannotMake(`${name} needs a value; ${USAGE}`);
      given.set(name, value);
    } else throw new CannotMake(`unknown argument "${name}"; ${USAGE}`);
  }
  if (flags.has("--ideas")) {
    for (const [name, { idea, design }] of DESIGNS) console.log(`${name.padEnd(20)} ${design.idea}${design.from ? ` (from floor ${design.from})` : ""}  [${idea.says}]`);
    return;
  }
  const out = given.get("--out");
  if (!out) throw new CannotMake(`--out is missing; ${USAGE}`);
  const ladder = given.get("--ladder");
  if (ladder) {
    const [from, to = from] = ladder.split("-").map((one) => whole("--ladder", one));
    for (const request of LADDER) {
      if (request.floor < from! || request.floor > to!) continue;
      try {
        makeOne(flags.has("--nearest") ? { ...request, nearest: true } : request, `${out}/floor-${String(request.floor).padStart(2, "0")}.json`, flags.has("--save"));
      } catch (error) {
        if (!(error instanceof CannotMake)) throw error;
        console.error(error.message);
        process.exitCode = 1;
      }
    }
    return;
  }
  if (!given.has("--floor")) throw new CannotMake(`--floor is missing; ${USAGE}`);
  const usual = usualFor(whole("--floor", given.get("--floor")!));
  const idea = given.get("--idea");
  const number = (name: string) => (given.has(name) ? whole(name, given.get(name)!) : undefined);
  makeOne({ floor: usual.floor, idea: idea ?? usual.idea, harder: number("--harder") ?? (idea ? 0 : usual.harder), seed: number("--seed") ?? (idea ? 1 : usual.seed), ...((flags.has("--nearest") || (!idea && usual.nearest)) && { nearest: true as const }), ...((flags.has("--magma") || (!idea && usual.magma)) && { magma: true as const }) }, out, flags.has("--save"));
};

try {
  main(process.argv.slice(2));
} catch (error) {
  if (!(error instanceof CannotMake)) throw error;
  console.error(error.message);
  process.exitCode = 1;
}
