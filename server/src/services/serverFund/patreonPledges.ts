import type { PatreonKeys } from "../../config/ServerFundConfig.js";
import { FundReadError, fieldsOf, listOf, type FundFetch } from "./fundHttp.js";
import { dollars, monthBounds, skippedTally, type FundTotal } from "./fundTotals.js";
import type { TokenPair, TokenStore } from "./patreonTokens.js";

/**
 * This month's Patreon payments (docs.patreon.com, API v2): the campaign's
 * members with their `pledge_history`, one event per payment.
 *
 * Patreon sends only the fields asked for. We ask for an event's amount,
 * currency, date, payment status and type, and for no field of the member: no
 * name, email or note is ever sent to us. Member and event ids come with
 * every answer; they are used to put events together and then forgotten.
 *
 * Patreon does not say what it kept, so the total after fees is an estimate:
 * the payments x `keepShare`.
 */

/** Patreon refuses calls without a User-Agent. */
const USER_AGENT = "ServerFund - Sync App";

const MAX_PAGES = 100;
const DAY_MS = 24 * 60 * 60 * 1000;

const EVENT_FIELDS = "amount_cents,currency_code,date,payment_status,type";

export interface PatreonDeps {
  readonly fetch: FundFetch;
  readonly api: string;
  readonly keys: PatreonKeys;
  readonly keepShare: number;
  readonly tokens: TokenStore;
}

interface PledgeEvent {
  readonly type: string;
  readonly status: string;
  readonly cents: number;
  readonly currency: string;
  readonly at: number;
}

const oddAnswer = (): FundReadError => new FundReadError("Patreon sent an answer of an unexpected shape.");

/** A new pair for a spent one, saved before it is used. */
const renewTokens = async (deps: PatreonDeps, old: TokenPair): Promise<TokenPair> => {
  let answer: Record<string, unknown>;
  try {
    answer = fieldsOf(
      await deps.fetch("Patreon", `${deps.api}/api/oauth2/token`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": USER_AGENT },
        body: new URLSearchParams({
          grant_type: "refresh_token",
          refresh_token: old.refresh,
          client_id: deps.keys.clientId,
          client_secret: deps.keys.clientSecret,
        }).toString(),
      })
    );
  } catch (error) {
    if (error instanceof FundReadError && (error.status === 400 || error.status === 401)) {
      throw new FundReadError("Patreon refused the tokens: copy new ones from the Patreon client page to the server.", error.status);
    }
    throw error;
  }
  const { access_token: access, refresh_token: refresh } = answer;
  if (typeof access !== "string" || !access || typeof refresh !== "string" || !refresh) throw oddAnswer();
  const pair = { access, refresh };
  try {
    await deps.tokens.save(pair);
  } catch {
    throw new FundReadError("Patreon's renewed tokens could not be saved yet; the server tries again.");
  }
  return pair;
};

/** GETs with the current token, renewing it once if Patreon says it is spent. */
const patreonReader = async (deps: PatreonDeps) => {
  let tokens = await deps.tokens.load();
  let renewed = false;
  const get = async (path: string): Promise<Record<string, unknown>> => {
    try {
      return fieldsOf(
        await deps.fetch("Patreon", `${deps.api}/api/oauth2/v2${path}`, {
          headers: { Authorization: `Bearer ${tokens.access}`, "User-Agent": USER_AGENT },
        })
      );
    } catch (error) {
      if (!(error instanceof FundReadError) || error.status !== 401 || renewed) throw error;
      renewed = true;
      tokens = await renewTokens(deps, tokens);
      return get(path);
    }
  };
  return get;
};

const eventOf = (attributes: Record<string, unknown>): PledgeEvent | null => {
  const { type, payment_status: status, amount_cents: cents, currency_code: currency, date } = attributes;
  if (typeof type !== "string") throw oddAnswer();
  // No payment behind it (a pledge that ended, say).
  if (status === null || status === undefined) return null;
  const at = typeof date === "string" ? Date.parse(date) : Number.NaN;
  if (typeof status !== "string" || !Number.isInteger(cents) || !Number.isFinite(at)) throw oddAnswer();
  if (typeof currency !== "string" || !/^[A-Za-z]{3}$/.test(currency)) throw oddAnswer();
  return { type, status, cents: cents as number, currency: currency.toUpperCase(), at };
};

