import type { EntityManager } from "@mikro-orm/postgresql";

import { BRUKWAR_POINTS, BRUKWAR_WAVES_PER_YARD } from "../../../game-data/events/yardEvents.js";
import { eventYardOrder } from "../../../game-data/tribes/events/index.js";
import type { WinnerRanking } from "../../../game-data/winnerTitles.js";

/**
 * Who came first in an ended event run, for its winner titles
 * (`game-data/winnerTitles.ts`). Higher score first; a tie goes to whoever
 * got there first (owner, 22 Dec 2026).
 *
 * WHEN A SCORE WAS REACHED. `event_progress.counter_at` says it since the
 * migration `20270116_CreateEventWinners.ts`. Older rows have only
 * `updated_at`, which a claim or a lost wave also moves, so:
 *
 * - a wave's prize is logged when the wave is beaten (`event_coin_log`,
 *   `wave:<run>:<wave>`): that is the moment, exactly;
 * - otherwise `updated_at` is the moment unless something else may have moved
 *   it: a claim (its coins are logged in the same transaction, so with the
 *   same time), a lost wave, or anything after the event's end. Then it only
 *   says "by then at the latest" and the row is not {@link Standing.exact}.
 *
 * A tie is still settled by that time, the best there is; the places it
 * decides are marked not proven ({@link rankStandings}).
 *
 * Banned players and bots are left out, as on every leaderboard
 * (`empireBoard.ts`, `brukwarScore.ts`); staff and test accounts stay in, as
 * they do there. Deleted accounts have no rows.
 *
 * COST: one query per run, once ever: the run's rows by index
 * (`event_progress_event`), then index lookups for the first few (and anyone
 * tied with the last of them).
 */

/** One player's result in a run. */
export interface Standing {
  readonly userid: number;
  readonly score: number;
  /** When the score was reached (unix s, with fractions); an upper bound when not {@link exact}. */
  readonly reachedAt: number;
  readonly exact: boolean;
}

export interface Place extends Standing {
  readonly place: number;
  /** The place does not rest on a tie the data cannot decide. */
  readonly proven: boolean;
}

/** `first` was certainly there before `second`: the later time must be a real one. */
const surelyBefore = (first: Standing, second: Standing): boolean => second.exact && first.reachedAt < second.reachedAt;

/** The best `places` of `standings`; nobody without a score. */
export const rankStandings = (standings: readonly Standing[], places: number): Place[] => {
  const ranked = standings
    .filter((one) => one.score > 0)
    .sort((a, b) => b.score - a.score || a.reachedAt - b.reachedAt || a.userid - b.userid);
  return ranked.slice(0, places).map((one, index) => ({
    ...one,
    place: index + 1,
    proven: ranked.every((other, at) => at === index || other.score !== one.score || (at < index ? surelyBefore(other, one) : surelyBefore(one, other))),
  }));
};

/** The run to rank. */
export interface RankedRun {
  readonly id: string;
  readonly startsAt: number;
  readonly endsAt: number;
  /** Frostmaw: a later run has begun, which wipes the throne clears of whoever plays it. */
  readonly superseded: boolean;
}

/** A player who may win, on `bym."user" u`: the leaderboards' rule. */
const ELIGIBLE = `u.banned = false AND NOT EXISTS (SELECT 1 FROM bym.bot b WHERE b.userid = u.userid)`;

const epoch = (column: string): string => `extract(epoch FROM ${column})::float8`;

/** What the data says about when a counter was reached; see the file's head. */
export interface CounterRow {
  readonly userid: number;
  readonly score: number;
  readonly counterAt: number | null;
  readonly updatedAt: number;
  /** When the last wave's prize was paid; null without one. */
  readonly waveAt: number | null;
  /** Claims this row holds: calendar days or ladder tiers. */
  readonly claims: boolean;
  /** Claims were being logged by the row's last change (an earlier or equal log row of theirs). */
  readonly claimsLogged: boolean;
  /** A claim was logged at the very moment the row last changed. */
  readonly claimedLast: boolean;
  /** The row counts lost waves or paid yards, which move `updated_at` too. */
  readonly otherMoves: boolean;
}

/** When the row's counter was reached, and whether that is certain. */
export const counterReached = (row: CounterRow, endsAt: number): Pick<Standing, "reachedAt" | "exact"> => {
  if (row.counterAt !== null) return { reachedAt: row.counterAt, exact: true };
  if (row.waveAt !== null) return { reachedAt: row.waveAt, exact: true };
  const onlyCounted = !row.otherMoves && (!row.claims || (row.claimsLogged && !row.claimedLast));
  return { reachedAt: row.updatedAt, exact: onlyCounted && row.updatedAt < endsAt };
};

interface CounterSqlRow {
  userid: number | string;
  score: number | string;
  counter_at: number | null;
  updated_at: number;
  wave_at: number | null;
  claims: boolean;
  claims_logged: boolean;
  claimed_last: boolean;
  other_moves: boolean;
  yard_at?: number | null;
}

