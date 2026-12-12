import { post, postJson } from "./http";
import type { ApiEnvelope } from "./types";

/**
 * The invisible Turnstile check while the game is open (owner, 12 Dec 2026;
 * record only; `server/src/controllers/maproom/turnstileCheck.ts`).
 *
 *   POST /api/:apiVersion/bm/presence/turnstile/status   { on }: the dashboard switch
 *   POST /api/:apiVersion/bm/presence/turnstile          { token? , reason? }: one report
 *
 * Neither answer says how a token fared.
 */
export const TURNSTILE_STATUS_PATH = "/api/:apiVersion/bm/presence/turnstile/status";
export const TURNSTILE_REPORT_PATH = "/api/:apiVersion/bm/presence/turnstile";

export interface TurnstileStatus extends ApiEnvelope {
  readonly on?: boolean;
}

/** One report: a fresh token, or no token and a short word for what went wrong. */
export interface TurnstileReport {
  readonly token?: string;
  readonly reason?: string;
}

export const fetchTurnstileStatus = (): Promise<TurnstileStatus> => post<TurnstileStatus>(TURNSTILE_STATUS_PATH);

export const reportTurnstile = (report: TurnstileReport): Promise<TurnstileStatus> =>
  postJson<TurnstileStatus>(TURNSTILE_REPORT_PATH, { ...report });
