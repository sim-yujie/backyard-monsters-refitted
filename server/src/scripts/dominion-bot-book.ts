import { readFileSync, writeFileSync } from "node:fs";
import { MikroORM } from "@mikro-orm/postgresql";

import ormConfig from "../mikro-orm.config.js";
import { addArmyOnly, addAttacks, collectAttacks, spreadToPlayerYards, studiedAttacks, studyAttacks } from "../services/dominion/botBookStore.js";
import { campTarget, PLAYER_TARGETS, type BotTarget } from "../services/dominion/botTargets.js";

/**
 * Builds the book of attacks Monster Dominion's bots play with, all at once.
 * The server also builds it by itself in registration week, a few attacks a
 * minute. Run from the server directory:
 *
 *   bun src/scripts/dominion-bot-book.ts                 from this database's saved Repeat attacks
 *   bun src/scripts/dominion-bot-book.ts --camps <file>  from a file: {"tribe", "level", "plan"} on each line
 *   ... --armies <file>   more armies for outposts and main yards: {"tick", "events"} on each line
 *   ... --out <file>      also writes the book to a file, for `dominion-season-sim.ts`
 *
 * REPLAY_POOL_SIZE sets how many battles run at once. Ctrl+C stops after the
 * attacks in hand, and the next run goes on from there. It prints counts only,
 * never an attack. Keep the files out of the repository: they hold players' attacks.
 */

const option = (name: string): string | undefined => {
  const at = process.argv.indexOf(name);
  return at < 0 ? undefined : process.argv[at + 1];
};
const lines = <T>(file: string): T[] => readFileSync(file, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line) as T);

let stopping = false;
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => (stopping = true));

const orm = await MikroORM.init({ ...ormConfig, debug: false });
const em = orm.em.fork();
const atOnce = Number(process.env.REPLAY_POOL_SIZE) || 2;
try {
  const camps = option("--camps");
  const armies = option("--armies");
  if (camps) {
    const plans = lines<{ tribe: number; level: number; plan: unknown }>(camps);
    await addAttacks(em, plans.map(({ tribe, level, plan }) => ({ target: campTarget(tribe, level), plan })));
  } else await collectAttacks(em);
  await spreadToPlayerYards(em);
  await addArmyOnly(em);
  if (armies) {
    const plans = lines<{ tick: number; events: unknown }>(armies);
    await addAttacks(em, PLAYER_TARGETS.flatMap((target: BotTarget) => plans.map(({ tick, events }) => ({ target, plan: { v: 1, tick, events } }))));
  }
  const batch = atOnce * 25;
  for (let done = 0; !stopping;) {
    const studied = await studyAttacks(em, batch, atOnce);
    done += studied;
    console.log(`${done} attacks tried`);
    if (studied < batch) break;
  }
  const book = await studiedAttacks(em);
  const counts = new Map<string, number>();
  for (const { target } of book) counts.set(target, (counts.get(target) ?? 0) + 1);
  console.log(`${stopping ? "Stopped" : "Done"}: ${[...counts].sort().map(([target, count]) => `${target} ${count}`).join(", ")}`);
  const out = option("--out");
  if (out) writeFileSync(out, JSON.stringify(book));
} finally {
  await orm.close();
}
process.exit(0);
