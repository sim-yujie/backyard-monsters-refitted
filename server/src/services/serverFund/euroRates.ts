import type { EntityManager } from "@mikro-orm/postgresql";

import { logger } from "../../utils/logger.js";
import { FundReadError, type FundFetchText, fieldsOf } from "./fundHttp.js";

/**
 * Exchange rates for Patreon payments not made in US dollars: the European
 * Central Bank's euro reference rates, its last-90-days file. It needs no key
 * and is asked for as it is, so nothing about us or a donor is sent.
 *
 * One rate per currency per working day, set at about 16:00 in Frankfurt: how
 * much of the currency one euro is. A payment uses its own day's rates, or the
 * last working day's before it, so a month's total does not move with today's
 * rate. (A payment read before its own day's rates are out uses the day
 * before's until the next fetch.)
 *
 * Kept in `bym.game_setting` under {@link RATES_KEY} and fetched again at most
 * about once a day, and only while a month has a payment to convert:
 *
 *   { "fetchedAt": iso, "days": { "2026-12-24": { "USD": 1.0695, ... }, ... } }
 */

export const RATES_KEY = "server_fund_rates";
export const ECB_PATH = "/stats/eurofxref/eurofxref-hist-90d.xml";

const DAY_MS = 24 * 60 * 60 * 1000;
/** A little under a day, so the hourly reads come to one fetch a day. */
const FETCH_EVERY_MS = 23 * 60 * 60 * 1000;
/** The longest look back for a working day. Easter closes four days; older rates than this are not the payment's. */
const MAX_DAYS_BACK = 7;
/** Enough for the whole of a month and the week before it. */
const KEEP_DAYS_MS = 45 * DAY_MS;

/** Per day ("YYYY-MM-DD"), what one euro is in each currency. */
export type EuroRates = Readonly<Record<string, Readonly<Record<string, number>>>>;

const odd = (): FundReadError => new FundReadError("The European Central Bank sent rates that could not be read.");

/** Reads the bank's file. Anything unexpected in it refuses the whole file. */
export const parseEuroRates = (xml: string): EuroRates => {
  const days: Record<string, Record<string, number>> = {};
  for (const [, day = "", body = ""] of xml.matchAll(/<Cube time=["']([^"']*)["']\s*>(.*?)<\/Cube>/gs)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(Date.parse(day))) throw odd();
    const rates: Record<string, number> = {};
    for (const [, currency = "", rate = ""] of body.matchAll(/<Cube currency=["']([^"']*)["'] rate=["']([^"']*)["']\s*\/>/g)) {
      const value = Number(rate);
      if (!/^[A-Z]{3}$/.test(currency) || !Number.isFinite(value) || value <= 0) throw odd();
      rates[currency] = value;
    }
    if (!rates["USD"]) throw odd();
    days[day] = rates;
  }
  if (!Object.keys(days).length) throw odd();
  return days;
};

/** US dollars for one unit of `currency` on the day of `at` (UTC), or null when no rate is near enough. */
export const dollarsPerUnit = (rates: EuroRates, currency: string, at: number): number | null => {
  for (let back = 0; back <= MAX_DAYS_BACK; back++) {
    const day = rates[new Date(at - back * DAY_MS).toISOString().slice(0, 10)];
    if (!day) continue;
    const perEuro = currency === "EUR" ? 1 : day[currency];
    const usd = day["USD"];
    return perEuro && usd ? usd / perEuro : null;
  }
  return null;
};

export interface RatesDeps {
  readonly em: EntityManager;
  readonly fetchText: FundFetchText;
  readonly api: string;
  readonly now: number;
}

/** The rates to use now. Never fails: the last good ones, or none, when the bank or the row cannot be read. */
export const loadEuroRates = async ({ em, fetchText, api, now }: RatesDeps): Promise<EuroRates> => {
  let kept: EuroRates = {};
  try {
    const [row] = await em.execute<{ value: unknown }[]>(`SELECT value FROM bym.game_setting WHERE key = ?`, [RATES_KEY]);
    const stored = fieldsOf(row?.value);
    kept = fieldsOf(stored["days"]) as EuroRates;
    const fetchedAt = Date.parse(String(stored["fetchedAt"]));
    if (now - fetchedAt < FETCH_EVERY_MS) return kept;

    const all = parseEuroRates(await fetchText("The European Central Bank", `${api}${ECB_PATH}`, { headers: {} }));
    const days = Object.fromEntries(Object.entries(all).filter(([day]) => now - Date.parse(day) < KEEP_DAYS_MS));
    kept = days;
    await em.execute(
      `INSERT INTO bym.game_setting (key, value, updated_at, updated_by) VALUES (?, ?::jsonb, now(), NULL)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now(), updated_by = NULL`,
      [RATES_KEY, JSON.stringify({ fetchedAt: new Date(now).toISOString(), days })]
    );
  } catch (error) {
    logger.warn("Server fund: exchange rates not renewed, keeping the last ones: {problem}", {
      problem: error instanceof FundReadError ? error.message : "a failure inside the server",
    });
  }
  return kept;
};
