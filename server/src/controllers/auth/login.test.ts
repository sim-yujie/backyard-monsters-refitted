import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from "bun:test";
import bcrypt from "bcrypt";
import JWT from "jsonwebtoken";
import type { Context } from "koa";

/**
 * The Discord login lock is a switch (issue #213): with
 * REQUIRE_DISCORD_VERIFICATION=true a production server refuses an account
 * that has not verified its Discord, as it always did; unset, anyone may sign
 * in, so a player who signed up on the web client can play. A local server
 * never asks.
 */

type Row = Record<string, unknown>;

let user: Row;
/** Userids with a `bot` row (issue #235). */
let botIds: number[];

const em = {
  global: true,
  getContext: () => em,
  findOne: async (entity: { name?: string }) =>
    entity?.name === "Bot" ? (botIds.includes(user.userid as number) ? { userid: user.userid } : null) : user,
  persist: () => {},
  flush: async () => {},
  fork: () => ({
    findOne: async () => null,
    flush: async () => {},
    // `banAtSignIn`: the player's ban as the row holds it.
    execute: async (sql: string) => (sql.startsWith("SELECT") ? [{ ban_until: user.ban_until ?? null, ban_reason: user.ban_reason ?? null }] : []),
  }),
};

/** Redis keys the sign-in back-off keeps: key -> value and seconds left. */
const kept = new Map<string, { value: string; ttl: number }>();

mock.module("../../server.js", () => ({
  postgres: { em },
  redis: {
    get: async (key: string) => kept.get(key)?.value ?? null,
    exists: async (key: string) => kept.has(key),
    set: async (key: string, value: string, ex?: string, seconds?: string) => {
      if (ex === "EX") kept.set(key, { value, ttl: Number(seconds) });
      return "OK";
    },
    setex: async () => "OK",
    del: async (...keys: string[]) => keys.filter((key) => kept.delete(key)).length,
    incr: async (key: string) => {
      const next = Number(kept.get(key)?.value ?? 0) + 1;
      kept.set(key, { value: String(next), ttl: kept.get(key)?.ttl ?? -1 });
      return next;
    },
    expire: async (key: string, seconds: number) => {
      const entry = kept.get(key);
      if (entry) entry.ttl = seconds;
      return entry ? 1 : 0;
    },
    ttl: async (key: string) => kept.get(key)?.ttl ?? -2,
    sadd: async (key: string, member: string) => {
      const members = new Set((kept.get(key)?.value ?? "").split(",").filter(Boolean)).add(member);
      kept.set(key, { value: [...members].join(","), ttl: kept.get(key)?.ttl ?? -1 });
      return 1;
    },
    srem: async (key: string, member: string) => {
      const entry = kept.get(key);
      if (entry) entry.value = entry.value.split(",").filter((one) => one && one !== member).join(",");
      return 1;
    },
    smembers: async (key: string) => (kept.get(key)?.value ?? "").split(",").filter(Boolean),
    hincrby: async (key: string, field: string, by: number) => {
      const hash = JSON.parse(kept.get(key)?.value ?? "{}") as Record<string, number>;
      hash[field] = (hash[field] ?? 0) + by;
      kept.set(key, { value: JSON.stringify(hash), ttl: kept.get(key)?.ttl ?? -1 });
      return hash[field];
    },
  },
}));
mock.module("../../utils/logger.js", () => ({
  logger: { warn: mock(() => {}), error: mock(() => {}), info: mock(() => {}), debug: mock(() => {}) },
}));

const { login } = await import("./login.js");
const { clearAllLoginFailures } = await import("../../services/auth/loginBackoff.js");
const { setMaintenance, MAINTENANCE_OFF } = await import("../../services/admin/maintenance.js");
const { setBotCheckSwitches, DEFAULT_SWITCHES } = await import("../../services/user/botCheckSettings.js");
const { BOT_BAN_REASON, SUSPENDED_TEXT } = await import("../../services/admin/moderation.js");
const { sessionTokenKey } = await import("../../services/auth/sessions.js");

