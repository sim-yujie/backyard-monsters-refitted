import type { Context } from "koa";
import { Status } from "../enums/StatusCodes.js";
import { logger } from "../utils/logger.js";

/**
 * One budget for everything a signed-in account sends (beta 10, tickets
 * B10-02/03's server-load fix; owner, 29 Nov 2026).
 *
 * The routes' own limits count one route each; this counts every request an
 * account makes, whatever the route, so a script or a runaway client cannot
 * take the server's one main thread for itself. It is checked in
 * `verifyUserAuth` once the account is known, before the route does any work.
 * Past a budget the answer is 429 `{ error, reason: "rateLimited" }` with a
 * `Retry-After`, the shape every route limit already answers with.
 *
 * Three fixed windows, counted in this process's memory (one Map entry per
 * account seen today, a few dozen bytes each: about 4 MB at 40,000 daily
 * players). A restart starts every count again.
 *
 * The numbers (28 Nov 2026, archive/logs/bot-scan-2026-11-29.txt): the
 * heaviest real player made 28,532 requests that day, 3,698 in their busiest
 * hour; the median active account 540 a day, p90 3,808. Every budget is well
 * above the heaviest player:
 *
 * - a minute: 600, ten a second held for a whole minute, against a busiest
 *   hour that averaged one a second (and the map's own `getarea` limit of 120
 *   a minute, the busiest route there is);
 * - an hour: 10,000, 2.7 times that busiest hour;
 * - a UTC day: 80,000, 2.8 times that busiest day.
 *
 * What it stops: floods (a client firing several a second is refused within
 * the minute), a loop stuck at a few a second (within the hour), and a script
 * running all day at the banned bots' rate (each of the two big ones made
 * about 122,000 requests a day, so it would have been held to 80,000). A slow
 * script below a heavy player's rate passes: telling those apart is the bot
 * check's work, not a speed limit's.
 *
 * `ACCOUNT_RATE_CAP` changes the budgets without a release: `off`, or
 * `minute,hour,day` (e.g. `600,10000,80000`).
 */

export interface AccountRateBudgets {
  readonly minute: number;
  readonly hour: number;
  readonly day: number;
}

export const DEFAULT_ACCOUNT_RATE_BUDGETS: AccountRateBudgets = { minute: 600, hour: 10_000, day: 80_000 };

/** The budgets `ACCOUNT_RATE_CAP` asks for: null when off, the defaults when unset or unreadable. */
export const accountRateBudgetsFrom = (value: string | undefined): AccountRateBudgets | null => {
  const raw = value?.trim().toLowerCase();
  if (!raw) return DEFAULT_ACCOUNT_RATE_BUDGETS;
  if (raw === "off") return null;
  const parts = raw.split(",").map((part) => Number(part.trim()));
  if (parts.length !== 3 || parts.some((part) => !Number.isSafeInteger(part) || part <= 0)) {
    logger.warn("ACCOUNT_RATE_CAP is {value}, not off or minute,hour,day - using the defaults", { value });
    return DEFAULT_ACCOUNT_RATE_BUDGETS;
  }
  const [minute, hour, day] = parts as [number, number, number];
  return { minute, hour, day };
};

type Window = "minute" | "hour" | "day";

const WINDOW_MS: Record<Window, number> = { minute: 60_000, hour: 3_600_000, day: 86_400_000 };

interface Counts {
  minuteAt: number;
  minute: number;
  hourAt: number;
  hour: number;
  dayAt: number;
  day: number;
  /** The windows (by start) a refusal was already logged for, so a flood logs once a window. */
  loggedAt: number;
}

/** A refusal: which budget ran out and when it comes back (unix ms). */
export interface RateRefusal {
  readonly window: Window;
  readonly budget: number;
  readonly retryAt: number;
}

export class AccountRateCap {
  private readonly counts = new Map<number, Counts>();
  private lastSweepDay = 0;

  constructor(private readonly budgets: AccountRateBudgets) {}

  /** Counts one request by `userid` at `nowMs`; a refusal when a budget is spent, else null. */
  take(userid: number, nowMs: number): RateRefusal | null {
    const minuteAt = nowMs - (nowMs % WINDOW_MS.minute);
    const hourAt = nowMs - (nowMs % WINDOW_MS.hour);
    const dayAt = nowMs - (nowMs % WINDOW_MS.day);
    if (dayAt !== this.lastSweepDay) this.sweep(dayAt);

    let counts = this.counts.get(userid);
    if (!counts) {
      counts = { minuteAt, minute: 0, hourAt, hour: 0, dayAt, day: 0, loggedAt: 0 };
      this.counts.set(userid, counts);
    }
    if (counts.minuteAt !== minuteAt) [counts.minuteAt, counts.minute] = [minuteAt, 0];
    if (counts.hourAt !== hourAt) [counts.hourAt, counts.hour] = [hourAt, 0];
    if (counts.dayAt !== dayAt) [counts.dayAt, counts.day] = [dayAt, 0];
    counts.minute++;
    counts.hour++;
    counts.day++;

    const refusal: RateRefusal | null =
      counts.day > this.budgets.day
        ? { window: "day", budget: this.budgets.day, retryAt: dayAt + WINDOW_MS.day }
        : counts.hour > this.budgets.hour
          ? { window: "hour", budget: this.budgets.hour, retryAt: hourAt + WINDOW_MS.hour }
          : counts.minute > this.budgets.minute
            ? { window: "minute", budget: this.budgets.minute, retryAt: minuteAt + WINDOW_MS.minute }
            : null;
    if (refusal && counts.loggedAt !== refusal.retryAt) {
      counts.loggedAt = refusal.retryAt;
      logger.warn("Account rate cap: userid {userid} past {budget} requests this {window}", {
        event: "account-rate-cap",
        userid,
        window: refusal.window,
        budget: refusal.budget,
      });
    }
    return refusal;
  }

  /** How many accounts it is counting (for a test). */
  get size(): number {
    return this.counts.size;
  }

  /** A new UTC day: drops every account last seen on an earlier one. */
  private sweep(dayAt: number): void {
    this.lastSweepDay = dayAt;
    for (const [userid, counts] of this.counts) if (counts.dayAt !== dayAt) this.counts.delete(userid);
  }
}

const budgets = accountRateBudgetsFrom(process.env.ACCOUNT_RATE_CAP);
let cap: AccountRateCap | null = budgets ? new AccountRateCap(budgets) : null;

/** Swaps the process's cap, for a test; null turns it off. Returns the one it replaced. */
export const useAccountRateCap = (next: AccountRateCap | null): AccountRateCap | null => {
  const before = cap;
  cap = next;
  return before;
};

/**
 * Counts a signed-in request; when a budget is spent, answers 429 and returns
 * false, and the caller must stop there.
 */
export const withinAccountRateCap = (ctx: Context, userid: number, nowMs = Date.now()): boolean => {
  const refusal = cap?.take(userid, nowMs) ?? null;
  if (!refusal) return true;
  ctx.status = Status.TOO_MANY_REQUESTS;
  ctx.set("Retry-After", String(Math.max(1, Math.ceil((refusal.retryAt - nowMs) / 1000))));
  ctx.body = { error: "Too many requests. Please slow down.", reason: "rateLimited" };
  return false;
};
