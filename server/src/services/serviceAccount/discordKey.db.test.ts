import { MikroORM } from "@mikro-orm/postgresql";
import Router from "@koa/router";
import { afterAll, beforeAll, beforeEach, describe, expect, mock, test } from "bun:test";
import Koa from "koa";
import bodyParser from "koa-bodyparser";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";

import ormConfig from "../../mikro-orm.config.js";
import { releasedAt } from "../discordBot/gameNotes.js";
import { setMode, type Mode } from "./account.js";
import { runClient } from "./client.js";
import { hashKey } from "./serviceKey.js";

/**
 * The lead's `discord ...` commands, from the command line through HTTP and
 * the limited key to a real Postgres. Opt-in: DASHBOARD_TEST_DB names a
 * throwaway database (never `bym`). It empties the Discord bot's tables.
 */

mock.module("../../server.js", () => ({ postgres: {}, redis: {} }));
const { mountServiceRoutes } = await import("../../controllers/service/routes.js");

const dbName = process.env.DASHBOARD_TEST_DB;
const KEY = "test-key-that-is-not-real";
const GUILD = "900000000000000001";
const PLAYER = 998_601;
const SETTINGS = {
  SERVICE_ACCOUNT_KEY_SHA256: hashKey(KEY).toString("hex"),
  DISCORD_BOT_TOKEN: "x",
  ANTHROPIC_API_KEY: "x",
  DISCORD_BOT_GUILD_ID: GUILD,
  DISCORD_BOT_SUGGESTIONS_CHANNEL_ID: "900000000000000003",
  DISCORD_BOT_TICKET_PARENT_IDS: "900000000000000004",
};

