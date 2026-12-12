import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import JWT from "jsonwebtoken";
import type { Context } from "koa";

import { memoryRedis } from "../../testing/memoryRedis.js";

/**
 * The stronger bot checks (owner, 12 Dec 2026) through the real sign-in
 * middleware and real-action tracker, over an in-memory Redis:
 *
 * - decision 4: while a picture check waits, every real action is refused by
 *   the server with `reason: "checkFirst"` before its route runs; looking
 *   around, the check itself, an attack's save and the like still pass; a
 *   solve lifts the pause; a check sent from the dashboard pauses the same;
 * - decision 5: the 12th hour of play in a UTC day raises a check through
 *   the tracker, logged with rule `longday`;
 * - decisions 6 and 7: a script-flagged browser is signed out on the live
 *   game, logged, and never on a local server.
 */

const redis = memoryRedis();
const SECRET = "pause-test-secret";
const EMAIL = "yardtester@test.com";
const USER = 2503;
const user = { userid: USER, email: EMAIL, username: "yardtester", banned: false };

mock.module("../../server.js", () => ({
  postgres: {
    em: {
      findOne: async () => user,
      populate: async () => {},
      execute: async () => [{ userid: USER, username: "yardtester" }],
    },
  },
  redis,
}));

const { verifyUserAuth } = await import("../../middleware/auth.js");
const { realActionTracker } = await import("../../middleware/realAction.js");
const { botCheck, botCheckAnswer } = await import("../../controllers/maproom/botCheck.js");
const { raiseCheck } = await import("./botChallenge.js");
const { readBotCheckLog } = await import("./botCheckLog.js");
const { setBotCheckSwitches, DEFAULT_SWITCHES } = await import("./botCheckSettings.js");
const { forgetMarkedHours } = await import("./longDay.js");
const { forgetScriptFlagLogs, SCRIPT_FLAG_HEADER } = await import("./scriptFlag.js");
const { pausedByCheck, CHECK_PAUSE_EXEMPT } = await import("./checkGate.js");
const { REAL_ACTION_ROUTES, NOT_REAL_ACTION_ROUTES } = await import("./realActions.js");
const { sendBotCheck } = await import("../suspicious/botCheckAdmin.js");
const { ClientSafeError } = await import("../../middleware/clientSafeError.js");

const token = JWT.sign({ user: { email: EMAIL, discordId: null, sessionType: "game" } }, SECRET);
const saved: Record<string, string | undefined> = {};
const ENV_KEYS = ["ENV", "NODE_ENV", "SECRET_KEY", "SCRIPT_FLAG_BLOCK", "ACCOUNT_RATE_CAP"];

beforeEach(async () => {
  for (const key of ENV_KEYS) saved[key] = process.env[key];
  process.env.SECRET_KEY = SECRET;
  process.env.ENV = "local";
  process.env.ACCOUNT_RATE_CAP = "off";
  delete process.env.NODE_ENV;
  delete process.env.SCRIPT_FLAG_BLOCK;
  await redis.set(`user-token:game:${EMAIL}`, token);
  setBotCheckSwitches(DEFAULT_SWITCHES);
  forgetMarkedHours();
  forgetScriptFlagLogs();
});

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
  redis.clear();
});

type Body = Record<string, unknown>;
interface Sent {
  ran: boolean;
  status: number;
  body: Body | undefined;
  error: InstanceType<typeof ClientSafeError> | null;
}

/** One request through the sign-in middleware (as the router runs it) and the tracker. */
const request = async (
  route: string,
  { body = {}, headers = {}, handler }: { body?: Body; headers?: Record<string, string>; handler?: (ctx: Context) => Promise<void> | void } = {}
): Promise<Sent> => {
  const all: Record<string, string> = { authorization: `Bearer ${token}`, ...headers };
  let ran = false;
  const ctx = {
    method: "POST",
    _matchedRoute: route,
    headers: all,
    get: (name: string) => all[name.toLowerCase()] ?? "",
    request: { body },
    status: 404,
    body: undefined as unknown,
  } as unknown as Context;
  let error: InstanceType<typeof ClientSafeError> | null = null;
  try {
    await realActionTracker()(ctx, () =>
      verifyUserAuth(ctx, async () => {
        ran = true;
        if (handler) await handler(ctx);
        else {
          ctx.status = 200;
          ctx.body = { error: 0 };
        }
      })
    );
  } catch (err) {
    if (!(err instanceof ClientSafeError)) throw err;
    error = err;
  }
  return { ran, status: error?.status ?? ctx.status, body: ctx.body as Body | undefined, error };
};

