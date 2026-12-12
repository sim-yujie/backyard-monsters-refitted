import { afterEach, describe, expect, mock, setSystemTime, test } from "bun:test";
import type { Context } from "koa";

import { memoryRedis } from "../../testing/memoryRedis.js";

/**
 * The invisible Turnstile check (owner, 12 Dec 2026, decisions 16-17):
 * `siteverify` asked with the secret, success, hostname and action checked,
 * every result counted per player and per day, nothing blocked; a missing
 * token is "missing", never a pass; no secret is "not configured"; the switch
 * off ignores reports. Cloudflare is never called: `fetch` is a stand-in.
 */

const redis = memoryRedis();
mock.module("../../server.js", () => ({ redis }));

const turnstile = await import("./playTurnstile.js");
const { setBotCheckSwitches, DEFAULT_SWITCHES } = await import("./botCheckSettings.js");
const { turnstileReport, turnstileStatus } = await import("../../controllers/maproom/turnstileCheck.js");
const { verifyPlayToken, recordPlayTurnstile, readPlayTurnstileDay, readPlayTurnstilePlayer, expectedHostnames, isTestSecret } = turnstile;

const USER = 2503;
const NOW = Date.parse("2026-12-12T14:05:00Z");
const PASS_SECRET = "1x0000000000000000000000000000000AA";
const FAIL_SECRET = "2x0000000000000000000000000000000AA";
const REAL_SECRET = "0x4AAAAAAAreal-secret-for-tests";
const HOSTS = ["play.bymrevamped.com"];

/** A stand-in for Cloudflare's siteverify: answers `body`, and keeps what it was sent. */
const siteverify = (body: unknown, status = 200) => {
  const calls: { url: string; form: URLSearchParams }[] = [];
  const fetcher = (async (url: string, init: { body: URLSearchParams }) => {
    calls.push({ url, form: init.body });
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  }) as unknown as typeof fetch;
  return { fetcher, calls };
};

afterEach(() => {
  redis.clear();
  setSystemTime();
  setBotCheckSwitches(DEFAULT_SWITCHES);
  delete process.env.TURNSTILE_INVISIBLE_SECRET_KEY;
});

