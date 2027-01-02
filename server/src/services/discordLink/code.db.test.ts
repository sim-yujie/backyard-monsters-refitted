import { MikroORM } from "@mikro-orm/postgresql";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import Koa from "koa";
import type { Server } from "node:http";

import { CODE_SECONDS, DISCORD_INTERACTIONS_PATH, discordLinkSetup } from "../../config/DiscordLinkConfig.js";
import { Save } from "../../database/models/save.model.js";
import { User } from "../../database/models/user.model.js";
import { DISCORD_GOAL } from "../../game-data/goals.js";
import { discordInteractionsRoute } from "../../middleware/discordInteractions.js";
import ormConfig from "../../mikro-orm.config.js";
import { CODE_CHANNEL, FakeDiscordLink, FAKE_KEYS, type FakeAccount } from "../../testing/fakeDiscordLink.js";
import { planGoalClaim } from "../goals/claim.js";
import { makeCode } from "./code.js";
import { POST_KEY, readCodePost } from "./codePost.js";
import { disconnectLink, linkView, type LinkDeps } from "./link.js";
import { putUpPost } from "./putUpPost.js";
import { LINK_REFUSALS } from "./refusals.js";
import { linkAndMark, switchLink } from "./store.js";

/**
 * Connecting with a code, from the owner's button on the dashboard to the
 * Shiny: a pretend Discord over real HTTP, our own route behind a real Koa,
 * and a real Postgres. Opt-in like `link.db.test.ts` (DASHBOARD_TEST_DB).
 */
const dbName = process.env.DASHBOARD_TEST_DB;
const A = 998_611;
const B = 998_612;
const DAY = 86_400_000;

let made = 0;
const discordAccount = (days = 400): FakeAccount => {
  made += 1;
  return { id: String((BigInt(Math.floor(Date.now() - days * DAY) - 1_420_070_400_000) << 22n) + BigInt(made)), username: `tester_${made}` };
};

/** The few Redis commands a code uses, as Redis documents them. */
const fakeRedis = () => {
  const values = new Map<string, string>();
  const lives = new Map<string, number>();
  const send = async (command: string, args: string[]): Promise<unknown> => {
    const [key, value] = args as [string, string];
    const had = values.get(key) ?? null;
    if (command === "GET") return had;
    if (command === "GETDEL" || command === "DEL") {
      values.delete(key);
      return command === "DEL" ? Number(had !== null) : had;
    }
    if (command === "INCR") {
      values.set(key, String(Number(had ?? 0) + 1));
      return Number(values.get(key));
    }
    if (command === "EXPIRE") return 1;
    if (command !== "SET") throw new Error(`unexpected ${command}`);
    const options = args.slice(2);
    lives.set(key, Number(options[options.indexOf("EX") + 1]));
    if (options.includes("NX") && had !== null) return null;
    values.set(key, value);
    return options.includes("GET") ? had : "OK";
  };
  return { values, lives, send };
};

