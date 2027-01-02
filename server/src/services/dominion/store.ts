import type { EntityManager } from "@mikro-orm/postgresql";

import { ensureBotBook } from "./botBookStore.js";
import { play } from "./play.js";
import type { PracticeAction, PracticeView } from "./practiceTypes.js";
import { newWorld, PracticeRefusal, type World } from "./world.js";
import { packWorld, unpackWorld } from "./worldSave.js";

/** The namespace for practice locks, independent of ordinary yard transactions. */
const DOMINION_PRACTICE_LOCK = 0x444f4d50;

const reads = new Set<PracticeAction["kind"]>(["open", "setup", "refresh", "scout", "repeat-plan", "smart-move"]);

/** When opponents come back for the outcome of an attack. Changes as soon as one has. */
const returnsOf = (w: World): string => w.seats.map(({ errand }) => errand?.at ?? "").join();

/**
 * Load and advance only this account's local practice world. The lock covers
 * the first open, when there is no row yet to lock, and every later action so
 * a stale or repeated request cannot spend resources twice.
 */
export const playPractice = async (
  em: EntityManager,
  userid: number,
  now: number,
  revision: number,
  action: PracticeAction,
): Promise<PracticeView> => ensureBotBook(em).then(() => em.transactional(async (tx) => {
  await tx.execute("SELECT pg_advisory_xact_lock(?::integer, ?::integer)", [DOMINION_PRACTICE_LOCK, userid]);
  const [stored] = await tx.execute<{ world: World }[]>(
    "SELECT world FROM bym.dominion_practice WHERE userid = ?", [userid],
  );
  const mutation = !reads.has(action.kind);
  if (!stored && action.kind !== "open" && action.kind !== "setup") throw new PracticeRefusal("Open practice before taking an action.");
  if (stored && mutation && action.kind !== "attack-progress" && revision !== stored.world.revision) {
    throw new PracticeRefusal("Practice changed since this tab last updated. Refresh before trying again.");
  }

  const previous = stored ? JSON.stringify(stored.world) : undefined;
  const previousRevision = stored?.world.revision ?? 0;
  const world = !stored || action.kind === "reset" ? newWorld(now) : unpackWorld(stored.world);
  if ((!stored && action.kind === "setup") || (action.kind === "reset" && action.prepare)) world.preparing = true;
  const { turn, log: [latest] } = world;
  const returns = returnsOf(world);
  const view = await play(world, action, now);
  // Production and recovery naturally advance on reads. A simulated opponent
  // taking a turn also changes the state a player may be about to act on.
  const opponentActed = turn !== world.turn || latest !== world.log[0] || returns !== returnsOf(world);
  world.revision = previousRevision + Number(mutation || opponentActed);

  const state = JSON.stringify(packWorld(world));
  if (state !== previous) {
    await tx.execute(`
      INSERT INTO bym.dominion_practice (userid, world) VALUES (?, ?::jsonb)
      ON CONFLICT (userid) DO UPDATE SET world = EXCLUDED.world
    `, [userid, state]);
  }
  return { ...view, revision: world.revision };
}));