describe("verifyPlayToken", () => {
  test("pass: success, our hostname, our action; the secret, token and address go to siteverify", async () => {
    const cf = siteverify({ success: true, hostname: "play.bymrevamped.com", action: "play", "error-codes": [] });
    const verdict = await verifyPlayToken("tok", "203.0.113.5", { secret: REAL_SECRET, fetcher: cf.fetcher, hostnames: HOSTS });
    expect(verdict).toEqual({ result: "pass", codes: [] });
    expect(cf.calls[0]!.url).toBe("https://challenges.cloudflare.com/turnstile/v0/siteverify");
    expect(Object.fromEntries(cf.calls[0]!.form)).toEqual({ secret: REAL_SECRET, response: "tok", remoteip: "203.0.113.5" });
  });

  test("fail: Cloudflare says no (bad, spent or expired token), with its codes", async () => {
    const cf = siteverify({ success: false, "error-codes": ["timeout-or-duplicate"] });
    expect(await verifyPlayToken("tok", undefined, { secret: REAL_SECRET, fetcher: cf.fetcher, hostnames: HOSTS })).toEqual({
      result: "fail",
      codes: ["timeout-or-duplicate"],
    });
  });

  test("fail: a good token for another site or another action", async () => {
    const other = siteverify({ success: true, hostname: "evil.example", action: "play" });
    expect(await verifyPlayToken("tok", undefined, { secret: REAL_SECRET, fetcher: other.fetcher, hostnames: HOSTS })).toEqual({
      result: "fail",
      codes: ["hostname-mismatch:evil.example"],
    });
    const signup = siteverify({ success: true, hostname: "play.bymrevamped.com", action: "signup" });
    expect(await verifyPlayToken("tok", undefined, { secret: REAL_SECRET, fetcher: signup.fetcher, hostnames: HOSTS })).toEqual({
      result: "fail",
      codes: ["action-mismatch:signup"],
    });
  });

  test("missing: no token, an empty one or not a string, and Cloudflare is not asked; never a pass", async () => {
    const cf = siteverify({ success: true, hostname: "play.bymrevamped.com", action: "play" });
    for (const token of [undefined, null, "", 42, { token: "x" }]) {
      expect(await verifyPlayToken(token, undefined, { secret: REAL_SECRET, fetcher: cf.fetcher, hostnames: HOSTS })).toEqual({
        result: "missing",
        codes: [],
      });
    }
    expect(cf.calls).toEqual([]);
    expect((await verifyPlayToken("x".repeat(3000), undefined, { secret: REAL_SECRET, fetcher: cf.fetcher })).result).toBe("fail");
  });

  test("not configured: no secret key, nothing is sent", async () => {
    const cf = siteverify({ success: true });
    expect(await verifyPlayToken("tok", undefined, { secret: null, fetcher: cf.fetcher })).toEqual({ result: "notConfigured", codes: [] });
    expect(cf.calls).toEqual([]);
    expect(turnstile.playTurnstileSecret({})).toBeNull();
    expect(turnstile.playTurnstileSecret({ TURNSTILE_INVISIBLE_SECRET_KEY: "  " })).toBeNull();
  });

  test("error: Cloudflare down, an HTTP error, or our own bad secret; never the player's fault", async () => {
    const down = (async () => {
      throw new Error("connect ECONNREFUSED");
    }) as unknown as typeof fetch;
    expect(await verifyPlayToken("tok", undefined, { secret: REAL_SECRET, fetcher: down })).toEqual({ result: "error", codes: ["unreachable"] });
    expect(await verifyPlayToken("tok", undefined, { secret: REAL_SECRET, fetcher: siteverify({}, 503).fetcher })).toEqual({
      result: "error",
      codes: ["http-503"],
    });
    const bad = siteverify({ success: false, "error-codes": ["invalid-input-secret"] });
    expect(await verifyPlayToken("tok", undefined, { secret: REAL_SECRET, fetcher: bad.fetcher })).toEqual({
      result: "error",
      codes: ["invalid-input-secret"],
    });
  });

  test("Cloudflare's test secrets: their answers name example.com and no action, which are not held against them", async () => {
    expect(isTestSecret(PASS_SECRET)).toBe(true);
    expect(isTestSecret(FAIL_SECRET)).toBe(true);
    expect(isTestSecret(REAL_SECRET)).toBe(false);
    const ok = siteverify({ success: true, hostname: "example.com", "error-codes": [] });
    expect((await verifyPlayToken("XXXX.DUMMY.TOKEN.XXXX", undefined, { secret: PASS_SECRET, fetcher: ok.fetcher, hostnames: HOSTS })).result).toBe("pass");
    const no = siteverify({ success: false, "error-codes": ["invalid-input-response"] });
    expect(await verifyPlayToken("XXXX.DUMMY.TOKEN.XXXX", undefined, { secret: FAIL_SECRET, fetcher: no.fetcher, hostnames: HOSTS })).toEqual({
      result: "fail",
      codes: ["invalid-input-response"],
    });
  });

  test("the hostnames: the env list, else WEB_URL and CORS_ORIGINS; none known, not checked", async () => {
    expect(expectedHostnames({ TURNSTILE_INVISIBLE_HOSTNAMES: "a.com, B.com" })).toEqual(["a.com", "b.com"]);
    expect(expectedHostnames({ WEB_URL: "https://play.bymrevamped.com", CORS_ORIGINS: "https://x.vercel.app,nonsense" })).toEqual([
      "play.bymrevamped.com",
      "x.vercel.app",
    ]);
    expect(expectedHostnames({})).toEqual([]);
    const cf = siteverify({ success: true, hostname: "anything.example", action: "play" });
    expect((await verifyPlayToken("tok", undefined, { secret: REAL_SECRET, fetcher: cf.fetcher, hostnames: [] })).result).toBe("pass");
  });
});

describe("the counts", () => {
  test("each result is counted per player for the day and in all, with the last fail's time and codes", async () => {
    await recordPlayTurnstile(USER, { result: "pass", codes: [] }, NOW);
    await recordPlayTurnstile(USER, { result: "pass", codes: [] }, NOW + 1000);
    await recordPlayTurnstile(USER, { result: "fail", codes: ["invalid-input-response"] }, NOW + 2000);
    await recordPlayTurnstile(USER, { result: "missing", codes: [] }, NOW + 3000, "timeout");
    await recordPlayTurnstile(USER, { result: "error", codes: ["unreachable"] }, NOW + 4000);
    await recordPlayTurnstile(2504, { result: "notConfigured", codes: [] }, NOW);

    const day = await readPlayTurnstileDay("2026-12-12");
    expect(day[String(USER)]).toEqual({
      pass: 2,
      fail: 1,
      error: 1,
      missing: 1,
      notConfigured: 0,
      lastFailAt: Math.floor((NOW + 2000) / 1000),
      lastCodes: "unreachable",
    });
    expect(day["2504"]).toMatchObject({ pass: 0, notConfigured: 1, lastFailAt: null });
    expect(await readPlayTurnstileDay("2026-12-11")).toEqual({});
    expect((await readPlayTurnstilePlayer(USER)).pass).toBe(2);
    expect(await redis.ttl(turnstile.dayKey("2026-12-12"))).toBe(turnstile.DAY_TTL_SECONDS);
    expect(await redis.ttl(turnstile.playerKey(USER))).toBe(turnstile.PLAYER_TTL_SECONDS);
  });

  test("a missing token keeps the client's reason, marked as the client's", async () => {
    await recordPlayTurnstile(USER, { result: "missing", codes: [] }, NOW, "script-not-loaded");
    expect((await readPlayTurnstileDay("2026-12-12"))[String(USER)]!.lastCodes).toBe("client:script-not-loaded");
  });
});

