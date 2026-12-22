import type { EntityManager } from "@mikro-orm/postgresql";

import { winnerTitleById } from "../../../game-data/winnerTitles.js";

/**
 * The winners of settled event runs: `bym.event_settled` and
 * `bym.event_winner` (migration `20270116_CreateEventWinners.ts`). Written
 * once per run by {@link recordWinners} and never changed.
 */

/** A run whose places are final. */
export interface SettledRun {
  /** The run's own id (`halloween-2026`, `wmi1-<start>`); at most 64 characters. */
  readonly id: string;
  readonly titleId: string;
  /** The words after the place, "Halloween 2026"; at most 48 characters. */
  readonly label: string;
  /** When it ended (unix s): the newer of two equal places shows. */
  readonly endedAt: number;
}

export interface Winner {
  readonly userid: number;
  readonly place: number;
  readonly score: number;
  /** When the score was reached (unix s), or null when not known. */
  readonly reachedAt: number | null;
  /** See `standings.ts`: false when the data could not decide a tie. */
  readonly proven: boolean;
}

/** A player's win of a title, as shown under it. */
export interface TitleWin {
  readonly place: number;
  /** "Halloween 2026". */
  readonly event: string;
}

/**
 * Stores a run's winners, once: the first call decides. A second one, later
 * or at the same moment on another server, waits for the first to commit,
 * changes nothing and returns null. `read` runs only for the call that
 * decides, inside its transaction.
 */
export const recordWinners = async (
  em: EntityManager,
  run: SettledRun,
  read: (tx: EntityManager) => Promise<readonly Winner[]>,
): Promise<readonly Winner[] | null> =>
  em.transactional(async (tx) => {
    const claimed = await tx.execute<{ run_id: string }[]>(
      `INSERT INTO bym.event_settled (run_id, title_id, ended_at) VALUES (?, ?, to_timestamp(?))
       ON CONFLICT (run_id) DO NOTHING RETURNING run_id`,
      [run.id, run.titleId, run.endedAt],
    );
    if (claimed.length === 0) return null;
    const winners = await read(tx);
    for (const winner of winners) {
      await tx.execute(
        `INSERT INTO bym.event_winner (run_id, place, userid, title_id, label, score, reached_at, proven, ended_at)
         VALUES (?, ?, ?, ?, ?, ?, to_timestamp(?::float8), ?, to_timestamp(?))`,
        [run.id, winner.place, winner.userid, run.titleId, run.label, winner.score, winner.reachedAt, winner.proven, run.endedAt],
      );
    }
    return winners;
  });

/** The ids of every settled run. */
export const settledRunIds = async (em: EntityManager): Promise<string[]> =>
  (await em.execute<{ run_id: string }[]>(`SELECT run_id FROM bym.event_settled`)).map((row) => row.run_id);

/** A title won more than once shows the best place, the newest of equal ones. */
const BEST_FIRST = `w.place, w.ended_at DESC`;

/**
 * The win to show under the title `titleColumn` names, as JSON, for a query
 * that already reads the player: one lookup by the player's index.
 */
export const shownWinSql = (useridColumn: string, titleColumn: string): string =>
  `(SELECT json_build_object('place', w.place, 'event', w.label) FROM bym.event_winner w
     WHERE w.userid = ${useridColumn} AND w.title_id = ${titleColumn} ORDER BY ${BEST_FIRST} LIMIT 1)`;

/** The winner titles `userid` holds: id to the win shown under it and when that event ended (unix s). */
export const winsOf = async (em: EntityManager, userid: number): Promise<Map<string, TitleWin & { readonly endedAt: number }>> => {
  const rows = await em.execute<{ title_id: string; place: number; label: string; ended_at: Date | string }[]>(
    `SELECT DISTINCT ON (w.title_id) w.title_id, w.place, w.label, w.ended_at
       FROM bym.event_winner w WHERE w.userid = ? ORDER BY w.title_id, ${BEST_FIRST}`,
    [userid],
  );
  return new Map(
    rows
      .filter((row) => winnerTitleById(row.title_id))
      .map((row) => [
        row.title_id,
        { place: Number(row.place), event: row.label, endedAt: Math.floor(new Date(row.ended_at).getTime() / 1000) },
      ]),
  );
};
