import type { EntityManager } from "@mikro-orm/postgresql";

import { serverFundConfig, type ServerFundConfig } from "../../config/ServerFundConfig.js";
import { logger } from "../../utils/logger.js";
import { loadEuroRates } from "./euroRates.js";
import { FundReadError, fieldsOf, fundFetch, fundFetchText, type FundFetch } from "./fundHttp.js";
import type { FundConverted, FundSkipped, FundTotal } from "./fundTotals.js";
import { readPatreonPledges } from "./patreonPledges.js";
import { databaseTokenStore } from "./patreonTokens.js";
import { FUND_CACHE_MS, fundMonth, type AutoFigures } from "./serverFund.js";
import { readStripeTips } from "./stripeTips.js";

/**
 * The server fund fills itself in (owner, 25 Dec 2026): about once an hour
 * this month's donations are read from Patreon and Stripe (Ko-fi's card
 * tips), after fees, and kept in `bym.game_setting` under {@link AUTO_KEY}:
 *
 *   { "month": "2026-12",
 *     "patreon": { "total": { amount, gross, payments, skipped, converted }, "readAt": iso,
 *                  "problem": null, "problemAt": null },
 *     "stripe":  { ... } }
 *
 * A failed read keeps the source's last good total of the same month and
 * notes the problem; only the dashboard shows it. Without keys nothing here
 * runs and the fund is typed by hand as before. Totals only: no donor's name,
 * email, message or id is stored or logged.
 *
 * Servers sharing one Redis read once between them: the first to claim the
 * hour's key reads. The key names the month, so a new month is read within
 * {@link CHECK_MS} of midnight on the 1st, Philippine time.
 */

export const AUTO_KEY = "server_fund_auto";

const MINUTE_MS = 60 * 1000;

/** How often the server looks whether a read is due. */
export const CHECK_MS = 5 * MINUTE_MS;
/** A little under an hour, so with the checks it comes to about one read an hour. */
export const READ_EVERY_MS = 56 * MINUTE_MS;
/** After a failed read. */
export const RETRY_MS = 15 * MINUTE_MS;
/** The first look, once the server has settled. */
const FIRST_CHECK_MS = 10 * 1000;

export const claimKey = (month: string): string => `server-fund:read:${month}`;

export const SOURCES = ["patreon", "stripe"] as const;
export type SourceId = (typeof SOURCES)[number];

export interface SourceRead {
  /** The last good total of the month, or null when none was read yet. */
  readonly total: FundTotal | null;
  readonly readAt: string | null;
  readonly problem: string | null;
  readonly problemAt: string | null;
}

export interface AutoFund extends Record<SourceId, SourceRead> {
  readonly month: string;
}

const UNREAD: SourceRead = { total: null, readAt: null, problem: null, problemAt: null };

const textOf = (value: unknown): string | null => (typeof value === "string" ? value : null);

const totalOf = (raw: unknown): FundTotal | null => {
  const { amount, gross, payments, skipped, converted } = fieldsOf(raw);
  if (![amount, gross, payments].every(Number.isFinite)) return null;
  return {
    amount: amount as number,
    gross: gross as number,
    payments: payments as number,
    skipped: Array.isArray(skipped) ? (skipped as FundSkipped[]) : [],
    ...(Array.isArray(converted) ? { converted: converted as FundConverted[] } : {}),
  };
};

const sourceOf = (raw: unknown): SourceRead => {
  const row = fieldsOf(raw);
  return {
    total: totalOf(row["total"]),
    readAt: textOf(row["readAt"]),
    problem: textOf(row["problem"]),
    problemAt: textOf(row["problemAt"]),
  };
};

/** The row as `month` sees it: another month's figures count for nothing. */
export const autoFundOf = (raw: unknown, month: string): AutoFund => {
  const row = fieldsOf(raw);
  if (row["month"] !== month) return { month, patreon: UNREAD, stripe: UNREAD };
  return { month, patreon: sourceOf(row["patreon"]), stripe: sourceOf(row["stripe"]) };
};

const readRow = async (em: EntityManager): Promise<unknown> => {
  const [row] = await em.execute<{ value: unknown }[]>(`SELECT value FROM bym.game_setting WHERE key = ?`, [AUTO_KEY]);
  return row?.value ?? null;
};

/** Whether any key is set, right or wrong: without one the fund is typed by hand, as before. */
export const autoFundOn = (config: ServerFundConfig): boolean => SOURCES.some((id) => config[id].state !== "off");

/** The figures the card adds up; null without keys. */
export const autoFigures = (auto: AutoFund, config: ServerFundConfig): AutoFigures | null => {
  if (!autoFundOn(config)) return null;
  const used = SOURCES.filter((id) => config[id].state !== "off");
  const totals = used.map((id) => auto[id].total);
  return {
    amount: totals.reduce((sum, total) => sum + (total?.amount ?? 0), 0),
    complete: totals.every((total) => total !== null),
  };
};

let cached: { raw: unknown; readAt: number } | null = null;