describe.skipIf(!dbName)("Connecting Discord with a code, end to end", () => {
  let orm: MikroORM;
  let discord: FakeDiscordLink;
  let redis: ReturnType<typeof fakeRedis>;
  let deps: LinkDeps;
  let server: Server;
  let address = "";
  let told: number[] = [];

  const em = () => orm.em.fork();
  const sql = <R = Record<string, any>>(query: string, params: unknown[] = []) => em().execute<R[]>(query, params);
  const setup = () => discordLinkSetup({ ...FAKE_KEYS, WEB_URL: "https://play.example.test/", DISCORD_LINK_API_URL: discord.apiUrl });
  const player = async (userid: number): Promise<User> => em().findOneOrFail(User, { userid }, { populate: ["save"] });
  const waiting = async (userid: number): Promise<number> => {
    try {
      return planGoalClaim(await em().findOneOrFail(Save, { userid }), DISCORD_GOAL, 1_800_000_000).grantShiny ?? 0;
    } catch {
      return 0;
    }
  };
  const linkedTo = async (userid: number) => (await sql(`SELECT discord_id FROM bym."user" WHERE userid = ? AND discord_verified`, [userid]))[0]?.discord_id ?? null;
  const putUp = (channel: unknown = CODE_CHANNEL) => putUpPost({ em, setup, address: () => address }, channel, A);
  const code = async (userid: number): Promise<string> => {
    const answer = await makeCode(deps, await player(userid));
    if (!answer.ok) throw new Error(answer.reason);
    return answer.code;
  };
  /** Somebody types `typed` into the post's box: what the bot answers them. */
  const enter = async (account: FakeAccount, typed: string): Promise<string> => {
    const { status, body } = await discord.deliver(discord.interaction(account, typed));
    expect(status).toBe(200);
    expect(body).toMatchObject({ type: 4, data: { flags: 64, allowed_mentions: { parse: [] } } });
    return body.data.content;
  };
  const connected = (userid: number) => `Connected to the game account \`zz_code_${userid}\`.`;

  const clean = async () => {
    await sql(`DELETE FROM bym.discord_link_reward`);
    await sql(`UPDATE bym."user" SET save_basesaveid = NULL WHERE userid IN (?, ?)`, [A, B]);
    await sql(`DELETE FROM bym.event_progress WHERE userid IN (?, ?)`, [A, B]);
    await sql(`DELETE FROM bym.save WHERE userid IN (?, ?)`, [A, B]);
    await sql(`DELETE FROM bym."user" WHERE userid IN (?, ?)`, [A, B]);
    await sql(`DELETE FROM bym.game_setting WHERE key IN ('discord_link', ?)`, [POST_KEY]);
  };

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("Never the game's own database");
    orm = await MikroORM.init({ ...ormConfig, dbName: dbName!, debug: false, pool: { min: 0, max: 8 } });
  });
  beforeEach(async () => {
    await clean();
    discord = new FakeDiscordLink();
    redis = fakeRedis();
    told = [];
    deps = { em, redis, setup, tell: async (userid) => void told.push(userid) };
    const app = new Koa();
    app.use(discordInteractionsRoute(deps));
    server = app.listen(0);
    await new Promise((resolve) => server.once("listening", resolve));
    const at = server.address();
    address = `http://127.0.0.1:${typeof at === "object" && at ? at.port : 0}${DISCORD_INTERACTIONS_PATH}`;
    for (const userid of [A, B]) {
      const fork = em();
      fork.persist(fork.create(User, { userid, username: `zz_code_${userid}`, email: `zz_code_${userid}@example.test`, password: "x" } as never));
      await fork.flush();
      const [save] = await sql<{ basesaveid: number }>(
        `INSERT INTO bym.save (userid, saveuserid, baseid, type, points, basevalue, createtime, name, credits, attacks, takeover_date, created_at, lastupdate_at, tutorialstage)
         VALUES (?, ?, ?, 'main', '0', '0', 0, 'yard', 1000, '[]', now(), now(), now(), 205) RETURNING basesaveid`,
        [userid, userid, `${userid}00`]
      );
      await sql(`UPDATE bym."user" SET save_basesaveid = ? WHERE userid = ?`, [save!.basesaveid, userid]);
    }
    await switchLink(em(), true, A);
  });
  afterEach(async () => {
    server.close();
    await discord.stop();
  });
  afterAll(async () => {
    if (!orm) return;
    await clean();
    await orm.close();
  });

  test("until the owner puts up the post, the game offers no code", async () => {
    expect(await linkView(em(), await player(A), setup())).toMatchObject({ available: true, code: null });
    expect(await makeCode(deps, await player(A))).toEqual({ ok: false, reason: "off" });
    // Discord refuses our address: the key is stored by then, but the post is not up.
    expect(await putUpPost({ em, setup, address: () => "http://127.0.0.1:1/api/discord/interactions" }, CODE_CHANNEL, A)).toContain("could not use our address");
    expect(await linkView(em(), await player(A), setup())).toMatchObject({ code: null });
    expect(discord.posts.size).toBe(0);
  });

  test("the owner's button: Discord tries our address, the post is there once, and moves with its channel", async () => {
    expect(await putUp(` ${CODE_CHANNEL} `)).toBeNull();
    expect(discord.interactionsUrl).toBe(address);
    expect([...discord.posts.values()]).toMatchObject([{ channel: CODE_CHANNEL, body: { allowed_mentions: { parse: [] }, components: [{ components: [{ label: "Connect my game" }] }] } }]);
    const { code: channel } = (await linkView(em(), await player(A), setup()))!;
    expect(channel).toBe(`https://discord.com/channels/${FAKE_KEYS.DISCORD_LINK_GUILD_ID}/${CODE_CHANNEL}`);
    const [first] = discord.posts.keys();
    expect(await putUp()).toBeNull();
    expect([...discord.posts.keys()]).toEqual([first!]);
    // Deleted on Discord: a new one.
    discord.posts.clear();
    expect(await putUp()).toBeNull();
    expect(discord.posts.size).toBe(1);
    discord.channels.set("900000000000000778", { guild_id: FAKE_KEYS.DISCORD_LINK_GUILD_ID, type: 0, permissions: 8n | 3072n });
    expect(await putUp("900000000000000778")).toBeNull();
    expect([...discord.posts.values()].map((post) => post.channel)).toEqual(["900000000000000778"]);
    expect(await readCodePost(em())).toMatchObject({ channelId: "900000000000000778", publicKey: discord.publicKey });
  });

  test("the owner's button says what is wrong, and changes nothing for players", async () => {
    const wrong = async (words: string, channel: unknown = CODE_CHANNEL) => {
      expect(await putUp(channel)).toContain(words);
      expect((await linkView(em(), await player(A), setup()))!.code).toBeNull();
    };
    await wrong("not a channel ID", "general");
    await wrong("no channel with this ID", "900000000000000999");
    const channel = discord.channels.get(CODE_CHANNEL)!;
    for (const [change, words] of [
      [{ permissions: null }, "cannot see this channel"],
      [{ permissions: 1n << 10n }, "may not write"],
      [{ guild_id: "900000000000000002" }, "not in your Discord server"],
      [{ type: 15 }, "not a text channel"],
    ] as const) {
      discord.channels.set(CODE_CHANNEL, { ...channel, ...change });
      await wrong(words);
    }
    discord.channels.set(CODE_CHANNEL, channel);
    for (const status of [500, 429, 401]) {
      discord.down = status;
      await wrong(status === 500 ? "trouble" : status === 429 ? "wait" : "bot token");
    }
    discord.down = null;
    expect(discord.posts.size).toBe(0);
  });

  test("a code connects the Discord account that entered it, once, and leaves 100 Shiny in Goals", async () => {
    await putUp();
    // A player who still has the starter checklist.
    await sql(
      `INSERT INTO bym.event_progress (userid, event_id, data) VALUES (?, 'starter-checklist', '{"endedAt":1,"tribes":0}')
       ON CONFLICT (userid, event_id) DO UPDATE SET data = EXCLUDED.data`,
      [A]
    );
    const account = discordAccount();
    expect((await discord.deliver(discord.interaction(account))).body).toMatchObject({ type: 9, data: { custom_id: "connect-my-game-code" } });
    const shown = await code(A);
    expect(shown).toMatch(/^[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/);
    expect(redis.lives.get(`discord-link:code:${shown.replace("-", "")}`)).toBe(CODE_SECONDS);
    // As a phone's keyboard may write it.
    expect(await enter(account, ` ${shown.toLowerCase().replace("-", " – ")} `)).toBe(`${connected(A)} Go back to the game and collect your 100 Shiny in Goals.`);
    expect([await linkedTo(A), await waiting(A)]).toEqual([account.id, 100]);
    expect(told).toEqual([A]);
    const [list] = await sql(`SELECT (data->>'discordAt')::bigint AS at FROM bym.event_progress WHERE userid = ? AND event_id = 'starter-checklist'`, [A]);
    expect(Number(list?.at)).toBeGreaterThan(1_700_000_000);
    // Nobody can enter it again.
    expect(await enter(discordAccount(), shown)).toBe(LINK_REFUSALS.wrongCode);
    expect(await linkedTo(A)).toBe(account.id);
    // Nothing of a Discord id or a live code stays in Redis.
    expect([...redis.values.keys()].join()).not.toContain(account.id);
    expect(redis.values.has(`discord-link:code:${shown.replace("-", "")}`)).toBe(false);
  });

  test("two accounts enter one code at once: one connects", async () => {
    await putUp();
    const shown = await code(A);
    const accounts = [discordAccount(), discordAccount(), discordAccount()];
    const answers = await Promise.all(accounts.map((account) => enter(account, shown)));
    expect(answers.filter((words) => words.startsWith("Connected"))).toHaveLength(1);
    expect(answers.filter((words) => words === LINK_REFUSALS.wrongCode)).toHaveLength(2);
    expect(accounts.map((account) => account.id)).toContain(await linkedTo(A));
  });

  test("a new code ends the old one, also of two made at once; an ended code is refused", async () => {
    await putUp();
    const codes = await Promise.all([code(A), code(A), code(A)]);
    const live = codes.filter((one) => redis.values.has(`discord-link:code:${one.replace("-", "")}`));
    expect(live).toHaveLength(1);
    const next = await code(A);
    expect(await enter(discordAccount(), live[0]!)).toBe(LINK_REFUSALS.wrongCode);
    // Ten minutes later Redis has forgotten it.
    redis.values.delete(`discord-link:code:${next.replace("-", "")}`);
    expect(await enter(discordAccount(), next)).toBe(LINK_REFUSALS.wrongCode);
    expect(await linkedTo(A)).toBeNull();
  });

  test("a refusal of the Discord account connects nothing and leaves the code for the right one", async () => {
    await putUp();
    const taken = discordAccount();
    await linkAndMark(em(), B, { id: taken.id, name: taken.username }, FAKE_KEYS.DISCORD_LINK_HASH_KEY);
    const shown = await code(A);
    expect(await enter(discordAccount(3), shown)).toBe(LINK_REFUSALS.tooNew);
    expect(await enter(taken, shown)).toBe(LINK_REFUSALS.linkedElsewhere);
    expect(await linkedTo(A)).toBeNull();
    expect(await enter(discordAccount(), shown)).toContain(connected(A));
  });

  test("paid once per game account and once per Discord account, whichever way", async () => {
    await putUp();
    const account = discordAccount();
    await enter(account, await code(A));
    await disconnectLink(deps, await player(A));
    expect(await enter(account, await code(A))).toContain("No Shiny this time");
    await disconnectLink(deps, await player(A));
    expect(await enter(account, await code(B))).toContain("No Shiny this time");
    expect([await waiting(A), await waiting(B)]).toEqual([100, 0]);
  });

  test("the player's own state is looked at when the code is entered", async () => {
    await putUp();
    const shown = await code(A);
    const account = discordAccount();
    await sql(`UPDATE bym.save SET onboarding = '{"guide":{"state":"active","step":"welcome"}}' WHERE userid = ?`, [A]);
    expect(await enter(account, shown)).toBe(LINK_REFUSALS.tutorial);
    expect(await makeCode(deps, await player(A))).toEqual({ ok: false, reason: "tutorial" });
    await sql(`UPDATE bym.save SET onboarding = NULL WHERE userid = ?`, [A]).catch(() => sql(`UPDATE bym.save SET onboarding = '{}' WHERE userid = ?`, [A]));
    await switchLink(em(), false, A);
    expect(await enter(account, shown)).toBe(LINK_REFUSALS.off);
    await switchLink(em(), true, A);
    await sql(`UPDATE bym."user" SET banned = true WHERE userid = ?`, [A]);
    expect(await enter(account, shown)).toBe(LINK_REFUSALS.wrongCode);
    await sql(`UPDATE bym."user" SET banned = false WHERE userid = ?`, [A]);
    // Connected meanwhile the other way, with another account.
    await linkAndMark(em(), A, { id: discordAccount().id, name: "other" }, FAKE_KEYS.DISCORD_LINK_HASH_KEY);
    expect(await enter(account, shown)).toBe(LINK_REFUSALS.otherLinked);
    expect(await makeCode(deps, await player(A))).toEqual({ ok: false, reason: "otherLinked" });
  });

  test("ten tries an hour for one Discord account, then not even the right code", async () => {
    await putUp();
    const shown = await code(A);
    const guesser = discordAccount();
    const answers = await Promise.all(Array.from({ length: 12 }, (_, i) => enter(guesser, `AAAA-AAA${"BCDEFGHJKMNP"[i]}`)));
    expect(answers.filter((words) => words === LINK_REFUSALS.wrongCode)).toHaveLength(10);
    expect(await enter(guesser, shown)).toBe(LINK_REFUSALS.tooOften);
    expect(await enter(discordAccount(), shown)).toContain(connected(A));
  });

  test("only from our server and our application", async () => {
    await putUp();
    const shown = await code(A);
    for (const change of [{ guild_id: "900000000000000002" }, { guild_id: undefined }, { application_id: "900000000000000102" }, { member: undefined, user: { id: discordAccount().id } }]) {
      const { body } = await discord.deliver({ ...discord.interaction(discordAccount(), shown), ...change });
      expect(body.data.content).toContain("only in the Backyard Monsters Revamped server");
    }
    expect(await linkedTo(A)).toBeNull();
  });
});
