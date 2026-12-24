import { get } from "./http";
import type { ApiEnvelope } from "./types";

/**
 * Brukkarg War's leaderboard (beta 12, server `services/events/yards/brukwarScore.ts`):
 * the run's players by score, 1 point per wave won and 1,000 per Brukkarg
 * yard wrecked (Flash's, 5,025 at most; 8,025 with the bonus yards).
 *
 *   GET /api/:apiVersion/bm/events/brukwar/board → { now, board: BrukwarBoard | null }
 */

export interface BrukwarBoardRow {
  readonly rank: number;
  readonly userId: number;
  readonly name: string;
  readonly pic: string | null;
  readonly photo?: number | null;
  readonly score: number;
  readonly waves: number;
  readonly yards: number;
}

export interface BrukwarBoard {
  readonly runId: string;
  /** The top 100, first place first. */
  readonly top: readonly BrukwarBoardRow[];
  /** The player's own row; null with no score yet. */
  readonly you: BrukwarBoardRow | null;
  /** Players with a score this run. */
  readonly total: number;
  readonly endsAt: number;
  /** Whether the run is still on (an ended run's board stays readable). */
  readonly live: boolean;
}

/** The board of the run on now, or the last one; null when none ran. */
export const getBrukwarBoard = async (): Promise<BrukwarBoard | null> => {
  const body = await get<ApiEnvelope & { board?: BrukwarBoard | null }>("/api/:apiVersion/bm/events/brukwar/board");
  return body.board ?? null;
};