describe("the routes", () => {
  const call = async (controller: typeof turnstileReport, body: unknown) => {
    const headers: Record<string, string> = {};
    const ctx = {
      request: { body },
      ip: "203.0.113.9",
      authUser: { userid: USER },
      set: (k: string, v: string) => {
        headers[k] = v;
      },
    } as unknown as Context;
    await controller(ctx, async () => {});
    return { status: ctx.status, body: ctx.body as Record<string, unknown>, headers };
  };

  const withFetch = async (answer: unknown, run: (calls: { form: URLSearchParams }[]) => Promise<void>) => {
    const real = globalThis.fetch;
    const cf = siteverify(answer);
    globalThis.fetch = cf.fetcher;
    try {
      await run(cf.calls);
    } finally {
      globalThis.fetch = real;
    }
  };

  test("status says whether the switch is on", async () => {
    expect((await call(turnstileStatus, {})).body).toEqual({ error: 0, on: true });
    setBotCheckSwitches({ ...DEFAULT_SWITCHES, turnstile: false });
    expect((await call(turnstileStatus, {})).body).toEqual({ error: 0, on: false });
  });

  test("pass and fail are counted, and the answer never says which", async () => {
    setSystemTime(new Date(NOW));
    process.env.TURNSTILE_INVISIBLE_SECRET_KEY = PASS_SECRET;
    await withFetch({ success: true, hostname: "example.com" }, async (calls) => {
      expect((await call(turnstileReport, { token: "XXXX.DUMMY.TOKEN.XXXX" })).body).toEqual({ error: 0, on: true });
      expect(calls[0]!.form.get("remoteip")).toBe("203.0.113.9");
    });
    process.env.TURNSTILE_INVISIBLE_SECRET_KEY = FAIL_SECRET;
    await withFetch({ success: false, "error-codes": ["invalid-input-response"] }, async () => {
      expect((await call(turnstileReport, { token: "XXXX.DUMMY.TOKEN.XXXX" })).body).toEqual({ error: 0, on: true });
    });
    expect((await readPlayTurnstileDay("2026-12-12"))[String(USER)]).toMatchObject({ pass: 1, fail: 1, lastCodes: "invalid-input-response" });
  });

  test("no token is counted missing, even when the client says it had no site key", async () => {
    setSystemTime(new Date(NOW));
    process.env.TURNSTILE_INVISIBLE_SECRET_KEY = PASS_SECRET;
    await withFetch({ success: true }, async (calls) => {
      await call(turnstileReport, { reason: "no-site-key" });
      await call(turnstileReport, null);
      await call(turnstileReport, { token: 7, reason: "<script>" });
      expect(calls).toEqual([]);
    });
    expect((await readPlayTurnstileDay("2026-12-12"))[String(USER)]).toMatchObject({ pass: 0, missing: 3 });
  });

  test("no secret on this server: counted as not configured, Cloudflare never called", async () => {
    setSystemTime(new Date(NOW));
    await withFetch({ success: true }, async (calls) => {
      expect((await call(turnstileReport, { token: "tok" })).body).toEqual({ error: 0, on: true });
      expect(calls).toEqual([]);
    });
    expect((await readPlayTurnstileDay("2026-12-12"))[String(USER)]).toMatchObject({ pass: 0, notConfigured: 1 });
  });

  test("switch off: the report is ignored, nothing is counted or sent", async () => {
    setSystemTime(new Date(NOW));
    setBotCheckSwitches({ ...DEFAULT_SWITCHES, turnstile: false });
    process.env.TURNSTILE_INVISIBLE_SECRET_KEY = PASS_SECRET;
    await withFetch({ success: true }, async (calls) => {
      expect((await call(turnstileReport, { token: "tok" })).body).toEqual({ error: 0, on: false });
      expect(calls).toEqual([]);
    });
    expect(await readPlayTurnstileDay("2026-12-12")).toEqual({});
  });
});
