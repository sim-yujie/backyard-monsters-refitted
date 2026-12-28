import { afterAll, afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import type { EntityManager } from "@mikro-orm/postgresql";

import { serverFundConfig } from "../../config/ServerFundConfig.js";
import { DONOR, decemberTips, fakeDonationServers, pledge, realDecember, tip } from "../../testing/fakeDonationServers.js";
import { logger } from "../../utils/logger.js";
import {
  AUTO_KEY,
  READ_EVERY_MS,
  autoFigures,
  claimKey,
  loadAutoFund,
  resetAutoFundCache,
  runAutoFund,
  sourcePanels,
  type AutoFund,
} from "./autoFund.js";
import { monthBounds } from "./fundTotals.js";
import { TOKENS_KEY } from "./patreonTokens.js";
import { fundMonth } from "./serverFund.js";

/**
 * The server fund's automatic donations (owner, 25 Dec 2026), read over real
 * HTTP from stand-in Patreon and Stripe servers (`testing/fakeDonationServers.ts`).
 */

let fake = fakeDonationServers();
const http = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (request) => fake.handle(request) });
afterAll(() => http.stop(true));

const ENV = {
  ENV: "local",
  SERVER_FUND_TEST_API_URL: `http://127.0.0.1:${http.port}`,
  SERVER_FUND_STRIPE_KEY: "rk_test_fake",
  SERVER_FUND_PATREON_CLIENT_ID: "client",
  SERVER_FUND_PATREON_CLIENT_SECRET: "secret",
  SERVER_FUND_PATREON_ACCESS_TOKEN: "access-1",
  SERVER_FUND_PATREON_REFRESH_TOKEN: "refresh-1",
};
const NO_KEYS = { ENV: "local" };

const DEC = Date.parse("2026-12-25T04:00:00Z");
const HOUR = 60 * 60 * 1000;

/** One `game_setting` table and one Redis, as two server processes share them. */
const world = (env: Record<string, string> = ENV) => {
  const rows = new Map<string, unknown>();
  const claims = new Map<string, number>();
  let clock = DEC;
  let dbDown = false;
  let refuseWritesTo: string | null = null;
  const em = {
    execute: async (sql: string, [key, value]: [string, string]) => {
      if (dbDown) throw new Error("database away");
      if (!/^\s*INSERT/i.test(sql)) return rows.has(key) ? [{ value: rows.get(key) }] : [];
      if (refuseWritesTo === key) throw new Error("write refused");
      rows.set(key, JSON.parse(value));
      return [];
    },
  } as unknown as EntityManager;
  const redis = {
    send: async (command: string, args: string[]) => {
      const [key = ""] = args;
      if (command === "PEXPIRE") return claims.set(key, clock + Number(args[1]));
      if ((claims.get(key) ?? 0) > clock) return null;
      claims.set(key, clock + Number(args[4]));
      return "OK";
    },
  };
  const w = {
    rows,
    claims,
    env,
    em,
    config: () => serverFundConfig(w.env),
    run: (now = clock) => {
      clock = now;
      return runAutoFund({ em: () => em, redis, config: w.config }, now);
    },
    row: () => rows.get(AUTO_KEY) as AutoFund,
    figures: async (now = clock) => autoFigures(await loadAutoFund(em, { fresh: true, now }), w.config()),
    setDbDown: (down: boolean) => (dbDown = down),
    refuseWritesTo: (key: string | null) => (refuseWritesTo = key),
  };
  return w;
};

const logged: string[] = [];
const spies = (["debug", "info", "warn", "error"] as const).map((level) =>
  spyOn(logger, level).mockImplementation(((...args: unknown[]) => void logged.push(JSON.stringify(args))) as never)
);
afterAll(() => spies.forEach((spy) => spy.mockRestore()));

beforeEach(() => {
  fake = fakeDonationServers();
  logged.length = 0;
});
afterEach(() => resetAutoFundCache());