const BANK = "/api/:apiVersion/bm/yard/bank";
const UPGRADE = "/api/:apiVersion/bm/yard/upgrade";
const TRAIN = "/api/:apiVersion/bm/yard/academy/train";
const BUILD = "/api/:apiVersion/bm/yard/build";
const ATTACK_LOAD = "/api/:apiVersion/bm/base/load";
const STATE = "/api/:apiVersion/bm/yard/state";
const CHECK = "/api/:apiVersion/bm/presence/check";
const ANSWER = "/api/:apiVersion/bm/presence/check/answer";
const SETTINGS = "/api/:apiVersion/player/settings";

const pending = async () => (await redis.get(`presence-challenge:${USER}`)) !== null;

describe("which routes the check pauses", () => {
  test("every real action but the exempt ones; nothing else", () => {
    const ctx = (method: string, body: Body = {}) => ({ method, request: { body } }) as unknown as Context;
    for (const route of REAL_ACTION_ROUTES) {
      const key = `${route.method} ${route.path}`;
      if (CHECK_PAUSE_EXEMPT.has(key) || route.when) continue;
      expect(pausedByCheck(ctx(route.method), route.path)).toBe(true);
    }
    for (const key of CHECK_PAUSE_EXEMPT) {
      const [method, path] = key.split(" ");
      expect(pausedByCheck(ctx(method!), path)).toBe(false);
    }
    for (const key of NOT_REAL_ACTION_ROUTES) {
      const [method, path] = key.split(" ");
      expect(pausedByCheck(ctx(method!), path)).toBe(false);
    }
    // An attack load is paused; any other load (looking at a yard) is not.
    expect(pausedByCheck(ctx("POST", { type: "attack" }), ATTACK_LOAD)).toBe(true);
    expect(pausedByCheck(ctx("POST", { type: "build" }), ATTACK_LOAD)).toBe(false);
    expect(pausedByCheck(ctx("POST"), undefined)).toBe(false);
  });
});

describe("decision 4: an unsolved check pauses real actions", () => {
  test("refused with checkFirst before the route runs; reads, the check and Settings still work", async () => {
    await raiseCheck(USER, { rule: "dev", detail: "test" }, Math.floor(Date.now() / 1000));
    for (const route of [BANK, UPGRADE, TRAIN, BUILD]) {
      const sent = await request(route);
      expect(sent.ran).toBe(false);
      expect(sent.status).toBe(409);
      expect(sent.error?.message).toBe("Solve the picture check first.");
      expect(sent.error?.data).toEqual({ reason: "checkFirst" });
    }
    const attack = await request(ATTACK_LOAD, { body: { type: "attack" } });
    expect(attack.ran).toBe(false);
    for (const route of [STATE, SETTINGS]) expect((await request(route)).ran).toBe(true);
    const look = await request(ATTACK_LOAD, { body: { type: "build" } });
    expect(look.ran).toBe(true);
    // An attack already under way still lands.
    expect((await request("/base/save")).ran).toBe(true);
    // The check itself can be read and answered.
    const read = await request(CHECK, { handler: (ctx) => botCheck(ctx, async () => {}) });
    expect(read.ran).toBe(true);
    expect(read.body?.challenge).toBeDefined();
  });

  test("solving lifts the pause", async () => {
    await raiseCheck(USER, { rule: "dev", detail: "test" }, Math.floor(Date.now() / 1000));
    await request(CHECK, { handler: (ctx) => botCheck(ctx, async () => {}) });
    const stored = JSON.parse((await redis.get(`bot-check:challenge:${USER}`))!) as { id: string; spots: { x: number; y: number }[] };
    const solved = await request(ANSWER, {
      body: { challenge: stored.id, taps: stored.spots.map(({ x, y }) => [x, y]) },
      handler: (ctx) => botCheckAnswer(ctx, async () => {}),
    });
    expect(solved.body?.solved).toBe(true);
    expect(await pending()).toBe(false);
    const bank = await request(BANK);
    expect(bank.ran).toBe(true);
    expect(bank.status).toBe(200);
  });

  test("a check sent from the dashboard pauses the same", async () => {
    expect((await request(BANK)).ran).toBe(true);
    const em = { execute: async () => [{ userid: USER, username: "yardtester" }] };
    const sent = await sendBotCheck(em as never, redis, USER, 1, "test");
    expect(sent.outcome).toBe("sent");
    const bank = await request(BANK);
    expect(bank.ran).toBe(false);
    expect(bank.error?.data).toEqual({ reason: "checkFirst" });
  });

  test("with no check, nothing is refused and no check is read for a non-action", async () => {
    expect((await request(BANK)).status).toBe(200);
    expect((await request(STATE)).status).toBe(200);
  });
});

