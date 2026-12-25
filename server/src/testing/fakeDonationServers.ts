/**
 * For tests: stand-ins for the parts of Patreon's API v2 and Stripe's API the
 * server fund reads (`services/serverFund/`), behind one `fetch` handler:
 * `/patreon/...` and `/stripe/...`. The answers have the shapes of the two
 * sites' docs, donor details included where the real ones would send them, so
 * a test can check that none are kept.
 */

export const DONOR = { name: "Dana Donor", email: "dana@donor.example", note: "Love the game, from Dana" };

/** December 2026: three Ko-fi tips, $26, settled as SGD 28.64 after fees = US$22.01. */
export const DECEMBER_RATE = 1.3012;
export const decemberTips = () => [
  tip({ id: "txn_3", amount: 1301, net: 1109, created: "2026-12-20T09:00:00Z" }),
  tip({ id: "txn_2", amount: 781, net: 640, created: "2026-12-11T09:00:00Z" }),
  tip({ id: "txn_1", amount: 1301, net: 1115, created: "2026-12-03T09:00:00Z" }),
];

export const tip = (
  entry: { id: string; amount: number; net: number; created: string } & Record<string, unknown>
): Record<string, unknown> => ({
  object: "balance_transaction",
  currency: "sgd",
  exchange_rate: DECEMBER_RATE,
  description: `Ko-fi tip from ${DONOR.name}: ${DONOR.note}`,
  fee: entry.amount - entry.net,
  reporting_category: "charge",
  source: "ch_secret",
  status: "available",
  type: "charge",
  ...entry,
  created: Date.parse(entry.created) / 1000,
});

export interface FakeEvent {
  amount_cents: number;
  currency_code: string;
  date: string;
  payment_status: string | null;
  type: string;
}

export const pledge = (amount_cents: number, date: string, rest: Partial<FakeEvent> = {}): FakeEvent => ({
  amount_cents,
  currency_code: "USD",
  date,
  payment_status: "Paid",
  type: "subscription",
  ...rest,
});

/** December 2026's Patreon: four members, $19. */
export const decemberPledges = (): FakeEvent[][] => [
  [pledge(1000, "2026-12-01T08:00:00.000+00:00"), pledge(1000, "2026-11-01T08:00:00.000+00:00")],
  [pledge(500, "2026-12-01T08:01:00.000+00:00")],
  [pledge(300, "2026-12-05T10:00:00.000+00:00", { type: "pledge_start" })],
  [pledge(100, "2026-12-09T10:00:00.000+00:00")],
];

const json = (body: unknown, status = 200): Response => Response.json(body, { status });

export const fakeDonationServers = () => {
  const state = {
    tips: decemberTips(),
    /** One list of events per member. */
    members: decemberPledges(),
    membersPerPage: 500,
    stripePage: 100,
    /** The Patreon pair that works now. */
    access: "access-1",
    refresh: "refresh-1",
    renewals: 0,
    /** Answers every request to a source this way instead. */
    patreonAnswer: null as (() => Response | Promise<Response>) | null,
    stripeAnswer: null as (() => Response | Promise<Response>) | null,
    requests: [] as { path: string; query: URLSearchParams; headers: Headers }[],
  };

  const patreon = async (path: string, url: URL, request: Request): Promise<Response> => {
    if (!request.headers.get("User-Agent")?.startsWith("ServerFund")) return json({ errors: [] }, 403);
    if (state.patreonAnswer) return state.patreonAnswer();
    if (path === "/api/oauth2/token" && request.method === "POST") {
      const form = new URLSearchParams(await request.text());
      const right =
        form.get("grant_type") === "refresh_token" &&
        form.get("refresh_token") === state.refresh &&
        form.get("client_id") === "client" &&
        form.get("client_secret") === "secret";
      if (!right) return json({ error: "invalid_grant" }, 400);
      state.renewals++;
      state.access = `renewed-access-${state.renewals}`;
      state.refresh = `renewed-refresh-${state.renewals}`;
      return json({ access_token: state.access, refresh_token: state.refresh, expires_in: 2678400, scope: "campaigns", token_type: "Bearer" });
    }
    if (request.headers.get("Authorization") !== `Bearer ${state.access}`) return json({ errors: [{ status: "401" }] }, 401);
    if (path === "/api/oauth2/v2/campaigns") return json({ data: [{ id: "77", type: "campaign", attributes: {} }] });
    if (path !== "/api/oauth2/v2/campaigns/77/members") return json({ errors: [] }, 404);

    const from = Number(url.searchParams.get("page[cursor]") ?? 0);
    const page = state.members.slice(from, from + state.membersPerPage);
    const fields = (url.searchParams.get("fields[pledge-event]") ?? "").split(",");
    const memberFields = url.searchParams.get("fields[member]");
    const id = (member: number, event: number) => `event-${from + member}-${event}`;
    const next = from + state.membersPerPage < state.members.length ? String(from + state.membersPerPage) : null;
    return json({
      data: page.map((events, m) => ({
        type: "member",
        id: `member-${from + m}`,
        // As the real API: a field of the member only when it was asked for.
        attributes: memberFields ? { full_name: DONOR.name, email: DONOR.email } : {},
        relationships: { pledge_history: { data: events.map((_, e) => ({ type: "pledge-event", id: id(m, e) })) } },
      })),
      included: page.flatMap((events, m) =>
        events.map((event, e) => ({
          type: "pledge-event",
          id: id(m, e),
          attributes: Object.fromEntries(Object.entries(event).filter(([name]) => fields.includes(name))),
        }))
      ),
      meta: { pagination: { cursors: { next }, total: state.members.length } },
    });
  };

  const stripe = (path: string, url: URL, request: Request): Response | Promise<Response> => {
    if (state.stripeAnswer) return state.stripeAnswer();
    if (request.headers.get("Authorization") !== "Bearer rk_test_fake") return json({ error: {} }, 401);
    if (path !== "/v1/balance_transactions") return json({ error: {} }, 404);
    const from = Number(url.searchParams.get("created[gte]"));
    const to = Number(url.searchParams.get("created[lt]"));
    const all = state.tips.filter((entry) => Number(entry["created"]) >= from && Number(entry["created"]) < to);
    const after = url.searchParams.get("starting_after");
    const start = after ? all.findIndex((entry) => entry["id"] === after) + 1 : 0;
    const data = all.slice(start, start + state.stripePage);
    return json({ object: "list", url: "/v1/balance_transactions", has_more: start + data.length < all.length, data });
  };

  const handle = (request: Request): Response | Promise<Response> => {
    const url = new URL(request.url);
    state.requests.push({ path: url.pathname, query: url.searchParams, headers: request.headers });
    if (url.pathname.startsWith("/patreon")) return patreon(url.pathname.slice("/patreon".length), url, request);
    if (url.pathname.startsWith("/stripe")) return stripe(url.pathname.slice("/stripe".length), url, request);
    return json({}, 404);
  };

  return { state, handle };
};