const PASSWORD = "hunter22!";
const HASH = await bcrypt.hash(PASSWORD, 4);

const saved: Record<string, string | undefined> = {};
const SWITCHES = ["ENV", "REQUIRE_DISCORD_VERIFICATION", "DISCORD_TOKEN", "SECRET_KEY"];

const run = async (password: string | undefined = PASSWORD, email: string | undefined = "player@example.com", ip = "127.0.0.1", token?: string) => {
  const ctx = {
    request: { body: { email, password, token } },
    ip,
    get: () => "test",
  } as unknown as Context & { body: Row };
  try {
    await login(ctx, async () => {});
    const claims = JWT.decode(ctx.body.token as string) as { user: { discordId?: string | null } };
    return { status: ctx.status, discordId: claims.user.discordId, message: undefined, body: ctx.body };
  } catch (caught) {
    const error = caught as { status?: number; message: string; data?: Row };
    return { status: error.status, discordId: undefined, message: error.message, body: undefined, data: error.data };
  }
};

beforeEach(() => {
  for (const key of SWITCHES) saved[key] = process.env[key];
  process.env.ENV = "production";
  process.env.SECRET_KEY = "test-secret";
  delete process.env.REQUIRE_DISCORD_VERIFICATION;
  delete process.env.DISCORD_TOKEN;
  user = {
    userid: 7,
    username: "zz_player",
    email: "player@example.com",
    password: HASH,
    banned: false,
    discord_verified: false,
    discord_id: null,
  };
  botIds = [];
  kept.clear();
});

afterEach(() => {
  for (const key of SWITCHES) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
});

describe("login and REQUIRE_DISCORD_VERIFICATION", () => {
  test("sends the account's Style back, null before there is one (report 141)", async () => {
    expect((await run()).body).toMatchObject({ lookStyle: null });
    user.look_style = "classic";
    expect((await run()).body).toMatchObject({ lookStyle: "classic" });
  });

  test("unset: an account without Discord signs in on production", async () => {
    expect(await run()).toMatchObject({ status: 200, discordId: null });
  });

  test("anything but true counts as unset", async () => {
    process.env.REQUIRE_DISCORD_VERIFICATION = "false";
    expect((await run()).status).toBe(200);
    process.env.REQUIRE_DISCORD_VERIFICATION = "yes";
    expect((await run()).status).toBe(200);
  });

  test("true: production refuses an account that has not verified its Discord, as before", async () => {
    process.env.REQUIRE_DISCORD_VERIFICATION = "true";
    const result = await run();
    expect(result.status).toBe(401);
    expect(result.message).toContain("Discord");
  });

  test("true: a verified account signs in with its Discord ID in the token", async () => {
    process.env.REQUIRE_DISCORD_VERIFICATION = "true";
    user.discord_verified = true;
    user.discord_id = "80351110224678912";
    expect(await run()).toMatchObject({ status: 200, discordId: "80351110224678912" });
  });

  test("unset: a verified account still carries its Discord ID, an unverified one does not", async () => {
    user.discord_verified = true;
    user.discord_id = "80351110224678912";
    expect((await run()).discordId).toBe("80351110224678912");

    user.discord_verified = false;
    expect((await run()).discordId).toBeNull();
  });

  test("true: a local server never asks for Discord", async () => {
    process.env.REQUIRE_DISCORD_VERIFICATION = "true";
    process.env.ENV = "local";
    expect((await run()).status).toBe(200);
  });
});