describe.skipIf(!dbName)("the lead's Discord commands", () => {
  let orm: MikroORM;
  let server: Server;
  let base = "";
  let live: object | null = null;
  const before = Object.fromEntries(Object.keys(SETTINGS).map((name) => [name, process.env[name]]));

  const em = () => orm.em.fork();
  const sql = <R = Record<string, any>>(query: string, params: unknown[] = []) => em().execute<R[]>(query, params);
  const mode = (to: Mode) => setMode(em(), to, Date.now());
  const run = async (...args: string[]) => {
    const lines: string[] = [];
    const code = await runClient(["discord", ...args], {
      env: { SERVICE_ACCOUNT_URL: base, SERVICE_ACCOUNT_KEY: KEY },
      fetch: (url, init) => fetch(url, init),
      say: (line) => lines.push(line),
      sleep: async () => undefined,
      now: Date.now,
    });
    return { code, out: lines.join("\n") };
  };
  const log = async () => (await sql<{ action: string; summary: string }>(`SELECT action, summary FROM bym.service_account_log WHERE actor = 'key' ORDER BY id`)).map((row) => `${row.action}: ${row.summary}`);
  const ticket = (id: string, extra: Record<string, unknown> = {}) => {
    const row = { channel_id: id, opened_at: new Date(), changed_at: new Date(), kind: "account", title: "Yard is empty", summary: "The yard is empty since today.", words_hash: "x", ...extra };
    return sql(`INSERT INTO bym.discord_ticket (${Object.keys(row).join(", ")}) VALUES (${Object.keys(row).map(() => "?").join(", ")})`, Object.values(row));
  };
  const clean = async () => {
    for (const table of ["discord_ticket", "discord_ticket_critical", "discord_suggestion", "discord_idea_record", "discord_suggestion_group", "service_account_log"]) await sql(`DELETE FROM bym.${table}`);
    await sql(`DELETE FROM bym."user" WHERE userid = ?`, [PLAYER]);
    await sql(`UPDATE bym.discord_bot SET "on" = true`);
  };

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("DASHBOARD_TEST_DB must be a throwaway database, not bym");
    Object.assign(process.env, SETTINGS);
    orm = await MikroORM.init({ ...ormConfig, dbName, debug: false, pool: { min: 0, max: 4 } });
    const router = new Router();
    mountServiceRoutes(router, { em, limiter: (_ctx, next) => next(), redis: { send: async () => (live ? JSON.stringify(live) : null) } });
    const app = new Koa();
    app.silent = true;
    app.use(bodyParser());
    app.use(router.routes());
    server = app.listen(0, "127.0.0.1");
    await new Promise((resolve) => server.once("listening", resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    for (const [name, value] of Object.entries(before)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    server?.close();
    if (!orm) return;
    await mode("off");
    await clean();
    await sql(`UPDATE bym.discord_bot SET "on" = false`);
    await orm.close(true);
  });
  beforeEach(async () => {
    await clean();
    await mode("on");
    await sql(`DELETE FROM bym.service_account_log`);
    live = { state: "connected", ticketsSeen: true, halt: null, problems: [] };
  });

  test("check: 0 clear, 3 blocked with the tickets named, 4 whenever it cannot be said", async () => {
    expect(await run("check")).toEqual({ code: 0, out: "Clear: no critical ticket is open." });
    await ticket("71");
    expect((await run("critical", "71", "open", "--reason", "lost-progress")).code).toBe(0);
    const blocked = await run("check");
    expect(blocked.code).toBe(3);
    expect(blocked.out).toContain(`71  Yard is empty (lost progress)`);
    expect(blocked.out).toContain(`https://discord.com/channels/${GUILD}/71`);
    // Blocked is known even while the bot is away.
    live = null;
    expect((await run("check")).code).toBe(3);
    expect((await run("critical", "71", "solved", "--note", "Yard given back.")).code).toBe(0);

    const unknown = async (why: string) => {
      const { code, out } = await run("check");
      expect({ code, out }).toEqual({ code: 4, out: expect.stringContaining(why) });
      expect(out).toStartWith("CANNOT SAY");
    };
    await unknown("No game server is connected");
    live = { state: "connected", ticketsSeen: true, halt: null, problems: [] };
    await sql(`UPDATE bym.discord_bot SET "on" = false`);
    await unknown("switched off");
    await sql(`UPDATE bym.discord_bot SET "on" = true`);
    process.env.DISCORD_BOT_TOKEN = "";
    await unknown("not set up");
    process.env.DISCORD_BOT_TOKEN = "x";
    await mode("off");
    await unknown("switched the service account off");
    await mode("on");
    const right = base;
    base = "http://127.0.0.1:1";
    await unknown("Could not reach");
    base = right;
    process.env.SERVICE_ACCOUNT_KEY_SHA256 = "";
    await unknown("does not accept the key");
    process.env.SERVICE_ACCOUNT_KEY_SHA256 = SETTINGS.SERVICE_ACCOUNT_KEY_SHA256;
    expect((await run("check")).code).toBe(0);
  });

  test("tickets: open critical ones first, then the news since a time, with the player's game name", async () => {
    await sql(`INSERT INTO bym."user" (userid, username, email, password, blocked_users) VALUES (?, 'GoldenAnn', 'discordkey@test.invalid', 'x', '[]')`, [PLAYER]);
    const long = new Date(Date.now() - 5 * 86_400_000);
    await ticket("71", { player_userid: PLAYER, opened_at: long, changed_at: long });
    await ticket("72", { title: "How do outposts work", kind: "question" });
    await ticket("73", { title: "Old question", opened_at: long, changed_at: long });
    await ticket("74", { title: "", kind: null, failed: true });
    await run("critical", "71", "open", "--reason", "lost-progress", "--note", "GoldenAnn lost all");
    const { code, out } = await run("tickets", "--since", "24h");
    expect(code).toBe(0);
    expect(out).toContain("Open critical tickets: 1");
    expect(out).toContain("player: GoldenAnn (#998601)");
    expect(out).toContain("Other tickets since");
    expect(out).toContain("How do outposts work");
    expect(out).toContain("COULD NOT BE READ");
    expect(out).not.toContain("Old question");
    expect((await run("tickets", "--since", "30d")).out).toContain("Old question");
    expect((await run("tickets", "--since", "soon")).code).toBe(2);
    // The note outlives the ticket, so it holds no name; nor does the log.
    expect((await sql(`SELECT note FROM bym.discord_ticket_critical`))[0]!.note).toBe("[player] lost all");
    expect(JSON.stringify(await log())).not.toContain("GoldenAnn");
  });

  test("critical and finding: what they refuse, and one log line for each change", async () => {
    await ticket("71");
    const refused = async (words: string, ...args: string[]) => {
      const { code, out } = await run(...args);
      expect({ args, code, out }).toEqual({ args, code: expect.any(Number), out: expect.stringContaining(words) });
      expect(code).toBeGreaterThan(0);
    };
    await refused("Say why it is critical", "critical", "71", "open");
    await refused("Say why it is critical", "critical", "71", "open", "--reason", "angry");
    await refused("never critical", "critical", "71", "solved", "--note", "x");
    await refused("short note", "critical", "71", "not-critical");
    await refused("no such ticket", "critical", "999", "open", "--reason", "cheat-bug");
    await refused("as a number", "critical", "../71", "open");
    await refused("1500 characters", "finding", "71", "--text", "x".repeat(1501));
    await refused("empty", "finding", "71", "--text", " ");
    await refused("no such ticket", "finding", "999", "--text", "x");
    expect(await log()).toEqual([]);

    expect((await run("finding", "71", "--text", "Facts: <b>save</b> is empty.\r\n\r\n\r\n\r\nFix: give back.\u202e")).out).toContain("put a finding");
    expect((await sql(`SELECT finding FROM bym.discord_ticket`))[0]!.finding).toBe("Facts: <b>save</b> is empty.\n\nFix: give back.");
    expect((await run("critical", "71", "not-critical", "--note", "Only a question.")).code).toBe(0);
    expect((await run("finding", "71", "--clear")).code).toBe(0);
    expect(await log()).toEqual([
      "finding: Discord ticket 71: put a finding on it.",
      "critical: Discord ticket 71: not critical.",
      "finding: Discord ticket 71: took the finding off.",
    ]);
    for (const to of ["suggest", "off"] as const) {
      await mode(to);
      await refused(to === "off" ? "switched the service account off" : "suggest only", "finding", "71", "--text", "x");
    }
    expect((await sql(`SELECT finding FROM bym.discord_ticket`))[0]!.finding).toBe("");
  });

  test("built records: listed, settled by the lead by the dates, given back to the bot, summed up", async () => {
    const v8 = releasedAt("8")!;
    const idea = async (title: string, days: number, extra: { archived?: boolean; status?: string } = {}) => {
      const [group] = await sql<{ id: string }>(`INSERT INTO bym.discord_suggestion_group (title) VALUES (?) RETURNING id`, [title]);
      await sql(
        `INSERT INTO bym.discord_suggestion (thread_id, group_id, title, summary, author_id, posted_at, archived, status, state, words_hash) VALUES (?, ?, ?, ?, '5', ?, ?, ?, 'read', 'x')`,
        [`8${group!.id}`, group!.id, title, title, new Date(v8.getTime() - days * 86_400_000), extra.archived ?? false, extra.status ?? null]
      );
      return Number(group!.id);
    };
    const { refreshAllRecords } = await import("../discordBot/records.js");
    await idea("Yard planner", 12, { archived: true });
    await idea("Bigger map", -3, { status: "already_exists" });
    await idea("Dark chat", 1);
    await refreshAllRecords(em());
    const unclear = await run("built", "--show", "unclear");
    expect(unclear.out).toContain("2 idea records");
    expect(unclear.out).toContain("closed by hand without a tag");
    expect(unclear.out).toContain("version not known");
    const idOf = async (words: string) => /^(\d+)/.exec((await run("built")).out.split("\n").find((line) => line.includes(words))!)![1]!;
    const planner = await idOf("Yard planner");
    expect((await run("built", "set", planner, "in-game")).code).toBe(2);
    expect((await run("built", "set", planner, "in-game", "--version", "99")).out).toContain("Give the day");
    expect((await run("built", "set", planner, "in-game", "--version", "99", "--on", "2999-01-01")).code).toBe(1);
    expect((await run("built", "set", planner, "in-game", "--version", "8")).out).toContain("built in 8, after a player asked");
    expect((await run("built", "set", await idOf("Bigger map"), "in-game", "--version", "8")).out).toContain("already in the game since 8");
    // The bot leaves it alone from now on.
    await sql(`UPDATE bym.discord_suggestion SET status = 'not_doing' WHERE title = 'Yard planner'`);
    await refreshAllRecords(em());
    const { out } = await run("summary");
    expect(out).toContain("Built after a player asked: 1. From asking to release: typically 12 days (12 to 12)");
    expect(out).toContain("Already in the game when asked: 1");
    expect(out).toContain("Still open: 1");
    expect((await run("built", "set", planner, "auto")).out).toContain("not planned");
    expect((await run("ideas", "--show", "all")).out).toContain("Dark chat");
    expect(await log()).toHaveLength(3);
  });

  test("a wrong command says so", async () => {
    for (const args of [["tag", "1", "planned"], ["check", "now"], ["built", "set", "x", "open"], ["built", "--show", "all"], ["ideas", "--show", "loved"]]) {
      expect((await run(...args)).code).toBe(2);
    }
  });
});
