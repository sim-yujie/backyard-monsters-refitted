import { FundReadError, fieldsOf, listOf, type FundFetch } from "./fundHttp.js";
import { dollars, monthBounds, skippedTally, type FundTotal } from "./fundTotals.js";

/**
 * This month's Ko-fi tips, read from the Stripe account they are paid into
 * (docs.stripe.com/api/balance_transactions/list).
 *
 * Every entry on the Stripe balance has `net`: what was left after its fees,
 * in the account's own currency (Singapore dollars). The tip itself was in US
 * dollars, and Stripe gives the rate it used: US cents x `exchange_rate` =
 * Singapore cents. So `net / exchange_rate` is that payment's net in US
 * dollars, at the very rate it was changed at. A refund or a dispute is an
 * entry of its own with a negative net, counted in the month it happens.
 *
 * Stripe does not say on the entry which currency was paid, so this relies on
 * the Ko-fi page charging in US dollars, as the owner's does.
 *
 * The entries carry a description and ids we cannot ask Stripe to leave out:
 * they are dropped with the answer, and only the sums leave this file.
 */

/** Pinned, so a new Stripe version cannot change the answer's shape. */
export const STRIPE_VERSION = "2026-12-16.endive";

const PAGE = 100;
/** 10,000 entries in a month: more than this is not a tip jar, and is refused rather than half counted. */
const MAX_PAGES = 100;

/**
 * Stripe's `reporting_category` for payments and what takes them back or puts
 * them back. Not payouts, transfers, top-ups or Stripe's separate bills.
 */
const COUNTED = new Set([
  "charge",
  "charge_failure",
  "partial_capture_reversal",
  "refund",
  "refund_failure",
  "dispute",
  "dispute_reversal",
]);

export interface StripeDeps {
  readonly fetch: FundFetch;
  readonly api: string;
  readonly key: string;
}

const refused = (error: unknown): unknown => {
  if (!(error instanceof FundReadError)) return error;
  if (error.status === 401) return new FundReadError("Stripe refused the key: it is wrong, or was expired or deleted.", 401);
  if (error.status === 403) return new FundReadError("The Stripe key may not read the balance: set Balance to Read on the key.", 403);
  return error;
};

export const readStripeTips = async (deps: StripeDeps, month: string): Promise<FundTotal> => {
  const { from, to } = monthBounds(month);
  const skipped = skippedTally();
  let net = 0;
  let gross = 0;
  let payments = 0;
  let after: string | null = null;

  for (let page = 0; page < MAX_PAGES; page++) {
    const query = new URLSearchParams({
      limit: String(PAGE),
      "created[gte]": String(from / 1000),
      "created[lt]": String(to / 1000),
    });
    if (after) query.set("starting_after", after);
    const answer = fieldsOf(
      await deps
        .fetch("Stripe", `${deps.api}/v1/balance_transactions?${query}`, {
          headers: { Authorization: `Bearer ${deps.key}`, "Stripe-Version": STRIPE_VERSION },
        })
        .catch((error: unknown) => {
          throw refused(error);
        })
    );
    const entries = listOf("Stripe", answer["data"]).map(fieldsOf);

    for (const entry of entries) {
      const { reporting_category: category, currency, exchange_rate: rate } = entry;
      if (typeof category !== "string") throw new FundReadError("Stripe sent an answer of an unexpected shape.");
      if (!COUNTED.has(category)) continue;
      const entryNet = entry["net"];
      const entryGross = entry["amount"];
      if (!Number.isInteger(entryNet) || !Number.isInteger(entryGross) || typeof currency !== "string") {
        throw new FundReadError("Stripe sent an answer of an unexpected shape.");
      }
      const dollarsPaidOut = currency === "usd" && (rate === null || rate === undefined);
      const perDollar = dollarsPaidOut ? 1 : rate;
      if (typeof perDollar !== "number" || !Number.isFinite(perDollar) || perDollar <= 0) {
        skipped.add("noRate", currency.toUpperCase().slice(0, 3), entryNet as number);
        continue;
      }
      net += (entryNet as number) / perDollar;
      gross += (entryGross as number) / perDollar;
      if (category === "charge") payments++;
    }

    if (answer["has_more"] !== true) {
      return { amount: dollars(net), gross: dollars(gross), payments, skipped: skipped.lines() };
    }
    const last = entries.at(-1)?.["id"];
    if (typeof last !== "string" || last === after) throw new FundReadError("Stripe's list could not be read to its end.");
    after = last;
  }
  throw new FundReadError("Stripe's list was too long to read.");
};