describe("December 2026's figures", () => {
  test("Ko-fi: $26 of tips, SGD 28.64 after fees, is US$22.01; Patreon: $19 is about $15.20", async () => {
    const w = world();
    expect(await w.run()).toBe("read");
    expect(w.row().stripe.total).toEqual({ amount: 22.01, gross: 26, payments: 3, skipped: [] });
    expect(w.row().patreon.total).toEqual({ amount: 15.2, gross: 19, payments: 4, skipped: [], converted: [] });
    expect(await w.figures()).toEqual({ amount: 22.01 + 15.2, complete: true });
  });
});

describe("Stripe", () => {
  const stripeOnly = () => world({ ENV: "local", SERVER_FUND_TEST_API_URL: ENV.SERVER_FUND_TEST_API_URL, SERVER_FUND_STRIPE_KEY: "rk_test_fake" });
  const total = async () => {
    const w = stripeOnly();
    expect(await w.run()).toBe("read");
    return w.row().stripe.total!;
  };

  test("reads every page", async () => {
    fake.state.stripePage = 1;
    expect(await total()).toMatchObject({ amount: 22.01, payments: 3 });
    expect(fake.state.requests).toHaveLength(3);
  });

  test("a refund takes the whole tip back; the fee stays lost", async () => {
    const refund = tip({ id: "txn_4", amount: -781, net: -781, created: "2026-12-21T09:00:00Z", type: "refund", reporting_category: "refund" });
    fake.state.tips = [refund, ...decemberTips()];
    expect(await total()).toEqual({ amount: 16.01, gross: 20, payments: 3, skipped: [] });
  });

  test("payouts, transfers, top-ups and Stripe's bills do not count", async () => {
    const other = ["payout", "transfer", "topup", "fee", "other_adjustment"].map((reporting_category, i) =>
      tip({ id: `txn_o${i}`, amount: -5000, net: -5000, created: "2026-12-22T09:00:00Z", reporting_category, exchange_rate: null })
    );
    fake.state.tips = [...other, ...decemberTips()];
    expect(await total()).toEqual({ amount: 22.01, gross: 26, payments: 3, skipped: [] });
  });

  test("a payment without a rate is left out and said; one settled in dollars needs none", async () => {
    fake.state.tips = [
      tip({ id: "txn_a", amount: 700, net: 600, created: "2026-12-22T09:00:00Z", exchange_rate: null }),
      tip({ id: "txn_b", amount: 500, net: 450, created: "2026-12-22T09:00:00Z", exchange_rate: null, currency: "usd" }),
    ];
    expect(await total()).toEqual({
      amount: 4.5,
      gross: 5,
      payments: 1,
      skipped: [{ why: "noRate", currency: "SGD", cents: 600, count: 1 }],
    });
  });

  test("a key that may not read the balance says what to change", async () => {
    fake.state.stripeAnswer = () => Response.json({ error: { message: DONOR.name } }, { status: 403 });
    const w = stripeOnly();
    expect(await w.run()).toBe("failed");
    expect(w.row().stripe.problem).toBe("The Stripe key may not read the balance: set Balance to Read on the key.");
  });
});

