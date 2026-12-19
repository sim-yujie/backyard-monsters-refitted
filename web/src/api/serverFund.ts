import { get } from "./http";
import type { ApiEnvelope } from "./types";

/**
 * The server fund (beta 12, server `controllers/serverFund/routes.ts`):
 * this month's donations against the server's monthly cost, both typed by the
 * owner on the dashboard. The Notice Board's News tab shows it.
 *
 *   GET /api/:apiVersion/bm/serverfund  → { fund: ServerFund | null }
 *
 * `fund` is null while the owner has set no monthly cost: no card then.
 */

export interface ServerFund {
  /** The monthly cost, US dollars. */
  readonly goal: number;
  /** This month's donations, US dollars: 0 from the 1st (Philippine time) until the owner types the new month's. */
  readonly donated: number;
  /** "YYYY-MM", Philippine time. */
  readonly month: string;
}

export interface ServerFundAnswer extends ApiEnvelope {
  readonly fund: ServerFund | null;
}

export const fetchServerFund = (): Promise<ServerFundAnswer> => get<ServerFundAnswer>("/api/:apiVersion/bm/serverfund");
