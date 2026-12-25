import { Env } from "../enums/Env.js";

/**
 * The server fund's automatic donations (`services/serverFund/autoFund.ts`,
 * owner 25 Dec 2026): the keys that let this server read this month's totals.
 *
 * - `SERVER_FUND_STRIPE_KEY`: a restricted Stripe key (`rk_live_...`) that may
 *   only read the balance. Ko-fi's card tips land in Stripe.
 * - `SERVER_FUND_PATREON_CLIENT_ID`, `_CLIENT_SECRET`, `_ACCESS_TOKEN`,
 *   `_REFRESH_TOKEN`: one Patreon API client (version 2). All four or none.
 * - `SERVER_FUND_PATREON_KEEP_SHARE`: the share of a Patreon payment left after
 *   its fees (default 0.80: Patreon's own page had 80% left in December 2026 and
 *   82% in November). Patreon's API does not say what it took.
 * - `SERVER_FUND_TEST_API_URL`: local test servers in place of Patreon,
 *   Stripe and the European Central Bank (exchange rates, no key). Obeyed only with ENV=local AND an http address on this same
 *   machine, so on the live server it does nothing, and nowhere can it send a
 *   key to another machine.
 *
 * Nothing here is ever logged or sent to a browser; the dashboard is told
 * only the NAMES of settings that are missing or wrong.
 */

export const DEFAULT_KEEP_SHARE = 0.8;
export const PATREON_API = "https://www.patreon.com";
export const STRIPE_API = "https://api.stripe.com";
export const RATES_API = "https://www.ecb.europa.eu";

export interface PatreonKeys {
  readonly clientId: string;
  readonly clientSecret: string;
  readonly accessToken: string;
  readonly refreshToken: string;
}

/** One source's keys: not set, wrong (a sentence for the dashboard, never a value), or ready. */
export type SourceKeys<T> =
  | { readonly state: "off" }
  | { readonly state: "wrong"; readonly problem: string }
  | { readonly state: "ready"; readonly keys: T };

export interface ServerFundConfig {
  readonly patreon: SourceKeys<PatreonKeys>;
  readonly stripe: SourceKeys<string>;
  readonly keepShare: number;
  readonly patreonApi: string;
  readonly stripeApi: string;
  readonly ratesApi: string;
}

type EnvValues = Record<string, string | undefined>;

const PATREON_NAMES = {
  clientId: "SERVER_FUND_PATREON_CLIENT_ID",
  clientSecret: "SERVER_FUND_PATREON_CLIENT_SECRET",
  accessToken: "SERVER_FUND_PATREON_ACCESS_TOKEN",
  refreshToken: "SERVER_FUND_PATREON_REFRESH_TOKEN",
} as const;

const patreonKeys = (env: EnvValues): SourceKeys<PatreonKeys> => {
  const read = (name: string) => env[name]?.trim() ?? "";
  const names = Object.values(PATREON_NAMES);
  const missing = names.filter((name) => !read(name));
  if (missing.length === names.length) return { state: "off" };
  if (missing.length) return { state: "wrong", problem: `Not set on the server: ${missing.join(", ")}.` };
  return {
    state: "ready",
    keys: {
      clientId: read(PATREON_NAMES.clientId),
      clientSecret: read(PATREON_NAMES.clientSecret),
      accessToken: read(PATREON_NAMES.accessToken),
      refreshToken: read(PATREON_NAMES.refreshToken),
    },
  };
};

const stripeKey = (env: EnvValues, local: boolean): SourceKeys<string> => {
  const key = env.SERVER_FUND_STRIPE_KEY?.trim() ?? "";
  if (!key) return { state: "off" };
  // A full key (`sk_`) could move money: refused, so it is never left on the server by mistake.
  if (key.startsWith("rk_live_") || (local && key.startsWith("rk_test_"))) return { state: "ready", keys: key };
  return { state: "wrong", problem: "SERVER_FUND_STRIPE_KEY must be a live restricted key (it starts with rk_live_)." };
};

/** The local test servers' address, or null: see the note at the top. */
const testApi = (env: EnvValues, local: boolean): string | null => {
  const raw = env.SERVER_FUND_TEST_API_URL?.trim();
  if (!local || !raw || !URL.canParse(raw)) return null;
  const url = new URL(raw);
  const thisMachine = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  return url.protocol === "http:" && thisMachine ? url.origin : null;
};

/** The settings as the environment has them now (read on each call, so tests can change them). */
export const serverFundConfig = (env: EnvValues = process.env): ServerFundConfig => {
  const local = env.ENV === Env.LOCAL;
  const test = testApi(env, local);
  const share = Number(env.SERVER_FUND_PATREON_KEEP_SHARE?.trim() || DEFAULT_KEEP_SHARE);
  return {
    patreon: patreonKeys(env),
    stripe: stripeKey(env, local),
    keepShare: share > 0 && share <= 1 ? share : DEFAULT_KEEP_SHARE,
    patreonApi: test ? `${test}/patreon` : PATREON_API,
    stripeApi: test ? `${test}/stripe` : STRIPE_API,
    ratesApi: test ? `${test}/ecb` : RATES_API,
  };
};
