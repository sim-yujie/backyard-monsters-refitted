import type { EntityManager } from "@mikro-orm/core";
import type { EntityManager as SqlEntityManager } from "@mikro-orm/postgresql";

import { BRUKWAR_POINTS } from "../../../game-data/events/yardEvents.js";
import { visiblePhotos } from "../../profile/visiblePhoto.js";

/**
 * Brukkarg War's score, as Flash kept it (`BrukkargWarEvent.as`, beta 12,
 * owner 12 Dec 2026): 1 point per wave beaten and 1,000 per yard wrecked,
 * 5,025 at most (25 waves, 5 yards), 8,025 with the three bonus yards. Shown on the Events card, and ranked
 * for the run on the event's leaderboard ({@link brukwarBoard}), which
 * looks like the game's leaderboard (`ui/leaderboard`).
 */

/** The score for `waves` beaten and `yards` wrecked; waves past the event's own count do not score. */
export const brukwarScore = (waves: number, yards: number, totalWaves: number): number =>
  Math.max(0, Math.min(Math.floor(waves), totalWaves)) * BRUKWAR_POINTS.wave + Math.max(0, Math.floor(yards)) * BRUKWAR_POINTS.yard;

/** Players shown on the board. */
export const BRUKWAR_BOARD_SIZE = 100;

/** How long a built board is kept (seconds): a run's board is read often and changes slowly. */
export const BRUKWAR_BOARD_TTL = 60;

export interface BrukwarBoardRow {
  readonly rank: number;
  readonly userId: number;
  readonly name: string;
  /** `user.pic_square`, or null for the default avatar. */
  readonly pic: string | null;
  /** The visible photo's upload number, null for none (`visiblePhoto.ts`). */
  readonly photo?: number | null;
  readonly score: number;
  readonly waves: number;
  readonly yards: number;
}

export interface BrukwarBoard {
  readonly runId: string;
  readonly top: BrukwarBoardRow[];
  /** The asking player's row, or null with no score yet. */
  readonly you: BrukwarBoardRow | null;
  /** Players with a score this run. */
  readonly total: number;
}

interface BoardSqlRow {
  userid: number | string;
  username: string;
  pic_square: string | null;
  waves: number | string;
  yards: number | string;
  /** When the player's score last went up (unix s; for progress older than `counter_at`, when it last moved): the earlier one ranks first on a tie. */
  at: number | string | null;
}

/**
 * Every player with progress in the run: waves beaten (`event_progress.counter`)
 * and yards wrecked (`event_yard.destroyed`), banned players and bots left out.
 */
export const BOARD_SQL = `
  WITH waves AS (
    SELECT userid, counter AS waves, COALESCE(counter_at, updated_at) AS updated_at FROM bym.event_progress WHERE event_id = ?
  ), yards AS (
    SELECT userid, count(*) FILTER (WHERE destroyed) AS yards, max(updated_at) FILTER (WHERE destroyed) AS updated_at
      FROM bym.event_yard WHERE run_id = ? GROUP BY userid
  )
  SELECT u.userid, u.username, u.pic_square,
         COALESCE(w.waves, 0) AS waves, COALESCE(y.yards, 0) AS yards,
         extract(epoch FROM GREATEST(w.updated_at, y.updated_at))::bigint AS at
    FROM waves w
    FULL JOIN yards y ON y.userid = w.userid
    JOIN bym."user" u ON u.userid = COALESCE(w.userid, y.userid)
   WHERE u.banned = false
     AND NOT EXISTS (SELECT 1 FROM bym.bot b WHERE b.userid = u.userid)
`;

/** The rows ranked: score, then who got there first, then user id; nobody with 0 points. */
export const rankBoard = (rows: readonly BoardSqlRow[], totalWaves: number): BrukwarBoardRow[] =>
  rows
    .map((row) => {
      const waves = Math.min(Number(row.waves) || 0, totalWaves);
      const yards = Number(row.yards) || 0;
      const at = Number(row.at);
      return {
        userId: Number(row.userid),
        name: row.username,
        pic: row.pic_square ?? null,
        score: brukwarScore(waves, yards, totalWaves),
        waves,
        yards,
        at: Number.isFinite(at) && row.at !== null ? at : Infinity,
      };
    })
    .filter((row) => row.score > 0)
    .sort((a, b) => b.score - a.score || a.at - b.at || a.userId - b.userId)
    .map(({ at: _at, ...row }, index) => ({ rank: index + 1, ...row }));

const built = new Map<string, { at: number; rows: BrukwarBoardRow[] }>();

/** Forgets every built board (tests). */
export const clearBrukwarBoards = (): void => built.clear();

/**
 * The run's board for one player: the top {@link BRUKWAR_BOARD_SIZE} and
 * their own row. Built at most once a {@link BRUKWAR_BOARD_TTL} per run on
 * this server, so a player's new score shows within the minute.
 */
export const brukwarBoard = async (
  em: EntityManager,
  userid: number,
  runId: string,
  totalWaves: number,
  now: number
): Promise<BrukwarBoard> => {
  let board = built.get(runId);
  if (!board || now - board.at >= BRUKWAR_BOARD_TTL) {
    const rows = await (em as SqlEntityManager).execute<BoardSqlRow[]>(BOARD_SQL, [runId, runId]);
    board = { at: now, rows: rankBoard(rows, totalWaves) };
    built.set(runId, board);
  }
  const top = board.rows.slice(0, BRUKWAR_BOARD_SIZE);
  const you = board.rows.find((row) => row.userId === userid) ?? null;
  const photos = await visiblePhotos(em as SqlEntityManager, [...top.map((row) => row.userId), ...(you ? [you.userId] : [])]);
  const withPhoto = (row: BrukwarBoardRow): BrukwarBoardRow => ({ ...row, photo: photos.get(row.userId) ?? null });
  return { runId, top: top.map(withPhoto), you: you && withPhoto(you), total: board.rows.length };
};
