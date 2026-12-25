import { FUND_TIME_ZONE_OFFSET_MS } from "./serverFund.js";

/** What a source's read gives: totals only, never who paid. */

/** Payments in another currency that are in the total, said on the dashboard. */
export interface FundConverted {
  /** ISO code, upper case. */
  readonly currency: string;
  /** In that currency's cents. */
  readonly cents: number;
  /** What they came to in US dollars, before fees. */
  readonly dollars: number;
  readonly count: number;
}

/** Money left out of the total, said on the dashboard so the owner can add it by hand. */
export interface FundSkipped {
  /** "currency" is only in rows stored before patch 13.2, which left every other currency out. */
  readonly why: "currency" | "partRefund" | "refundPending" | "upgrade" | "noRate" | "noCents";
  /** ISO code, upper case. */
  readonly currency: string;
  /** In that currency's cents ("noCents": in whatever unit Patreon meant). */
  readonly cents: number;
  readonly count: number;
}

export interface FundTotal {
  /** US dollars after fees. */
  readonly amount: number;
  /** US dollars before fees. */
  readonly gross: number;
  /** How many payments were counted. */
  readonly payments: number;
  readonly skipped: readonly FundSkipped[];
  /** Counted after a change to US dollars (Patreon only). */
  readonly converted?: readonly FundConverted[];
}

/** The month's first moment and the next month's, epoch milliseconds, for "YYYY-MM" in Philippine time (no summer time there). */
export const monthBounds = (month: string): { from: number; to: number } => {
  const [year = 1970, number = 1] = month.split("-").map(Number);
  return {
    from: Date.UTC(year, number - 1, 1) - FUND_TIME_ZONE_OFFSET_MS,
    to: Date.UTC(year, number, 1) - FUND_TIME_ZONE_OFFSET_MS,
  };
};

/** Gathers what was left out, one line per reason and currency. */
export const skippedTally = () => {
  const lines = new Map<string, FundSkipped>();
  return {
    add: (why: FundSkipped["why"], currency: string, cents: number): void => {
      const key = `${why}:${currency}`;
      const line = lines.get(key);
      lines.set(key, { why, currency, cents: (line?.cents ?? 0) + cents, count: (line?.count ?? 0) + 1 });
    },
    lines: (): FundSkipped[] => [...lines.values()],
  };
};

/** Cents to dollars, rounded to a whole cent. */
export const dollars = (cents: number): number => Math.round(cents) / 100;