describe("the month turns at midnight on the 1st, Manila time", () => {
  test("its bounds are the ones the card uses", () => {
    for (const month of ["2026-12", "2027-01", "2027-02"]) {
      const { from, to } = monthBounds(month);
      expect([from - 1, from, to - 1, to].map(fundMonth).map((m) => m === month)).toEqual([false, true, true, false]);
    }
  });

  test("a payment a second before counts for the old month, one at midnight for the new", async () => {
    const edge = (id: string, created: string) => tip({ id, amount: 13012, net: 13012, created });
    fake.state.tips = [edge("new", "2026-12-31T16:00:00Z"), edge("old", "2026-12-31T15:59:59Z")];
    fake.state.members = [[pledge(200, "2026-12-31T15:59:59.000+00:00"), pledge(700, "2026-12-31T16:00:00.000+00:00")]];
    const w = world();
    await w.run(Date.parse("2026-12-31T15:58:00Z"));
    expect(w.row()).toMatchObject({ month: "2026-12", stripe: { total: { gross: 100 } }, patreon: { total: { gross: 2 } } });
    // Two minutes past midnight: the new month is due at once, though the last read was minutes ago.
    expect(await w.run(Date.parse("2026-12-31T16:02:00Z"))).toBe("read");
    expect(w.row()).toMatchObject({ month: "2027-01", stripe: { total: { gross: 100 } }, patreon: { total: { gross: 7 } } });
  });

  test("last month's figures count for nothing once a new month starts", async () => {
    const w = world();
    await w.run();
    expect(await w.figures(Date.parse("2026-12-31T16:00:00Z"))).toEqual({ amount: 0, complete: false });
  });
});

describe("Patreon", () => {
  const read = async () => {
    const w = world();
    await w.run();
    return w.row().patreon;
  };

  test("reads every page", async () => {
    fake.state.membersPerPage = 1;
    expect((await read()).total).toMatchObject({ gross: 19, payments: 4 });
  });

  test("only money really paid counts", async () => {
    const at = "2026-12-02T00:00:00.000+00:00";
    const unpaid = ["Declined", "Deleted", "Pending", "Refunded", "Fraud", "Refunded by Patreon", "Other", "Free Trial", null];
    fake.state.members = [
      unpaid.map((payment_status) => pledge(900, at, { payment_status })),
      [pledge(500, at), pledge(400, at, { payment_status: "Refund Declined" }), pledge(500, at, { type: "pledge_delete" })],
    ];
    expect((await read()).total).toMatchObject({ gross: 9, payments: 2, skipped: [] });
  });

  test("part refunds and tier changes are left out and said, not guessed", async () => {
    const at = "2026-12-02T00:00:00.000+00:00";
    fake.state.members = [
      [pledge(500, at, { payment_status: "Partially Refunded" })],
      [pledge(1000, at, { type: "pledge_upgrade" })],
      [pledge(100, at)],
    ];
    expect((await read()).total).toMatchObject({
      gross: 1,
      payments: 1,
      skipped: [
        { why: "partRefund", currency: "USD", cents: 500, count: 1 },
        { why: "upgrade", currency: "USD", cents: 1000, count: 1 },
      ],
    });
  });

  test("a first payment written as both the start and a charge counts once", async () => {
    const start = pledge(500, "2026-12-02T00:00:00.000+00:00", { type: "pledge_start" });
    fake.state.members = [[start, pledge(500, "2026-12-02T00:00:03.000+00:00")], [start]];
    expect((await read()).total).toMatchObject({ gross: 10, payments: 2 });
  });

  test("a spent token is renewed once, and the new pair, not the old, is used after a restart", async () => {
    fake.state.access = "something-newer";
    const w = world();
    expect(await w.run()).toBe("read");
    expect(fake.state.renewals).toBe(1);
    expect(w.row().patreon.total).toMatchObject({ gross: 19 });
    expect(await w.run(DEC + HOUR)).toBe("read");
    expect(fake.state.renewals).toBe(1);
    // And once more when that pair is spent in turn.
    fake.state.access = "newer-still";
    expect(await w.run(DEC + 2 * HOUR)).toBe("read");
    expect(fake.state.renewals).toBe(2);
  });

  test("the renewed pair is not readable in the database, and new tokens on the server win over it", async () => {
    fake.state.access = "something-newer";
    const w = world();
    await w.run();
    expect(JSON.stringify(w.rows.get(TOKENS_KEY))).not.toContain("renewed");
    Object.assign(fake.state, { access: "pasted", refresh: "pasted-refresh" });
    w.env = { ...ENV, SERVER_FUND_PATREON_ACCESS_TOKEN: "pasted", SERVER_FUND_PATREON_REFRESH_TOKEN: "pasted-refresh" };
    expect(await w.run(DEC + HOUR)).toBe("read");
    expect(fake.state.renewals).toBe(1);
  });

  test("a renewed pair the database refuses is kept and saved at the next try", async () => {
    fake.state.access = "something-newer";
    const w = world();
    w.refuseWritesTo(TOKENS_KEY);
    expect(await w.run()).toBe("failed");
    expect(w.row().patreon.problem).toContain("could not be saved yet");
    w.refuseWritesTo(null);
    expect(await w.run(DEC + HOUR)).toBe("read");
    expect(w.rows.has(TOKENS_KEY)).toBe(true);
    expect(fake.state.renewals).toBe(1);
  });

  test("tokens Patreon refuses: the dashboard says to copy new ones", async () => {
    Object.assign(fake.state, { access: "gone", refresh: "gone" });
    expect(await read()).toMatchObject({
      total: null,
      problem: "Patreon refused the tokens: copy new ones from the Patreon client page to the server.",
    });
  });
});

