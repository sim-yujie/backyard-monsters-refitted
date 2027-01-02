import type { EntityManager } from "@mikro-orm/postgresql";

import { logger } from "../../utils/logger.js";
import type { FlingEvent } from "../../game-rules/combat/index.js";
import { parseStoredPlan, type AttackPlan } from "../base/autoAttack/attackPlan.js";
import { setBotBook, type StudiedAttack } from "./botBook.js";
import { PLAYER_TARGETS, type BotTarget } from "./botTargets.js";
import { DAY, REGISTRATION_DAYS } from "./rules.js";
import { tryAttack, type TrialResult } from "./botTrials.js";

/**
 * Where the bots' book comes from. Before a season, a sample of the saved
 * Repeat attacks is copied into `bym.dominion_bot_plan`, by camp only: no
 * account, name or date is read. Then each is tried in the event's battle, a
 * few a minute on the battle workers, and its result is stored. The job picks
 * up where it stopped, and ends when nothing is left to try.
 */

/** Raise it when the event's battle rules change: every attack is tried again. */
const TRIAL_RULES = 1;
/** Attacks copied for each camp kind, and for each kind of player's yard. */
const PER_CAMP = 250;
const PER_PLAYER_YARD = 300;
/** About this many saved attacks are read, however many players there are. */
const MOST_READ = 30_000;
/** An attack is forgotten after this long, so the book follows how people play now. */
const KEPT_DAYS = 120;
/** The stronger yards are tried with the armies people send to the stronger camps. */
const HARD_YARDS: readonly BotTarget[] = ["kit:3", "main"];
const HARD_CAMP_LEVEL = 35;

/** Add attacks by hand, from a file of camps and plans. The key keeps one copy of each. */
export const addAttacks = async (em: EntityManager, attacks: readonly { target: BotTarget; plan: unknown }[]): Promise<void> => {
  await em.execute(`
    INSERT INTO bym.dominion_bot_plan (target, key, plan)
    SELECT a.target, md5(a.plan::text), a.plan FROM jsonb_to_recordset(?::jsonb) AS a(target text, plan jsonb)
    ON CONFLICT DO NOTHING
  `, [JSON.stringify(attacks)]);
};

/** Copy a sample of the saved Repeat attacks, a different one for each camp kind. */
export const collectAttacks = async (em: EntityManager): Promise<void> => {
  await em.execute("DELETE FROM bym.dominion_bot_plan WHERE added_at < now() - make_interval(days => ?)", [KEPT_DAYS]);
  const [size] = await em.execute<{ rows: string | number }[]>(
    "SELECT greatest(reltuples, 0) AS rows FROM pg_class WHERE oid = 'bym.attack_plan'::regclass");
  const percent = Math.min(100, (MOST_READ / Math.max(1, Number(size?.rows ?? 0))) * 100);
  await em.execute(`
    INSERT INTO bym.dominion_bot_plan (target, key, plan)
    SELECT target, key, plan FROM (
      SELECT 'camp:' || wmid || ':' || level AS target, md5(plan::text) AS key, plan,
        row_number() OVER (PARTITION BY wmid, level ORDER BY md5(plan::text)) AS place
      FROM bym.attack_plan TABLESAMPLE SYSTEM (${percent})
      WHERE slot = 'last' AND wmid IN (1, 11, 21, 31) AND level BETWEEN 25 AND 44
    ) AS sample WHERE place <= ?
    ON CONFLICT DO NOTHING
  `, [PER_CAMP]);
};

/** Try camp attacks on outposts and main yards too, where nobody has a saved one. */
export const spreadToPlayerYards = async (em: EntityManager): Promise<void> => {
  for (const target of PLAYER_TARGETS) {
    await em.execute(`
      INSERT INTO bym.dominion_bot_plan (target, key, plan)
      SELECT ?, key, plan FROM (
        SELECT DISTINCT ON (key) key, plan FROM bym.dominion_bot_plan
        WHERE target LIKE 'camp:%' AND split_part(target, ':', 3)::integer >= ? ORDER BY key LIMIT ?
      ) AS sample
      ON CONFLICT DO NOTHING
    `, [target, HARD_YARDS.includes(target) ? HARD_CAMP_LEVEL : 0, PER_PLAYER_YARD]);
  }
};

/** Attacks of each camp kind that are also tried without their champions, for the hours when those are hurt. */
const ARMY_ONLY = 80;

const withoutChampions = (plan: AttackPlan): AttackPlan | null => {
  const events = plan.events.flatMap((event): FlingEvent[] => {
    if (event.kind === "championRetreat") return [];
    if (event.kind !== "fling" || !event.champion) return [event];
    const { champion: _champion, ...fling } = event;
    return Object.values(fling.monsters).some((count) => count > 0) ? [fling] : [];
  });
  return events.some(({ kind }) => kind === "fling") ? { ...plan, events } : null;
};