describe("decision 5: the long-day check through the tracker", () => {
  test("the 12th hour of real play in a UTC day raises a check, logged as longday", async () => {
    const day = Date.parse("2031-05-01T00:00:00Z");
    const realNow = Date.now;
    try {
      for (let h = 0; h < 12; h++) {
        Date.now = () => day + h * 3_600_000 + 60_000;
        const sent = await request(BANK);
        expect(sent.ran).toBe(true);
        expect(sent.body?.checkPending).toBe(h === 11 ? true : undefined);
      }
      Date.now = () => day + 12 * 3_600_000 + 60_000;
      expect((await request(BANK)).error?.data).toEqual({ reason: "checkFirst" });
    } finally {
      Date.now = realNow;
    }
    const [row] = await readBotCheckLog(1);
    expect(row).toMatchObject({ event: "trigger", rule: "longday", userid: USER });
    expect(row?.detail).toContain("12 hours of 2031-05-01");
  });

  test("off on the dashboard: no check", async () => {
    setBotCheckSwitches({ ...DEFAULT_SWITCHES, longDayChecks: false });
    const day = Date.parse("2031-05-01T00:00:00Z");
    const realNow = Date.now;
    try {
      for (let h = 0; h < 13; h++) {
        Date.now = () => day + h * 3_600_000 + 60_000;
        expect((await request(BANK)).body?.checkPending).toBeUndefined();
      }
    } finally {
      Date.now = realNow;
    }
    expect(await pending()).toBe(false);
  });
});

describe("decisions 6 and 7: the script flag", () => {
  const flagged = { [SCRIPT_FLAG_HEADER]: "wd=1" };

  test("a local server never blocks, flag or not", async () => {
    expect((await request(STATE, { headers: flagged })).ran).toBe(true);
    expect(await readBotCheckLog(10)).toEqual([]);
  });

  test("the live game signs a flagged browser out and logs it once per ten minutes", async () => {
    process.env.ENV = "production";
    const first = await request(STATE, { headers: { ...flagged, "user-agent": "HeadlessChrome/131" } });
    expect(first.ran).toBe(false);
    expect(first.status).toBe(401);
    expect(first.error?.data).toEqual({ reason: "signedOut" });
    expect((await request(BANK, { headers: flagged })).ran).toBe(false);
    const rows = await readBotCheckLog(10);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ userid: USER, event: "blocked", rule: "script-flag" });
    expect(rows[0]?.detail).toContain("agent: HeadlessChrome/131");
    // An unflagged browser plays on.
    expect((await request(BANK)).ran).toBe(true);
  });

  test("the dashboard switch off lets it through on the live game", async () => {
    process.env.ENV = "production";
    setBotCheckSwitches({ ...DEFAULT_SWITCHES, scriptFlagBlock: false });
    expect((await request(STATE, { headers: flagged })).ran).toBe(true);
  });

  test("SCRIPT_FLAG_BLOCK=force blocks on a local server (for tests of the block); =off never", async () => {
    process.env.SCRIPT_FLAG_BLOCK = "force";
    expect((await request(STATE, { headers: flagged })).ran).toBe(false);
    process.env.ENV = "production";
    process.env.SCRIPT_FLAG_BLOCK = "off";
    expect((await request(STATE, { headers: flagged })).ran).toBe(true);
  });
});