describe("Patreon payments in other currencies", () => {
  const AT = "2026-12-02T00:00:00.000+00:00";
  const inCurrency = (currency_code: string, cents = 1000, at = AT) => [pledge(cents, at, { currency_code })];
  const ratesAsked = () => fake.state.requests.filter(({ path }) => path.startsWith("/ecb"));
  const totalOf = (w: ReturnType<typeof world>) => w.row().patreon.total!;

  test("December 2026 as it was: $25 and EUR 13.50 are about $31.59 (Patreon's page: $31.41)", async () => {
    fake.state.members = realDecember();
    const w = world();
    expect(await w.run()).toBe("read");
    // EUR 9.00 at the Tuesday's 1.07, EUR 4.50 on a Sunday at the Friday's 1.08.
    expect(totalOf(w)).toEqual({
      amount: 31.59,
      gross: 39.49,
      payments: 5,
      skipped: [],
      converted: [{ currency: "EUR", cents: 1350, dollars: 14.49, count: 2 }],
    });
  });

  test("another currency goes through the euro", async () => {
    fake.state.members = [inCurrency("GBP")];
    const w = world();
    await w.run();
    expect(totalOf(w)).toMatchObject({ gross: 13.38, converted: [{ currency: "GBP", dollars: 13.38 }] });
  });

  test("the bank is asked for its public file, with nothing about us, and once a day", async () => {
    fake.state.members = realDecember();
    const w = world();
    for (let hour = 0; hour < 24; hour++) await w.run(DEC + hour * HOUR);
    expect(ratesAsked()).toHaveLength(2);
    const [asked] = ratesAsked();
    expect(asked!.query.size).toBe(0);
    expect(asked!.headers.get("Authorization")).toBeNull();
  });

  test("only dollars: the bank is not asked", async () => {
    await world().run();
    expect(ratesAsked()).toHaveLength(0);
  });

  test("today's rate does not move an older payment", async () => {
    fake.state.members = realDecember();
    const w = world();
    await w.run();
    fake.state.rates["2026-12-28"] = { USD: 9, JPY: 1, GBP: 1 };
    await w.run(DEC + 100 * HOUR);
    expect(ratesAsked()).toHaveLength(2);
    expect(totalOf(w).gross).toBe(39.49);
  });

  test("a currency the bank does not give, or no rate within a week: left out and said", async () => {
    fake.state.members = [inCurrency("TWD"), inCurrency("EUR", 700, "2026-12-23T00:00:00.000+00:00"), [pledge(100, AT)]];
    delete fake.state.rates["2026-12-24"];
    const w = world();
    expect(await w.run()).toBe("read");
    expect(totalOf(w)).toMatchObject({
      gross: 1,
      converted: [],
      skipped: [
        { why: "noRate", currency: "TWD", cents: 1000, count: 1 },
        { why: "noRate", currency: "EUR", cents: 700, count: 1 },
      ],
    });
  });

  test("a currency without cents is left out and said: Patreon does not say what its amount means", async () => {
    fake.state.members = [inCurrency("JPY", 500), inCurrency("KRW", 9000)];
    const w = world();
    await w.run();
    expect(totalOf(w)).toMatchObject({
      gross: 0,
      skipped: [
        { why: "noCents", currency: "JPY", cents: 500, count: 1 },
        { why: "noCents", currency: "KRW", cents: 9000, count: 1 },
      ],
    });
    expect(ratesAsked()).toHaveLength(0);
  });

  const bad: Record<string, () => Response> = {
    "an error": () => new Response("no", { status: 500 }),
    "a web page": () => new Response("<h1>Sorry</h1>"),
    "a rate that is no number": () => new Response(`<Cube><Cube time="2026-12-24"><Cube currency="USD" rate="N/A"/></Cube></Cube>`),
    "a rate of zero": () => new Response(`<Cube><Cube time="2026-12-24"><Cube currency="USD" rate="0"/></Cube></Cube>`),
    "no dollars": () => new Response(`<Cube><Cube time="2026-12-24"><Cube currency="JPY" rate="170"/></Cube></Cube>`),
    "a redirect": () => Response.redirect("http://127.0.0.1:1/elsewhere"),
  };
  for (const [name, answer] of Object.entries(bad)) {
    test(`rates answered with ${name}: the read goes on, the euros are left out, or use the last good rates`, async () => {
      fake.state.members = realDecember();
      fake.state.ratesAnswer = answer;
      const w = world();
      expect(await w.run()).toBe("read");
      expect(totalOf(w)).toMatchObject({ gross: 25, skipped: [{ why: "noRate", currency: "EUR", cents: 1350, count: 2 }] });

      fake.state.ratesAnswer = null;
      await w.run(DEC + HOUR);
      fake.state.ratesAnswer = answer;
      await w.run(DEC + 30 * HOUR);
      expect(totalOf(w)).toMatchObject({ gross: 39.49, skipped: [] });
    });
  }

  test("figures stored before patch 13.2 still read", async () => {
    const w = world();
    const total = { amount: 23, gross: 25, payments: 3, skipped: [{ why: "currency", currency: "EUR", cents: 1350, count: 2 }] };
    const source = { total, readAt: null, problem: null, problemAt: null };
    w.rows.set(AUTO_KEY, { month: "2026-12", patreon: source, stripe: source });
    expect((await loadAutoFund(w.em, { fresh: true, now: DEC })).patreon).toEqual(source as never);
    expect(await w.figures()).toEqual({ amount: 46, complete: true });
  });
});

