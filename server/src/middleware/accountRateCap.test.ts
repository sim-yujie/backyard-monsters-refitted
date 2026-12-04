import { afterEach, describe, expect, mock, test } from "bun:test";
import JWT from "jsonwebtoken";

/**
 * One budget for everything a signed-in account sends (`accountRateCap.ts`):
 * a minute, an hour and a UTC day, each far above the heaviest real player,
 * answered with the routes' usual 429 once spent, before the route runs.
 */

const SECRET = "test-secret";
const EMAIL = "player@example.com";
const TOKEN = JWT.sign({ user: { email: EMAIL, discordId: null, sessionType: "game" } }, SECRET);

mock.module("../server.js", () => ({
  postgres: { em: { findOne: async () => ({ userid: 42, email: EMAIL, banned: false }) } },
  redis: { get: async () => TOKEN },
}));
const warnings: unknown[] = [];
mock.module("../utils/logger.js", () => ({
  logger: { warn: mock((...args: unknown[]) => void warnings.push(args)), error: mock(() => {}), info: mock(() => {}), debug: mock(() => {}) },
}));

const { AccountRateCap, DEFAULT_ACCOUNT_RATE_BUDGETS, accountRateBudgetsFrom, useAccountRateCap } = await import(
  "./accountRateCap.js"
);
const { verifyUserAuth } = await import("./auth.js");

// 29 Nov 2026 05:00:00 UTC, on a minute, hour and day boundary's inside.
const T = Date.UTC(2026, 10, 29, 5, 0, 0);

const spend = (cap: InstanceType<typeof AccountRateCap>, userid: number, n: number, at: number) => {
  let refused = 0;
  for (let i = 0; i < n; i++) if (cap.take(userid, at)) refused++;
  return refused;
};

describe("the account rate cap's windows", () => {
  test("a minute's budget, then refused until the next minute, which starts again", () => {
    const cap = new AccountRateCap({ minute: 5, hour: 100, day: 1000 });
    expect(spend(cap, 1, 5, T + 1_000)).toBe(0);
    expect(cap.take(1, T + 59_000)).toMatchObject({ window: "minute", budget: 5, retryAt: T + 60_000 });
    expect(cap.take(1, T + 60_000)).toBeNull();
  });

  test("each account counts on its own", () => {
    const cap = new AccountRateCap({ minute: 5, hour: 100, day: 1000 });
    spend(cap, 1, 6, T);
    expect(cap.take(2, T)).toBeNull();
  });

  test("an hour's budget holds across minutes; a day's across hours", () => {
    const cap = new AccountRateCap({ minute: 50, hour: 100, day: 150 });
    expect(spend(cap, 1, 50, T)).toBe(0);
    expect(spend(cap, 1, 50, T + 60_000)).toBe(0);
    expect(cap.take(1, T + 120_000)).toMatchObject({ window: "hour", retryAt: T + 3_600_000 });
    expect(spend(cap, 1, 49, T + 3_600_000)).toBe(0);
    expect(cap.take(1, T + 3_660_000)).toMatchObject({ window: "day", retryAt: Date.UTC(2026, 10, 30) });
    expect(cap.take(1, Date.UTC(2026, 10, 30))).toBeNull();
  });

  test("a flood is logged once a window, not once a request", () => {
    warnings.length = 0;
    const cap = new AccountRateCap({ minute: 2, hour: 100, day: 1000 });
    spend(cap, 7, 50, T);
    expect(warnings).toHaveLength(1);
    spend(cap, 7, 50, T + 60_000);
    expect(warnings).toHaveLength(2);
  });

  test("a new UTC day forgets the accounts last seen the day before", () => {
    const cap = new AccountRateCap(DEFAULT_ACCOUNT_RATE_BUDGETS);
    for (let userid = 1; userid <= 100; userid++) cap.take(userid, T);
    expect(cap.size).toBe(100);
    cap.take(1, Date.UTC(2026, 10, 30, 0, 0, 1));
    expect(cap.size).toBe(1);
  });

  test("the heaviest real day (28 Nov: 28,532 requests, 3,698 in the busiest hour) is never refused", () => {
    const cap = new AccountRateCap(DEFAULT_ACCOUNT_RATE_BUDGETS);
    // 3,698 in one hour, bunched into its first 10 minutes (370 a minute), then the rest of the day.
    let refused = 0;
    for (let minute = 0; minute < 10; minute++) refused += spend(cap, 9, 370, T + minute * 60_000);
    // The other 24,834 over 14 hours: 1,774 an hour, about 30 a minute.
    for (let hour = 1; hour < 15; hour++) {
      for (let minute = 0; minute < 60; minute++) refused += spend(cap, 9, minute < 34 ? 30 : 29, T + hour * 3_600_000 + minute * 60_000);
    }
    expect(refused).toBe(0);
  });

  test("the budgets: defaults, off, or minute,hour,day; anything else falls back to the defaults", () => {
    expect(DEFAULT_ACCOUNT_RATE_BUDGETS).toEqual({ minute: 600, hour: 10_000, day: 80_000 });
    expect(accountRateBudgetsFrom(undefined)).toEqual(DEFAULT_ACCOUNT_RATE_BUDGETS);
    expect(accountRateBudgetsFrom(" OFF ")).toBeNull();
    expect(accountRateBudgetsFrom("300, 5000, 40000")).toEqual({ minute: 300, hour: 5_000, day: 40_000 });
    expect(accountRateBudgetsFrom("300,5000")).toEqual(DEFAULT_ACCOUNT_RATE_BUDGETS);
    expect(accountRateBudgetsFrom("0,1,2")).toEqual(DEFAULT_ACCOUNT_RATE_BUDGETS);
  });
});

describe("verifyUserAuth with the cap", () => {
  const before = process.env.SECRET_KEY;
  afterEach(() => {
    process.env.SECRET_KEY = before;
    useAccountRateCap(new AccountRateCap(DEFAULT_ACCOUNT_RATE_BUDGETS));
  });

  const request = () => {
    const headers: Record<string, string> = {};
    const ctx = {
      headers: { authorization: `Bearer ${TOKEN}` },
      status: 404,
      body: undefined as unknown,
      set: (name: string, value: string) => void (headers[name] = value),
    } as Record<string, unknown>;
    return { ctx, headers };
  };

  test("within the budget the route runs; past it, a 429 with Retry-After and the route never runs", async () => {
    process.env.SECRET_KEY = SECRET;
    useAccountRateCap(new AccountRateCap({ minute: 2, hour: 100, day: 1000 }));
    const next = mock(async () => {});
    for (let i = 0; i < 2; i++) await verifyUserAuth(request().ctx as never, next);
    expect(next).toHaveBeenCalledTimes(2);

    const { ctx, headers } = request();
    await verifyUserAuth(ctx as never, next);
    expect(next).toHaveBeenCalledTimes(2);
    expect(ctx.status).toBe(429);
    expect(ctx.body).toEqual({ error: "Too many requests. Please slow down.", reason: "rateLimited" });
    const retry = Number(headers["Retry-After"]);
    expect(retry).toBeGreaterThanOrEqual(1);
    expect(retry).toBeLessThanOrEqual(60);
  });

  test("off: never refused", async () => {
    process.env.SECRET_KEY = SECRET;
    useAccountRateCap(null);
    const next = mock(async () => {});
    for (let i = 0; i < 700; i++) await verifyUserAuth(request().ctx as never, next);
    expect(next).toHaveBeenCalledTimes(700);
  });
});