export const addArmyOnly = async (em: EntityManager): Promise<void> => {
  const rows = await em.execute<Untried[]>(`
    SELECT target, key, plan FROM (
      SELECT target, key, plan, row_number() OVER (PARTITION BY target ORDER BY key) AS place
      FROM bym.dominion_bot_plan WHERE target LIKE 'camp:%' AND plan::text LIKE '%"monsters": {"%'
    ) AS sample WHERE place <= ?
  `, [ARMY_ONLY]);
  await addAttacks(em, rows.flatMap(({ target, plan }) => {
    const read = parseStoredPlan(plan);
    const army = read && withoutChampions(read);
    return army ? [{ target, plan: army }] : [];
  }));
};

interface Untried { target: BotTarget; key: string; plan: unknown }

/** Try the next attacks nobody has tried yet. Returns how many there were, fewer than `most` once it is done. */
export const studyAttacks = async (em: EntityManager, most: number, atOnce = 1): Promise<number> => {
  const rows = await em.execute<Untried[]>(`
    SELECT target, key, plan FROM bym.dominion_bot_plan WHERE rules IS DISTINCT FROM ? ORDER BY key, target LIMIT ?
  `, [TRIAL_RULES, most]);
  const queue = [...rows];
  const work = async () => {
    for (let row = queue.pop(); row; row = queue.pop()) {
      const plan = parseStoredPlan(row.plan);
      const result = plan && await tryAttack(row.target, plan, parseInt(row.key.slice(0, 8), 16));
      await em.execute(
        "UPDATE bym.dominion_bot_plan SET rules = ?, result = ?::jsonb WHERE target = ? AND key = ?",
        [TRIAL_RULES, result && JSON.stringify(result), row.target, row.key]);
    }
  };
  await Promise.all(Array.from({ length: atOnce }, work));
  return rows.length;
};

/** Every attack that worked at all. The book itself keeps the useful ones. */
export const studiedAttacks = async (em: EntityManager): Promise<StudiedAttack[]> => {
  const rows = await em.execute<(Untried & { result: TrialResult })[]>(`
    SELECT target, key, plan, result FROM bym.dominion_bot_plan WHERE rules = ? AND (result ->> 'damage')::real >= 10
  `, [TRIAL_RULES]);
  return rows.flatMap(({ target, plan, result }) => {
    const read = parseStoredPlan(plan);
    return read ? [{ target, plan: read, result }] : [];
  });
};

let loading: Promise<void> | undefined;
/** A book that could not be read is asked for again after this long, not at every request. */
const RETRY_MS = 5 * 60_000;

/**
 * Have the book in memory before a world moves. Read once. A world never waits
 * for it in vain: without a book the bots make do with a few plain armies.
 */
export const ensureBotBook = (em: EntityManager): Promise<void> =>
  loading ??= studiedAttacks(em).then(setBotBook).catch((error: unknown) => {
    setTimeout(() => { loading = undefined; }, RETRY_MS).unref?.();
    logger.warn("Monster Dominion bots have no book of attacks: {error}", { error: String(error) });
  });

const reloadBotBook = (em: EntityManager): Promise<void> => {
  loading = undefined;
  return ensureBotBook(em);
};

/** Attacks tried at each tick of the event's clock: a few seconds of one battle worker, at low priority. */
const PER_TICK = 20;
/** While it grows, the bots get the new attacks about twice an hour. */
const TICKS_TO_RELOAD = 30;
let ticks = 0;
let collectedFor: number | undefined;
let finishedFor: number | undefined;

/** One sample a season, however often the server restarts. */
const collected = async (em: EntityManager, startsAt: number): Promise<boolean> => {
  const [row] = await em.execute<{ found: boolean }[]>(
    "SELECT EXISTS (SELECT 1 FROM bym.dominion_bot_plan WHERE added_at >= to_timestamp(?)) AS found",
    [startsAt - (REGISTRATION_DAYS + 1) * DAY]);
  return !!row?.found;
};

/** The next piece of work on the book for this season. Costs nothing once it is finished. */
export const growBotBook = async (em: EntityManager, startsAt: number): Promise<void> => {
  if (finishedFor === startsAt) return;
  if (collectedFor !== startsAt) {
    if (!await collected(em, startsAt)) {
      await em.transactional(async (tx) => {
        await collectAttacks(tx);
        await spreadToPlayerYards(tx);
        await addArmyOnly(tx);
      });
    }
    collectedFor = startsAt;
  }
  const more = await studyAttacks(em, PER_TICK) === PER_TICK;
  if (!more || ticks++ % TICKS_TO_RELOAD === 0) await reloadBotBook(em);
  if (more) return;
  finishedFor = startsAt;
};