describe("login and a ban wave's suspension (patch 11.7)", () => {
  const tokenFor = () => JWT.sign({ user: { email: user.email, sessionType: "game" } }, "test-secret", { expiresIn: "1h" });

  test("a password sign-in is refused: suspended, how to appeal, and no reason given", async () => {
    Object.assign(user, { banned: true, ban_until: null, ban_reason: BOT_BAN_REASON });
    const result = await run();
    expect(result.status).toBe(403);
    expect(result.message).toBe(SUSPENDED_TEXT);
    expect(result.message).toContain("discord.gg/");
    expect(result.data).toEqual({ reason: "banned", suspended: true, until: null, banReason: null });
    expect(JSON.stringify(result.data)).not.toContain("automated");
  });

  test("the game's resume with its saved token, ended by the ban, is told the same", async () => {
    Object.assign(user, { banned: true, ban_until: null, ban_reason: BOT_BAN_REASON });
    const result = await run(undefined, undefined, "127.0.0.1", tokenFor());
    expect(result.status).toBe(403);
    expect(result.message).toBe(SUSPENDED_TEXT);
  });

  test("a saved token still stored (the ban landing mid-sign-in) is refused too", async () => {
    Object.assign(user, { banned: true, ban_until: null, ban_reason: BOT_BAN_REASON });
    const token = tokenFor();
    kept.set(sessionTokenKey("game" as never, user.email as string), { value: token, ttl: -1 });
    const result = await run(undefined, undefined, "127.0.0.1", token);
    expect(result.status).toBe(403);
    expect(result.message).toBe(SUSPENDED_TEXT);
  });

  test("a token for a player who is not banned, but no longer stored, is still 'signed out'", async () => {
    const result = await run(undefined, undefined, "127.0.0.1", tokenFor());
    expect(result.status).not.toBe(403);
    expect(result.message).not.toBe(SUSPENDED_TEXT);
  });

  test("a ban from the dashboard still says its reason, and a lifted suspension signs in", async () => {
    Object.assign(user, { banned: true, ban_until: null, ban_reason: "Bad words" });
    const result = await run();
    expect(result.status).toBe(403);
    expect(result.message).toContain("Reason: Bad words");
    Object.assign(user, { banned: false, ban_until: null, ban_reason: null });
    expect((await run()).status).toBe(200);
  });
});

describe("login and bot accounts (issue #235)", () => {
  test("a bot's account is refused exactly as a wrong password is", async () => {
    const wrongPassword = await run("not-the-password");
    botIds = [user.userid as number];
    const bot = await run();
    expect(bot.status).toBe(wrongPassword.status!);
    expect(bot.message).toBe(wrongPassword.message);
    expect(bot.body).toBeUndefined();
  });
});

describe("login does not say which emails have an account (issue #317)", () => {
  test("an unknown email gets the wrong-password answer, after a bcrypt compare", async () => {
    const wrongPassword = await run("not-the-password");

    const compare = spyOn(bcrypt, "compare");
    user = null as unknown as Row;
    const unknown = await run();
    expect(compare).toHaveBeenCalledTimes(1);
    compare.mockRestore();

    expect(unknown.status).toBe(wrongPassword.status!);
    expect(unknown.message).toBe(wrongPassword.message);
    expect(unknown.body).toBeUndefined();
  });

  test("an email with no password is a wrong password, not a crash", async () => {
    const wrongPassword = await run("not-the-password");
    const none = await run("");
    expect(none.message).toBe(wrongPassword.message);
  });
});