/** The columns {@link CounterRow} needs, from a chosen few progress rows `t` (`params`: the run's id). */
const COUNTER_FACTS = `
  ${epoch("t.counter_at")} AS counter_at, ${epoch("t.updated_at")} AS updated_at,
  (SELECT ${epoch("l.created_at")} FROM bym.event_coin_log l
    WHERE l.userid = t.userid AND l.award_key = 'wave:' || ?::text || ':' || t.counter) AS wave_at,
  (t.calendar_days > 0 OR jsonb_array_length(t.claimed_tiers) > 0) AS claims,
  EXISTS (SELECT 1 FROM bym.event_coin_log l
           WHERE l.userid = t.userid AND l.created_at <= t.updated_at AND l.reason IN ('calendar', 'ladder')) AS claims_logged,
  EXISTS (SELECT 1 FROM bym.event_coin_log l
           WHERE l.userid = t.userid AND l.created_at = t.updated_at AND l.reason IN ('calendar', 'ladder')) AS claimed_last,
  (jsonb_exists(t.data, 'lost') OR jsonb_exists(t.data, 'yardPrizes')) AS other_moves`;

const factsOf = (row: CounterSqlRow): CounterRow => ({
  userid: Number(row.userid),
  score: Number(row.score),
  counterAt: row.counter_at === null ? null : Number(row.counter_at),
  updatedAt: Number(row.updated_at),
  waveAt: row.wave_at === null ? null : Number(row.wave_at),
  claims: row.claims,
  claimsLogged: row.claims_logged,
  claimedLast: row.claimed_last,
  otherMoves: row.other_moves,
});

const counterStandings = async (em: EntityManager, run: RankedRun, places: number): Promise<Standing[]> => {
  const rows = await em.execute<CounterSqlRow[]>(
    `WITH t AS (
       SELECT p.* FROM bym.event_progress p JOIN bym."user" u ON u.userid = p.userid
        WHERE p.event_id = ? AND p.counter > 0 AND ${ELIGIBLE}
        ORDER BY p.counter DESC FETCH FIRST ${places} ROWS WITH TIES
     )
     SELECT t.userid, t.counter AS score, ${COUNTER_FACTS} FROM t`,
    [run.id, run.id],
  );
  return rows.map((row) => {
    const facts = factsOf(row);
    return { userid: facts.userid, score: facts.score, ...counterReached(facts, run.endsAt) };
  });
};

/** Brukkarg War: 1 a wave and 1,000 a yard, reached when the later of the last wave and the last yard fell. */
const brukwarStandings = async (em: EntityManager, run: RankedRun, places: number): Promise<Standing[]> => {
  const totalWaves = BRUKWAR_WAVES_PER_YARD * eventYardOrder("brukwar").length;
  const rows = await em.execute<CounterSqlRow[]>(
    `WITH yards AS (
       SELECT userid, count(*) AS yards, max(updated_at) AS yard_at
         FROM bym.event_yard WHERE run_id = ? AND destroyed GROUP BY userid
     ), t AS (
       SELECT p.*, y.yard_at,
              LEAST(p.counter, ?::int) * ${BRUKWAR_POINTS.wave} + COALESCE(y.yards, 0) * ${BRUKWAR_POINTS.yard} AS score
         FROM bym.event_progress p JOIN bym."user" u ON u.userid = p.userid LEFT JOIN yards y ON y.userid = p.userid
        WHERE p.event_id = ? AND ${ELIGIBLE}
        ORDER BY score DESC FETCH FIRST ${places} ROWS WITH TIES
     )
     SELECT t.userid, t.score, ${epoch("t.yard_at")} AS yard_at, ${COUNTER_FACTS} FROM t`,
    [run.id, totalWaves, run.id, run.id],
  );
  return rows.map((row) => {
    const facts = factsOf(row);
    const waves = counterReached(facts, run.endsAt);
    const yardAt = Number(row.yard_at ?? 0);
    // A yard's row never changes once it has fallen; a wave time that is only an upper bound but earlier does not matter.
    const reached = yardAt >= waves.reachedAt ? { reachedAt: yardAt, exact: true } : waves;
    return { userid: facts.userid, score: facts.score, ...reached };
  });
};

/** Frostmaw: everyone who cleared the throne scores the same, so the earliest are first. */
const throneStandings = async (em: EntityManager, run: RankedRun): Promise<Standing[]> => {
  const rows = await em.execute<{ userid: number | string; at: number }[]>(
    `SELECT w.userid, ${epoch("w.throne_cleared_at")} AS at
       FROM bym.frostmaw_wasteland w JOIN bym."user" u ON u.userid = w.userid
      WHERE w.run_start = to_timestamp(?) AND w.throne_cleared_at IS NOT NULL AND ${ELIGIBLE}`,
    [run.startsAt],
  );
  return rows.map((row) => ({ userid: Number(row.userid), score: 1, reachedAt: Number(row.at), exact: !run.superseded }));
};

/** The run's best `places` players, each with their place. */
export const readPlaces = async (em: EntityManager, run: RankedRun, ranking: WinnerRanking, places: number): Promise<Place[]> => {
  const standings =
    ranking === "brukwar"
      ? await brukwarStandings(em, run, places)
      : ranking === "throne"
        ? await throneStandings(em, run)
        : await counterStandings(em, run, places);
  const ranked = rankStandings(standings, places);
  // A wiped clear may have been earlier than any still there.
  return ranking === "throne" && run.superseded ? ranked.map((one) => ({ ...one, proven: false })) : ranked;
};