describe("a failed read", () => {
  const odd: Record<string, () => Response | Promise<Response>> = {
    "an error": () => Response.json({ message: DONOR.email }, { status: 500 }),
    "a web page": () => new Response(`<h1>${DONOR.name}</h1>`),
    "nothing": () => new Response(null),
    "null": () => Response.json(null),
    "another shape": () => Response.json({ data: { donor: DONOR.name } }),
    "a broken entry": () => Response.json({ data: [{ reporting_category: "charge", net: DONOR.name }], has_more: false }),
    "a redirect": () => Response.redirect("http://127.0.0.1:1/elsewhere"),
  };
  for (const [name, answer] of Object.entries(odd)) {
    test(`${name}: this month's last good figures stay, the problem is noted, the other source goes on`, async () => {
      const w = world();
      await w.run();
      fake.state.stripeAnswer = answer;
      fake.state.members.push([pledge(100, "2026-12-25T00:00:00.000+00:00")]);
      expect(await w.run(DEC + HOUR)).toBe("failed");
      const { stripe, patreon } = w.row();
      expect(stripe.total).toMatchObject({ amount: 22.01 });
      expect(stripe.readAt).toBe(new Date(DEC).toISOString());
      expect(stripe.problem).toBeTruthy();
      expect(stripe.problemAt).toBe(new Date(DEC + HOUR).toISOString());
      expect(patreon).toMatchObject({ total: { gross: 20 }, problem: null });
      expect(await w.figures()).toMatchObject({ complete: true });

      // Tried again after 15 minutes; a good read clears the problem.
      fake.state.stripeAnswer = null;
      expect(await w.run(DEC + HOUR + 10 * 60_000)).toBe("not due");
      expect(await w.run(DEC + HOUR + 16 * 60_000)).toBe("read");
      expect(w.row().stripe.problem).toBeNull();
    });
  }

  test("no good read yet this month: the figures say they are not complete", async () => {
    fake.state.stripeAnswer = odd["an error"]!;
    fake.state.patreonAnswer = odd["an error"]!;
    const w = world();
    expect(await w.run()).toBe("failed");
    expect(await w.figures()).toEqual({ amount: 0, complete: false });
  });

  test("the database away: nothing is asked and nothing is lost", async () => {
    const w = world();
    w.setDbDown(true);
    await expect(w.run()).rejects.toThrow("database away");
    expect(fake.state.requests).toHaveLength(0);
  });
});

