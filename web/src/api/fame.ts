import { ApiError, get, post } from "./http";
import type { ApiEnvelope } from "./types";

/**
 * Fame (beta 13, server `services/fame/`): once a week a player gives one
 * fame to another who really helped them.
 *
 *   POST /api/:apiVersion/bm/profile/:userid/fame  reason   { fame, giveFame }
 *   GET  /api/:apiVersion/leaderboards/fame                 this month's "Most helpful" list
 *
 * Who gave it and why is told to the receiver alone, in their bell.
 */

/** The fixed reasons' ids (server `game-data/fame.ts`). */
export type FameReason = "battle" | "taught" | "trade" | "mate";

export type FameRefusal = "self" | "notFound" | "unavailable" | "lowLevel" | "samePlace" | "recently" | "usedThisWeek";

/** Whether the player can give someone fame now; if not, why, and until when (unix seconds). */
export type FameGive =
  | { readonly can: true }
  | { readonly can: false; readonly reason: FameRefusal; readonly nextAt?: number };

/** The player fame is given to. */
export interface FameTo {
  readonly userid: number;
  readonly username: string;
}

export interface FameGiven {
  /** The receiver's new all-time total. */
  readonly fame: number;
  /** What the giver can do for them next. */
  readonly giveFame: FameGive;
}

/** Gives `userid` this week's fame, for good. A refusal is an ApiError with the server's words ({@link refusedGive}). */
export const giveFame = async (userid: number, reason: FameReason): Promise<FameGiven> => {
  const answer = await post<ApiEnvelope & FameGiven>(`/api/:apiVersion/bm/profile/${userid}/fame`, { reason });
  return { fame: answer.fame, giveFame: answer.giveFame };
};

/** What a refusal says about giving now (another tab gave it first, say); null when it says nothing. */
export const refusedGive = (error: unknown): FameGive | null => {
  if (!(error instanceof ApiError)) return null;
  const give = (error.body as { giveFame?: FameGive } | null | undefined)?.giveFame;
  return give && give.can === false ? give : null;
};

/** One player on the month's list. */
export interface FameBoardRow {
  readonly rank: number;
  readonly userId: number;
  readonly name: string;
  readonly pic: string | null;
  readonly photo: number | null;
  /** Fame received this month. */
  readonly fame: number;
}

export interface FameBoard extends ApiEnvelope {
  /** The month's first moment and the next one's (UTC), unix seconds. */
  readonly startsAt: number;
  readonly endsAt: number;
  readonly top: readonly FameBoardRow[];
  /** The player's own row; null with no fame this month. */
  readonly you: FameBoardRow | null;
}

export const getFameBoard = (): Promise<FameBoard> => get<FameBoard>("/api/:apiVersion/leaderboards/fame");