describe("sign-in back-off per email and address (security audit 2026-10-29, L2)", () => {
  const EMAIL = "player@example.com";
  const HOME = "127.0.0.1";
  const STRANGER = "203.0.113.9";
  const PAUSE = `login-pause:${EMAIL}|${HOME}`;
  const FAILURES = `login-failures:${EMAIL}|${HOME}`;
  const wrong = (ip = HOME, email = EMAIL) => run("not-the-password", email, ip);

  test("five wrong passwords, then a short pause that refuses even the right one", async () => {
    for (let at = 0; at < 5; at++) expect((await wrong()).status).toBe(409);

    const paused = await run();
    expect(paused.status).toBe(429);
    expect(paused.message).toContain("1 minute");
    expect(kept.get(PAUSE)?.ttl).toBe(30);
  });

  test("a stranger pausing the email does not stop the player on their own connection", async () => {
    for (let at = 0; at < 12; at++) await wrong(STRANGER);
    expect((await run(PASSWORD, EMAIL, STRANGER)).status).toBe(429);

    expect((await run(PASSWORD, EMAIL, HOME)).status).toBe(200);
    // And the player's sign-in does not lift the stranger's pause.
    expect((await run(PASSWORD, EMAIL, STRANGER)).status).toBe(429);
  });

  test("a password reset lifts the pause from every address", async () => {
    for (let at = 0; at < 5; at++) {
      await wrong(HOME);
      await wrong(STRANGER);
    }
    expect((await run(PASSWORD, EMAIL, HOME)).status).toBe(429);

    await clearAllLoginFailures(EMAIL);

    expect((await run(PASSWORD, EMAIL, HOME)).status).toBe(200);
    expect((await run(PASSWORD, EMAIL, STRANGER)).status).toBe(200);
    expect([...kept.keys()].filter((key) => key.includes(EMAIL) && !key.startsWith("login-known:"))).toEqual([]);
  });

  test("a try during the pause is not counted, and skips the password check", async () => {
    for (let at = 0; at < 5; at++) await wrong();
    const compare = spyOn(bcrypt, "compare");
    await wrong();
    await wrong();
    expect(compare).not.toHaveBeenCalled();
    compare.mockRestore();
    expect(kept.get(FAILURES)?.value).toBe("5");
  });

  test("each wrong password after a pause doubles it, up to 15 minutes", async () => {
    const pauses: number[] = [];
    for (let at = 0; at < 12; at++) {
      await wrong();
      pauses.push(kept.get(PAUSE)?.ttl ?? 0);
      kept.delete(PAUSE); // the pause runs out
      kept.delete(`login-network-pause:${EMAIL}|127.0.0.0/24`); // and so does the network's, past 10
    }
    expect(pauses).toEqual([0, 0, 0, 0, 30, 60, 120, 240, 480, 900, 900, 900]);
    expect(kept.get(FAILURES)?.ttl).toBe(15 * 60);
  });

  test("the right password forgets the wrong ones from that address", async () => {
    for (let at = 0; at < 4; at++) await wrong();
    expect((await run()).status).toBe(200);
    expect(kept.has(FAILURES)).toBe(false);
    for (let at = 0; at < 4; at++) await wrong();
    expect((await run()).status).toBe(200);
  });

  test("an email with no account is paused the same way, so the pause says nothing", async () => {
    user = null as unknown as Row;
    for (let at = 0; at < 5; at++) await wrong(HOME, "nobody@example.com");
    expect((await run(PASSWORD, "nobody@example.com")).status).toBe(429);
  });

  test("one email's pause does not touch another's", async () => {
    for (let at = 0; at < 5; at++) await wrong(HOME, "other@example.com");
    expect((await run()).status).toBe(200);
  });
});

