import type { EntityManager } from "@mikro-orm/postgresql";

import { MONSTER_MADNESS_GOAL } from "../../../game-data/events/monsterMadness.js";
import { checkinKey, eventKey, utcDay, type ActivityRedis } from "../../stats/activity.js";
import { realPlayerIds, realPlayerSql } from "../../stats/realPlayers.js";
import type { Run } from "./scheduleDoc.js";
import type { LiveNumbers } from "./scheduleViews.js";

/**
 * The Events page's live numbers for each running run (events-sched, 30 Nov
 * 2026): how many real players took part today, and Monster Madness's
 * points.
 *
 * "Taking part today" is what Game activity counts (`stats/activity.ts`):
 * the players who made progress in the run since 00:00 UTC (08:00
 * Singapore), test accounts left out (`realPlayers.ts`); for a weekend boost,
 * the players who checked in. Frost raids are not counted (null).
 *
 * Monster Madness's goal is EACH PLAYER'S own (one prize each): the page
 * gets how many reached it, the best score, the total and how many scored.
 *
 * Cost: per running run, one Redis set read and one indexed lookup of its
 * members (a Monster Madness run also one indexed aggregate on
 * `event_progress_event`), cached {@link LIVE_CACHE_SECONDS} and only while
 * the owner's page asks. At 40,000 daily players a busy run's set holds
 * some 20,000 ids: about 100 ms of work a minute at most.
 */

export const LIVE_CACHE_SECONDS = 60;

export interface LiveDeps {
  readonly em: EntityManager;
  readonly redis: ActivityRedis | null;
}

const cache = new Map<string, { at: number; value: LiveNumbers }>();

/** Forget the cached numbers (tests). */
export const clearLiveCache = (): void => cache.clear();

const playersToday = async (deps: LiveDeps, run: Run, day: string): Promise<number | null> => {
  if (!deps.redis || run.event === "frostmaw") return null;
  const key = run.event === "weekend" ? checkinKey(day, run.gameId) : eventKey(day, run.gameId);
  const members = await deps.redis.smembers(key);
  if (members.length === 0) return 0;
  return (await realPlayerIds(deps.em, members.map(Number))).length;
};

const madnessNumbers = async (deps: LiveDeps, run: Run): Promise<LiveNumbers["madness"]> => {
  const goal = typeof run.numbers.goal === "number" ? run.numbers.goal : MONSTER_MADNESS_GOAL;
  const [row] = await deps.em.execute<{ players: string | number; reached: string | number; best: string | number; total: string | number }[]>(
    `SELECT count(*) AS players,
            count(*) FILTER (WHERE p.counter >= ?) AS reached,
            COALESCE(max(p.counter), 0) AS best,
            COALESCE(sum(p.counter::bigint), 0) AS total
       FROM bym.event_progress p JOIN bym."user" u ON u.userid = p.userid
      WHERE p.event_id = ? AND p.counter > 0 AND ${realPlayerSql("u")}`,
    [goal, run.gameId]
  );
  return {
    goal,
    players: Number(row?.players) || 0,
    reached: Number(row?.reached) || 0,
    best: Number(row?.best) || 0,
    total: Number(row?.total) || 0,
  };
};

/** The live numbers of each running run, by ref; a run whose numbers cannot be read gets nulls. */
export const liveNumbers = async (deps: LiveDeps, runs: readonly Run[], now: number): Promise<Map<string, LiveNumbers>> => {
  const day = utcDay(now * 1000);
  const out = new Map<string, LiveNumbers>();
  for (const run of runs) {
    if (run.cancelled || now < run.startsAt || now >= run.endsAt) continue;
    const cacheKey = `${run.ref}|${run.gameId}|${day}`;
    const hit = cache.get(cacheKey);
    if (hit && now - hit.at < LIVE_CACHE_SECONDS) {
      out.set(run.ref, hit.value);
      continue;
    }
    let value: LiveNumbers;
    try {
      value = {
        playersToday: await playersToday(deps, run, day),
        today: day,
        madness: run.event === "madness" ? await madnessNumbers(deps, run) : null,
      };
    } catch {
      value = { playersToday: null, today: day, madness: null };
    }
    cache.set(cacheKey, { at: now, value });
    out.set(run.ref, value);
  }
  return out;
};