/** The stored figures for the month of `now`, read at most once a minute. A failed read keeps the last one. */
export const loadAutoFund = async (em: EntityManager, options: { fresh?: boolean; now?: number } = {}): Promise<AutoFund> => {
  const now = options.now ?? Date.now();
  if (options.fresh || !cached || now - cached.readAt >= FUND_CACHE_MS) {
    try {
      cached = { raw: await readRow(em), readAt: now };
    } catch (error) {
      logger.warn("Server fund's automatic figures not read, keeping the last ones: {error}", { error: String(error) });
    }
  }
  return autoFundOf(cached?.raw, fundMonth(now));
};

/** Forgets the cached read, for tests. */
export const resetAutoFundCache = (): void => {
  cached = null;
};

/** What the dashboard shows of one source. */
export interface SourcePanel extends SourceRead {
  readonly id: SourceId;
  readonly state: "off" | "wrong" | "ready";
}

export const sourcePanels = (auto: AutoFund, config: ServerFundConfig): SourcePanel[] =>
  SOURCES.map((id) => {
    const keys = config[id];
    if (keys.state === "ready") return { id, state: "ready", ...auto[id] };
    // Wrong keys: the figure read before stays; what is wrong now comes from the settings, not from the last read.
    if (keys.state === "wrong") return { id, state: "wrong", ...auto[id], problem: keys.problem, problemAt: null };
    return { id, state: "off", ...UNREAD };
  });

export interface AutoFundRedis {
  send(command: string, args: string[]): Promise<unknown>;
}

export interface AutoFundDeps {
  readonly em: () => EntityManager;
  readonly redis: AutoFundRedis;
  /** Fakes for tests. */
  readonly config?: () => ServerFundConfig;
  readonly fetch?: FundFetch;
}

export type AutoFundRun = "off" | "not due" | "read" | "failed";

/** Our own words for a failure. Anything unplanned keeps its text to itself: it could hold part of an answer. */
const problemWords = (error: unknown): string =>
  error instanceof FundReadError ? error.message : "The read failed inside the server.";

/** Reads both sources if a read is due. Exported for tests. */
export const runAutoFund = async (deps: AutoFundDeps, now: number = Date.now()): Promise<AutoFundRun> => {
  const config = (deps.config ?? serverFundConfig)();
  const { patreon, stripe } = config;
  if (patreon.state !== "ready" && stripe.state !== "ready") return "off";

  const month = fundMonth(now);
  const key = claimKey(month);
  const claimed = await deps.redis.send("SET", [key, String(now), "NX", "PX", String(READ_EVERY_MS)]);
  if (claimed === null) return "not due";
  const retrySoon = () => deps.redis.send("PEXPIRE", [key, String(RETRY_MS)]).catch(() => undefined);

  try {
    const em = deps.em();
    const http = deps.fetch ?? fundFetch;
    // Read first: if the database is away, no token is spent and no good figure is lost.
    const before = autoFundOf(await readRow(em), month);

    const readSource = async (id: SourceId, read: (() => Promise<FundTotal>) | null): Promise<SourceRead> => {
      if (!read) return before[id];
      const at = new Date(now).toISOString();
      try {
        return { total: await read(), readAt: at, problem: null, problemAt: null };
      } catch (error) {
        const problem = problemWords(error);
        logger.warn("Server fund: {source} not read: {problem}", { source: id, problem });
        return { ...before[id], problem, problemAt: at };
      }
    };

    const [patreonRead, stripeRead] = await Promise.all([
      readSource(
        "patreon",
        patreon.state === "ready"
          ? () =>
              readPatreonPledges(
                {
                  fetch: http,
                  api: config.patreonApi,
                  keys: patreon.keys,
                  keepShare: config.keepShare,
                  tokens: databaseTokenStore(deps.em(), patreon.keys),
                  rates: () => loadEuroRates({ em: deps.em(), fetchText: fundFetchText, api: config.ratesApi, now }),
                },
                month
              )
          : null
      ),
      readSource(
        "stripe",
        stripe.state === "ready" ? () => readStripeTips({ fetch: http, api: config.stripeApi, key: stripe.keys }, month) : null
      ),
    ]);

    const value: AutoFund = { month, patreon: patreonRead, stripe: stripeRead };
    await em.execute(
      `INSERT INTO bym.game_setting (key, value, updated_at, updated_by) VALUES (?, ?::jsonb, now(), NULL)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now(), updated_by = NULL`,
      [AUTO_KEY, JSON.stringify(value)]
    );
    cached = { raw: value, readAt: now };
    if (patreonRead.problem || stripeRead.problem) {
      await retrySoon();
      return "failed";
    }
    return "read";
  } catch (error) {
    await retrySoon();
    throw error;
  }
};

/** Starts the checks. The stop waits for a read under way, so a renewed Patreon token is always saved. */
export const startAutoFund = (deps: AutoFundDeps): (() => Promise<void>) => {
  let running: Promise<void> | null = null;
  const check = (): void => {
    running ??= runAutoFund(deps)
      .then(
        () => undefined,
        (error: unknown) => logger.error("Server fund: the automatic read failed: {error}", { error: String(error) })
      )
      .finally(() => {
        running = null;
      });
  };
  const first = setTimeout(check, FIRST_CHECK_MS);
  const timer = setInterval(check, CHECK_MS);
  return async () => {
    clearTimeout(first);
    clearInterval(timer);
    await running;
  };
};