describe("account-wide sign-in pause (security audit 2026-10-29, L2)", () => {
  const EMAIL = "player@example.com";
  const HOME = "127.0.0.1";
  /** Ten addresses on ten networks, five wrong passwords each: the account-wide 50 in an hour. */
  const sprayFromTenAddresses = async () => {
    for (let address = 1; address <= 10; address++) {
      for (let at = 0; at < 5; at++) await run("not-the-password", EMAIL, `198.51.${address}.1`);
    }
  };
  const ACCOUNT = `login-account-failures:${EMAIL}`;

  test("many addresses trip it: a new address is refused even with the right password", async () => {
    await sprayFromTenAddresses();
    expect(kept.get(`login-account-failures:${EMAIL}`)?.value).toBe("50");

    const stranger = await run(PASSWORD, EMAIL, "203.0.113.50");
    expect(stranger.status).toBe(429);
    expect(stranger.message).toContain("60 minutes");
  });

  test("an address the player signed in from still gets in with the right password", async () => {
    expect((await run(PASSWORD, EMAIL, HOME)).status).toBe(200);
    await sprayFromTenAddresses();

    expect((await run(PASSWORD, EMAIL, HOME)).status).toBe(200);
    expect((await run(PASSWORD, EMAIL, "203.0.113.50")).status).toBe(429);
  });

  test("below the line nobody is refused, and other emails are untouched", async () => {
    for (let address = 1; address <= 9; address++) {
      for (let at = 0; at < 5; at++) await run("not-the-password", EMAIL, `198.51.${address}.1`);
    }
    expect((await run(PASSWORD, EMAIL, "203.0.113.50")).status).toBe(200);

    await sprayFromTenAddresses();
    expect((await run(PASSWORD, "other@example.com", "203.0.113.50")).status).toBe(200);
  });

  test("a password reset lifts it", async () => {
    await sprayFromTenAddresses();
    await clearAllLoginFailures(EMAIL);
    expect((await run(PASSWORD, EMAIL, "203.0.113.50")).status).toBe(200);
  });

  test("IPv6 addresses in one /64 share a count; another /64 does not", async () => {
    for (let at = 0; at < 5; at++) await run("not-the-password", EMAIL, `2001:db8:1:2::${at + 1}`);

    expect((await run(PASSWORD, EMAIL, "2001:db8:1:2:ffff:ffff:ffff:ffff")).status).toBe(429);
    expect((await run(PASSWORD, EMAIL, "2001:db8:1:3::1")).status).toBe(200);
    expect(kept.has(`login-pause:${EMAIL}|2001:db8:1:2::/64`)).toBe(true);
  });

  test("one IPv4 /24 adds at most 10 to the count, however many addresses it uses", async () => {
    for (let address = 1; address <= 30; address++) {
      for (let at = 0; at < 5; at++) await run("not-the-password", EMAIL, `198.51.100.${address}`);
    }
    expect(kept.get(ACCOUNT)?.value).toBe("10");
    expect((await run(PASSWORD, EMAIL, "203.0.113.50")).status).toBe(200);
  });

  test("one IPv6 /48 adds at most 10 to the count, across its /64s", async () => {
    for (let net = 1; net <= 30; net++) {
      for (let at = 0; at < 5; at++) await run("not-the-password", EMAIL, `2001:db8:5:${net}::1`);
    }
    expect(kept.get(ACCOUNT)?.value).toBe("10");
    expect((await run(PASSWORD, EMAIL, "203.0.113.50")).status).toBe(200);
  });

  test("a password reset also forgets each network's share and lifts its pause", async () => {
    for (let address = 1; address <= 3; address++) {
      for (let at = 0; at < 5; at++) await run("not-the-password", EMAIL, `198.51.100.${address}`);
    }
    expect((await run(PASSWORD, EMAIL, "198.51.100.4")).status).toBe(429);
    await clearAllLoginFailures(EMAIL);
    expect(kept.has(`login-network-failures:${EMAIL}`)).toBe(false);
    expect(kept.has(`login-network-pause:${EMAIL}|198.51.100.0/24`)).toBe(false);

    for (let at = 0; at < 5; at++) await run("not-the-password", EMAIL, "198.51.100.3");
    expect(kept.get(ACCOUNT)?.value).toBe("5");
  });

  test("past its 10, rotating /64s inside one /48 pauses that whole network", async () => {
    const KNOWN_IN_NETWORK = "2001:db8:5:ffff::1";
    expect((await run(PASSWORD, EMAIL, KNOWN_IN_NETWORK)).status).toBe(200);
    for (let net = 1; net <= 10; net++) await run("not-the-password", EMAIL, `2001:db8:5:${net}::1`);
    expect(kept.has(`login-network-pause:${EMAIL}|2001:db8:5::/48`)).toBe(false);

    await run("not-the-password", EMAIL, "2001:db8:5:11::1");
    expect(kept.get(`login-network-pause:${EMAIL}|2001:db8:5::/48`)?.ttl).toBe(30);
    const fresh = await run(PASSWORD, EMAIL, "2001:db8:5:12::1");
    expect(fresh.status).toBe(429);
    expect(fresh.message).toContain("wait 1 minute and");

    expect((await run(PASSWORD, EMAIL, KNOWN_IN_NETWORK)).status).toBe(200);
    expect((await run(PASSWORD, EMAIL, "2001:db8:6:1::1")).status).toBe(200);
    expect((await run(PASSWORD, EMAIL, "203.0.113.50")).status).toBe(200);
  });

  test("each wrong password past a network's 10 doubles its pause, up to an hour", async () => {
    const NETWORK_PAUSE = `login-network-pause:${EMAIL}|2001:db8:5::/48`;
    const pauses: number[] = [];
    for (let net = 1; net <= 19; net++) {
      await run("not-the-password", EMAIL, `2001:db8:5:${net}::1`);
      pauses.push(kept.get(NETWORK_PAUSE)?.ttl ?? 0);
      kept.delete(NETWORK_PAUSE); // the pause runs out
    }
    expect(pauses).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 30, 60, 120, 240, 480, 960, 1920, 3600, 3600]);
    expect(kept.get(ACCOUNT)?.value).toBe("10");
  });

  test("the pause lasts at most an hour from the first wrong password", async () => {
    await sprayFromTenAddresses();
    expect(kept.get(ACCOUNT)?.ttl).toBe(60 * 60);

    kept.get(ACCOUNT)!.ttl = 60; // 59 minutes later
    for (let at = 0; at < 5; at++) await run("not-the-password", EMAIL, "192.0.2.1");
    expect(kept.get(ACCOUNT)?.ttl).toBe(60);
    expect((await run(PASSWORD, EMAIL, "203.0.113.50")).message).toContain("wait 1 minute and");
  });

  test("a count left with no expiry gets one, so the pause cannot last for ever", async () => {
    kept.set(ACCOUNT, { value: "60", ttl: -1 });
    await run("not-the-password", EMAIL, "192.0.2.1");
    expect(kept.get(ACCOUNT)).toEqual({ value: "61", ttl: 60 * 60 });
  });
});

