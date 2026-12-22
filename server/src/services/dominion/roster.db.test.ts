import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { MikroORM } from "@mikro-orm/postgresql";
import type { Server } from "node:http";
import Koa from "koa";
import bodyParser from "koa-bodyparser";

import { dominionRegistration } from "../../controllers/events/dominion.js";
import { Migration20270110_CreateDominion } from "../../database/migrations/20270110_CreateDominion.js";
import { jsonBodyCompat } from "../../middleware/jsonBody.js";
import { Migration20270112_CreateDominionWorlds } from "../../database/migrations/20270112_CreateDominionWorlds.js";
import ormConfig from "../../mikro-orm.config.js";
import { dominionView, registerDominion } from "./roster.js";
import { DAY, dominionEndsAt } from "./rules.js";

const dbName = process.env.EVENTS_TEST_DB;
const start = 1_893_456_000;
const end = dominionEndsAt(start);
const practiceStart = start + 120 * DAY;
const first = 998_700;
const name = (id: number) => `zz_dom_${id}`;

describe.skipIf(!dbName)("Monster Dominion registration and privacy on PostgreSQL", () => {
  let orm: MikroORM;
  const em = () => orm.em.fork();
  let server: Server;
  let url: string;
  const now = start - 1;
  const post = async (body: unknown) => fetch(url, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  });

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("Use a throwaway EVENTS_TEST_DB");
    orm = await MikroORM.init({ ...ormConfig, dbName, debug: false, pool: { min: 0, max: 10 } });
    for (const Migrate of [Migration20270110_CreateDominion, Migration20270110_CreateDominion, Migration20270112_CreateDominionWorlds]) {
      const migration = new Migrate(orm.em.getDriver(), orm.config);
      await migration.up();
      for (const query of migration.getQueries()) await em().execute(String(query));
    }
    await em().execute(`
      INSERT INTO bym."user" (userid, username, email, password, blocked_users)
      SELECT n, 'zz_dom_' || n, 'zz_dom_' || n || '@test.invalid', 'x', '[]'
      FROM generate_series(?::integer, ?::integer) AS n
    `, [first, first + 32]);
    const app = new Koa();
    app.use(bodyParser());
    app.use(jsonBodyCompat);
    app.use(async (ctx, next) => {
      ctx.authUser = { userid: first } as typeof ctx.authUser;
      await next();
    });
    app.use(dominionRegistration(em, () => ({ startsAt: start, registration: "auto" }), () => now, async () => true));
    server = app.listen(0, "127.0.0.1");
    await new Promise<void>(resolve => server.once("listening", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("No listening address");
    url = "http://127.0.0.1:" + address.port;
  });

  afterAll(async () => {
    server?.close();
    if (!orm) return;
    await em().execute('DELETE FROM bym."user" WHERE userid BETWEEN ? AND ? AND username = \'zz_dom_\' || userid', [first, first + 32]);
    await em().execute("DELETE FROM bym.dominion_season WHERE starts_at IN (?, ?, ?)", [start, start + 60 * DAY, practiceStart]);
    await orm.close();
  });

  test("strict HTTP registration uses only the signed-in player, even on retries", async () => {
    expect((await post({ startsAt: start, userid: first + 1, world: 2 })).status).toBe(400);
    expect((await post({ startsAt: start + 1 })).status).toBe(409);
    const responses = await Promise.all(Array.from({ length: 6 }, () => post({ startsAt: start })));
    for (const response of responses) {
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toContain("no-store");
      expect(await response.json()).toMatchObject({
        error: 0, dominion: { phase: "registration", registered: true, world: null, players: [] },
      });
    }
    expect(await em().execute("SELECT userid FROM bym.dominion_entry WHERE starts_at = ?", [start])).toEqual([{ userid: first }]);
  });

  test("racing opens draw once, no live names, exact cutoff reveals only your own world", async () => {
    const users = Array.from({ length: 32 }, (_, i) => first + i);
    await Promise.all(users.map(id => registerDominion(em(), id, start, start, now)));
    await em().execute("UPDATE bym.dominion_entry SET group_key = 'private' WHERE starts_at = ? AND userid IN (?, ?)",
      [start, first, first + 1]);
    const openings = await Promise.all(users.slice(0, 8).map(id => dominionView(em(), id, start, start)));
    const roster = openings[0]!;
    expect(roster.world).not.toBe(openings[1]?.world);
    for (const [index, view] of openings.entries()) {
      expect(view?.players).toHaveLength(16);
      expect(view?.players.filter(p => p.you)).toHaveLength(1);
      expect(view).toEqual(await dominionView(em(), users[index], start, start));
      for (const player of view!.players) expect(Object.keys(player).sort()).toEqual(["alias", "you"]);
    }
    expect(await registerDominion(em(), first + 32, start, start, now)).toBeNull();
    const last = await dominionView(em(), first, start, end - 1);
    expect(last?.phase).toBe("finale");
    expect(last?.players).toEqual(roster.players);
    expect(JSON.stringify(last)).not.toContain("zz_dom_");
    expect(await dominionView(em(), first + 32, start, end)).toBeNull();
    const results = await dominionView(em(), first, start, end);
    expect(results?.players.map(({alias, you}) => ({alias, you}))).toEqual(roster.players);
    expect(results?.players.find(p => p.you)?.username).toBe(name(first));
    expect(results?.players.every(p => p.username?.startsWith("zz_dom_"))).toBe(true);
    expect(results?.players.some(p => p.username === name(first + 1))).toBe(false);
    expect(await dominionView(em(), first, start, end + 7 * DAY)).toBeNull();
    const next = start + 60 * DAY;
    await registerDominion(em(), first, next, next, next - 1);
    expect((await dominionView(em(), first, next, next))?.players).toHaveLength(16);
    await em().execute('DELETE FROM bym."user" WHERE userid = ?', [first]);
    expect(await em().execute("SELECT * FROM bym.dominion_entry WHERE userid = ?", [first])).toEqual([]);
  });

  test("local practice seats persist once and reveal their bot status only after play", async () => {
    const env = { ENV: process.env.ENV, NODE_ENV: process.env.NODE_ENV, DOMINION_PRACTICE_BOTS: process.env.DOMINION_PRACTICE_BOTS };
    process.env.ENV = "local";
    process.env.NODE_ENV = "test";
    process.env.DOMINION_PRACTICE_BOTS = "on";
    const player = first + 2;
    try {
      await registerDominion(em(), player, practiceStart, practiceStart, practiceStart - 1);
      const openings = await Promise.all(
        Array.from({ length: 6 }, () => dominionView(em(), player, practiceStart, practiceStart))
      );
      for (const view of openings) {
        expect(view).toEqual(openings[0]);
        expect(view?.players).toHaveLength(16);
        expect(view?.players.filter((p) => p.you)).toHaveLength(1);
        for (const row of view!.players) expect(Object.keys(row).sort()).toEqual(["alias", "you"]);
      }
      const botRows = await em().execute<{ entry_id: number }[]>(
        "SELECT entry_id FROM bym.dominion_entry WHERE starts_at = ? AND userid IS NULL", [practiceStart]
      );
      expect(botRows).toHaveLength(15);

      delete process.env.DOMINION_PRACTICE_BOTS;
      const results = await dominionView(em(), player, practiceStart, dominionEndsAt(practiceStart));
      expect(results?.players.filter((p) => p.username === "Bot" && p.you === false)).toHaveLength(15);
      expect(results?.players.find((p) => p.you)?.username).toBe(name(player));
    } finally {
      for (const [key, value] of Object.entries(env)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });
});