describe("when it reads", () => {
  test("once an hour across server processes", async () => {
    const w = world();
    expect(await Promise.all([w.run(), w.run()])).toEqual(["read", "not due"]);
    expect(await w.run(DEC + READ_EVERY_MS - 1)).toBe("not due");
    expect(await w.run(DEC + READ_EVERY_MS)).toBe("read");
    expect([...w.claims.keys()]).toEqual([claimKey("2026-12")]);
  });

  test("no keys: asks nobody, stores nothing, and the dashboard is told of no figures", async () => {
    const w = world(NO_KEYS);
    expect(await w.run()).toBe("off");
    expect(fake.state.requests).toHaveLength(0);
    expect(w.rows.size + w.claims.size).toBe(0);
    expect(await w.figures()).toBeNull();
  });

  test("half of Patreon's keys: Stripe is read, Patreon's missing setting is named", async () => {
    const { SERVER_FUND_PATREON_REFRESH_TOKEN: _, ...half } = ENV;
    const w = world(half);
    expect(await w.run()).toBe("read");
    expect(fake.state.requests.every(({ path }) => path.startsWith("/stripe"))).toBe(true);
    expect(await w.figures()).toEqual({ amount: 22.01, complete: false });
    expect(sourcePanels(w.row(), w.config())[0]).toMatchObject({
      id: "patreon",
      state: "wrong",
      problem: "Not set on the server: SERVER_FUND_PATREON_REFRESH_TOKEN.",
    });
  });
});

describe("no donor details, no keys", () => {
  test("asks Patreon for no field of the member and never for the user", async () => {
    await world().run();
    const members = fake.state.requests.find(({ path }) => path.endsWith("/members"))!;
    expect(members.query.get("include")).toBe("pledge_history");
    expect([...members.query.keys()].filter((name) => name.startsWith("fields"))).toEqual(["fields[pledge-event]"]);
  });

  test("none is stored, logged or given to the dashboard, on a good read or a failed one", async () => {
    fake.state.access = "something-newer";
    fake.state.members = realDecember();
    const w = world();
    await w.run();
    fake.state.stripeAnswer = () => Response.json({ error: DONOR }, { status: 400 });
    fake.state.patreonAnswer = () => Response.json(DONOR);
    await w.run(DEC + HOUR);
    const kept = JSON.stringify([[...w.rows], logged, sourcePanels(w.row(), w.config())]);
    expect(logged.length).toBeGreaterThan(0);
    for (const secret of [...Object.values(DONOR), "Dana", "txn_", "ch_secret", "member-", "event-", "rk_test", "access-", "refresh-", '"secret"']) {
      expect(kept).not.toContain(secret);
    }
  });
});