describe("login and the maintenance switch (owner, 22 Nov 2026)", () => {
  const OWNER = 7;
  let savedAdmins: string | undefined;

  const turnOn = () =>
    setMaintenance({
      on: true,
      message: "Moving the server.",
      backAt: Date.parse("2026-11-22T15:30:00Z"),
      startedAt: Date.now(),
      cutoffAt: Date.now() + 5 * 60_000,
    });

  /** A sign-in with a saved token only, as the game's start does. */
  const runToken = async (token: string) => {
    const ctx = {
      request: { body: { token, sessionType: "game" } },
      ip: "127.0.0.1",
      get: () => "test",
    } as unknown as Context & { body: Row };
    try {
      await login(ctx, async () => {});
      return { status: ctx.status, data: undefined as Row | undefined, message: undefined as string | undefined };
    } catch (caught) {
      const error = caught as { status?: number; message: string; data?: Row };
      return { status: error.status, data: error.data, message: error.message };
    }
  };

  const savedToken = () => {
    const token = JWT.sign(
      { user: { email: "player@example.com", discordId: null, sessionType: "game" } },
      process.env.SECRET_KEY!
    );
    kept.set("user-token:game:player@example.com", { value: token, ttl: -1 });
    return token;
  };

  beforeEach(() => {
    savedAdmins = process.env.ADMIN_USER_IDS;
    process.env.ADMIN_USER_IDS = "999";
  });

  afterEach(() => {
    setMaintenance(MAINTENANCE_OFF);
    if (savedAdmins === undefined) delete process.env.ADMIN_USER_IDS;
    else process.env.ADMIN_USER_IDS = savedAdmins;
  });

  test("off: players sign in as before", async () => {
    expect((await run()).status).toBe(200);
  });

  test("on: a player is refused with a password, saying why and when it is back", async () => {
    turnOn();
    const result = await run();
    expect(result.status).toBe(403);
    expect(result.body).toBeUndefined();
    expect(result.message).toContain("Moving the server.");
  });

  test("on: a player is refused with a saved token too, with the reason for the game to word", async () => {
    const token = savedToken();
    expect((await runToken(token)).status).toBe(200);
    turnOn();
    const result = await runToken(savedToken());
    expect(result.status).toBe(403);
    expect(result.data).toMatchObject({
      reason: "maintenance",
      maintenanceMessage: "Moving the server.",
      backAt: "2026-11-22T15:30:00.000Z",
    });
  });

  test("on: the owner still signs in, with a password or a saved token", async () => {
    process.env.ADMIN_USER_IDS = String(OWNER);
    turnOn();
    expect((await run()).status).toBe(200);
    expect((await runToken(savedToken())).status).toBe(200);
  });

  test("on, even before the countdown ends: refused from the moment it is on", async () => {
    setMaintenance({ on: true, message: "Soon.", backAt: null, startedAt: Date.now(), cutoffAt: Date.now() + 15 * 60_000 });
    expect((await run()).status).toBe(403);
  });

  test("off again: players sign in at once", async () => {
    turnOn();
    expect((await run()).status).toBe(403);
    setMaintenance(MAINTENANCE_OFF);
    expect((await run()).status).toBe(200);
  });
});