/** The first payment can be written twice, as the pledge's start and as its first charge: the start is dropped then. */
const withoutDoubles = (events: readonly PledgeEvent[]): PledgeEvent[] =>
  events.filter(
    (event) =>
      event.type !== "pledge_start" ||
      !events.some(
        (other) =>
          other.type === "subscription" &&
          other.cents === event.cents &&
          other.currency === event.currency &&
          other.status === event.status &&
          Math.abs(other.at - event.at) < DAY_MS
      )
  );

export const readPatreonPledges = async (deps: PatreonDeps, month: string): Promise<FundTotal> => {
  const { from, to } = monthBounds(month);
  const get = await patreonReader(deps);

  const campaigns = listOf("Patreon", (await get("/campaigns"))["data"]).map((campaign) => fieldsOf(campaign)["id"]);
  if (campaigns.length !== 1) throw new FundReadError(`Patreon named ${campaigns.length} campaigns for these tokens; the server needs exactly one.`);
  const campaign = campaigns[0];
  if (typeof campaign !== "string") throw oddAnswer();

  const skipped = skippedTally();
  let cents = 0;
  let payments = 0;

  const count = (event: PledgeEvent): void => {
    if (event.at < from || event.at >= to || event.cents <= 0) return;
    // "Refund Declined": the refund did not happen, so the payment stands.
    const paid = event.status === "Paid" || event.status === "Refund Declined";
    const leaveOut = (why: Parameters<typeof skipped.add>[0]) => skipped.add(why, event.currency, event.cents);
    // How much came back, or whether it will, is not said.
    if (event.status === "Partially Refunded") return leaveOut("partRefund");
    if (event.status === "Refund Pending") return leaveOut("refundPending");
    if (!paid) return;
    // The amount of a tier change may be the new price or only the difference: Patreon does not document which.
    if (event.type === "pledge_upgrade" || event.type === "pledge_downgrade") return leaveOut("upgrade");
    if (event.type !== "subscription" && event.type !== "pledge_start") return;
    if (event.currency !== "USD") return leaveOut("currency");
    cents += event.cents;
    payments++;
  };

  let cursor: string | null = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const query = new URLSearchParams({ include: "pledge_history", "fields[pledge-event]": EVENT_FIELDS });
    if (cursor) query.set("page[cursor]", cursor);
    const answer = await get(`/campaigns/${encodeURIComponent(campaign)}/members?${query}`);

    const events = new Map<unknown, Record<string, unknown>>();
    for (const item of listOf("Patreon", answer["included"] ?? []).map(fieldsOf)) {
      if (item["type"] === "pledge-event") events.set(item["id"], fieldsOf(item["attributes"]));
    }
    for (const member of listOf("Patreon", answer["data"]).map(fieldsOf)) {
      const history = fieldsOf(fieldsOf(member["relationships"])["pledge_history"]);
      const own = listOf("Patreon", history["data"]).map((ref) => {
        const attributes = events.get(fieldsOf(ref)["id"]);
        if (!attributes) throw oddAnswer();
        return eventOf(attributes);
      });
      withoutDoubles(own.filter((event) => event !== null)).forEach(count);
    }

    const pagination = fieldsOf(fieldsOf(answer["meta"])["pagination"]);
    const next = fieldsOf(pagination["cursors"])["next"];
    if (next === null || next === undefined || next === "") {
      return { amount: dollars(cents * deps.keepShare), gross: dollars(cents), payments, skipped: skipped.lines() };
    }
    if (typeof next !== "string" || next === cursor) throw new FundReadError("Patreon's list could not be read to its end.");
    cursor = next;
  }
  throw new FundReadError("Patreon's list was too long to read.");
};