describe("login and the script flag (owner, 12 Dec 2026, decisions 6 and 7)", () => {

  /** A password sign-in from a browser sending these headers. */
  const runWith = async (headers: Record<string, string>) => {
    const ctx = {
      request: { body: { email: "player@example.com", password: PASSWORD } },
      ip: "127.0.0.1",
      get: (name: string) => headers[name.toLowerCase()] ?? "",
    } as unknown as Context & { body: Row };
    try {
      await login(ctx, async () => {});
      return { status: ctx.status, message: undefined as string | undefined, data: undefined as unknown };
    } catch (caught) {
      const error = caught as { status?: number; message: string; data?: unknown };
      return { status: error.status, message: error.message, data: error.data };
    }
  };
  const flagged = { "x-bym-client": "wd=1", "user-agent": "Mozilla/5.0 HeadlessChrome/131" };

  beforeEach(() => {
    setBotCheckSwitches(DEFAULT_SWITCHES);
    delete process.env.SCRIPT_FLAG_BLOCK;
  });
  afterEach(() => setBotCheckSwitches(DEFAULT_SWITCHES));

  test("live: a browser driven by a script gets only a generic error, with no reason", async () => {
    const result = await runWith(flagged);
    expect(result.status).toBe(400);
    expect(result.message).toBe("Something went wrong loading the game. Please try again later.");
    expect(result.data).toEqual({});
    expect(result.message).not.toMatch(/script|bot|webdriver|automat/i);
  });

  test("live: an ordinary browser signs in", async () => {
    expect((await runWith({ "user-agent": "Mozilla/5.0 Chrome/131" })).status).toBe(200);
    expect((await runWith({ "x-bym-client": "wd=0" })).status).toBe(200);
  });

  test("a wrong password is still a wrong password, flag or not", async () => {
    const ctx = {
      request: { body: { email: "player@example.com", password: "wrong-pass1!" } },
      ip: "127.0.0.1",
      get: (name: string) => (flagged as Record<string, string>)[name.toLowerCase()] ?? "",
    } as unknown as Context;
    await expect(login(ctx, async () => {})).rejects.toMatchObject({ message: expect.stringContaining("credentials are incorrect") });
  });

  test("a local (dev or test) server lets it in", async () => {
    process.env.ENV = "local";
    expect((await runWith(flagged)).status).toBe(200);
  });

  test("the dashboard switch off lets it in on live", async () => {
    setBotCheckSwitches({ ...DEFAULT_SWITCHES, scriptFlagBlock: false });
    expect((await runWith(flagged)).status).toBe(200);
  });
});
