import { MikroORM } from "@mikro-orm/postgresql";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";

import { discordLinkSetup } from "../../config/DiscordLinkConfig.js";
import { Save } from "../../database/models/save.model.js";
import { User } from "../../database/models/user.model.js";
import { DISCORD_GOAL } from "../../game-data/goals.js";
import ormConfig from "../../mikro-orm.config.js";
import { FakeDiscordLink, FAKE_KEYS, type FakeAccount, type JoinTrouble } from "../../testing/fakeDiscordLink.js";
import { disconnectLink, finishLink, linkView, startLink, type LinkDeps } from "./link.js";
import { planGoalClaim } from "../goals/claim.js";
import { clearLinkProblem, lastLinkProblem } from "./oauth.js";
import { discordHash, linkAndMark, linkTotals, switchLink } from "./store.js";

/**
 * "Connect Discord" from the tap to the Shiny, against a pretend Discord
 * (real HTTP) and a real Postgres.
 *
 * Opt-in like the dashboard's other database tests: DASHBOARD_TEST_DB names a
 * throwaway database with every migration applied (never `bym`).
 */
const dbName = process.env.DASHBOARD_TEST_DB;
const A = 998_601;
const B = 998_602;
const DAY = 86_400_000;

let made = 0;
/** A Discord account made `days` ago. */
const discordAccount = (days = 400): FakeAccount => {
  made += 1;
  return { id: String((BigInt(Math.floor(Date.now() - days * DAY) - 1_420_070_400_000) << 22n) + BigInt(made)), username: `tester_${made}` };
};

const fakeRedis = () => {
  const values = new Map<string, string>();
  return {
    values,
    send: async (command: string, args: string[]) => {
      if (command === "GETDEL") {
        const value = values.get(args[0]!) ?? null;
        values.delete(args[0]!);
        return value;
      }
      expect([command, args[2], args[3]]).toEqual(["SET", "EX", "600"]);
      values.set(args[0]!, args[1]!);
      return "OK";
    },
  };
};

describe.skipIf(!dbName)("Connect Discord, end to end", () => {
  let orm: MikroORM;
  let discord: FakeDiscordLink;
  let redis: ReturnType<typeof fakeRedis>;
  let deps: LinkDeps;

  const em = () => orm.em.fork();
  const sql = <R = Record<string, any>>(query: string, params: unknown[] = []) => em().execute<R[]>(query, params);
  const setup = () => discordLinkSetup({ ...FAKE_KEYS, WEB_URL: "https://play.example.test/", DISCORD_LINK_API_URL: discord.apiUrl });
  const player = async (userid: number, stage = 205): Promise<User> => {
    const user = await em().findOneOrFail(User, { userid });
    return Object.assign(user, { save: { tutorialstage: stage } });
  };
  const shiny = async (userid: number) => Number((await sql(`SELECT credits FROM bym.save WHERE userid = ?`, [userid]))[0]!.credits);
  /** What collecting "Fan-Tastic" in Goals would pay now; 0 while it is not done. */
  const waiting = async (userid: number): Promise<number> => {
    const save = await em().findOneOrFail(Save, { userid });
    try {
      return planGoalClaim(save, DISCORD_GOAL, 1_800_000_000).grantShiny ?? 0;
    } catch {
      return 0;
    }
  };
  const row = async (userid: number) => (await sql(`SELECT discord_id, discord_tag, discord_verified FROM bym."user" WHERE userid = ?`, [userid]))[0]!;

  const approve = async (userid: number, account: FakeAccount) => {
    const started = await startLink(deps, await player(userid));
    if (!started.ok) throw new Error(started.reason);
    const back = discord.approve(started.url, account).searchParams;
    return { code: back.get("code")!, state: back.get("state")! };
  };
  const connect = async (userid: number, account: FakeAccount) => finishLink(deps, await player(userid), await approve(userid, account));

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("Never the game's own database");
    orm = await MikroORM.init({ ...ormConfig, dbName: dbName!, debug: false, pool: { min: 0, max: 8 } });
  });
  const clean = async () => {
    await sql(`DELETE FROM bym.discord_link_reward`);
    await sql(`UPDATE bym."user" SET save_basesaveid = NULL WHERE userid IN (?, ?)`, [A, B]);
    await sql(`DELETE FROM bym.save WHERE userid IN (?, ?)`, [A, B]);
    await sql(`DELETE FROM bym."user" WHERE userid IN (?, ?)`, [A, B]);
    await sql(`DELETE FROM bym.game_setting WHERE key = 'discord_link'`);
  };
  beforeEach(async () => {
    await clean();
    clearLinkProblem();
    discord = new FakeDiscordLink();
    redis = fakeRedis();
    deps = { em, redis, setup };
    for (const userid of [A, B]) {
      const fork = em();
      const user = fork.create(User, { userid, username: `zz_link_${userid}`, email: `zz_link_${userid}@example.test`, password: "x" } as never);
      fork.persist(user);
      await fork.flush();
      const [save] = await sql<{ basesaveid: number }>(
        `INSERT INTO bym.save (userid, saveuserid, baseid, type, points, basevalue, createtime, name, credits, attacks, takeover_date, created_at, lastupdate_at)
         VALUES (?, ?, ?, 'main', '0', '0', 0, 'yard', 1000, '[]', now(), now(), now()) RETURNING basesaveid`,
        [userid, userid, `${userid}00`]
      );
      await sql(`UPDATE bym."user" SET save_basesaveid = ? WHERE userid = ?`, [save!.basesaveid, userid]);
    }
    await switchLink(em(), true, A);
  });
  afterEach(() => discord.stop());
  afterAll(async () => {
    if (!orm) return;
    await clean();
    await orm.close();
  });

  test("connects, joins the server and leaves 100 Shiny to collect in Goals; Discord's token is given back", async () => {
    const account = discordAccount();
    expect(await linkView(em(), await player(A), setup())).toEqual({ available: true, linked: false, name: null, shiny: 100, code: null });
    expect(await connect(A, account)).toEqual({ ok: true, waiting: 100, view: { available: true, linked: true, name: account.username, shiny: 0, code: null } });
    expect(discord.members.has(account.id)).toBe(true);
    expect([await shiny(A), await waiting(A)]).toEqual([1000, 100]);
    expect(await row(A)).toEqual({ discord_id: account.id, discord_tag: account.username, discord_verified: true });
    expect(discord.tokens.size).toBe(0);
    const [paid] = await sql(`SELECT * FROM bym.discord_link_reward`);
    expect(paid).toMatchObject({ userid: A, amount: 100, discord_hash: discordHash(account.id, FAKE_KEYS.DISCORD_LINK_HASH_KEY) });
    expect(JSON.stringify(paid)).not.toContain(account.id);
    expect(await linkTotals(em())).toMatchObject({ on: true, linked: 1, paid: 1, shiny: 100 });
  });

  test("asks for the fewest scopes, at the exact return address, with a fresh state and PKCE", async () => {
    const [one, two] = [await startLink(deps, await player(A)), await startLink(deps, await player(A))];
    if (!one.ok || !two.ok) throw new Error("not started");
    const asked = new URL(one.url).searchParams;
    expect(Object.fromEntries(asked)).toMatchObject({
      scope: "identify guilds.join",
      redirect_uri: "https://play.example.test/discord",
      response_type: "code",
      code_challenge_method: "S256",
    });
    expect(asked.get("state")).not.toBe(new URL(two.url).searchParams.get("state"));
    expect(one.url).not.toContain(FAKE_KEYS.DISCORD_LINK_CLIENT_SECRET);
  });

  test("a player already in the server earns it too", async () => {
    const account = discordAccount();
    discord.members.add(account.id);
    expect(await connect(A, account)).toMatchObject({ ok: true, waiting: 100 });
  });

  test("the same return twice at once, and two tabs with two approvals, pay once", async () => {
    const account = discordAccount();
    const back = await approve(A, account);
    const other = await approve(A, account);
    const user = await player(A);
    const answers = await Promise.all([finishLink(deps, user, back), finishLink(deps, user, back), finishLink(deps, user, other)]);
    expect(answers.map((one) => (one.ok ? one.waiting : 0)).reduce((sum, waiting) => sum + waiting, 0)).toBe(100);
    expect(await waiting(A)).toBe(100);
    // Handed in once more later (a reload): connected, nothing more.
    expect(await finishLink(deps, user, back)).toMatchObject({ ok: true, waiting: 0 });
  });

  test("one Discord account on two game accounts at once: one connects and earns it", async () => {
    const account = discordAccount();
    const answers = await Promise.all([A, B].map((userid) => linkAndMark(em(), userid, { id: account.id, name: account.username }, FAKE_KEYS.DISCORD_LINK_HASH_KEY)));
    expect(answers.filter((one) => one.ok)).toEqual([{ ok: true, waiting: 100 }]);
    expect(answers.filter((one) => !one.ok)).toEqual([{ ok: false, reason: "linkedElsewhere" }]);
    expect((await waiting(A)) + (await waiting(B))).toBe(100);
  });

  test("disconnecting forgets the Discord account, and no way back earns it again; the first stays to collect", async () => {
    const [first, second] = [discordAccount(), discordAccount()];
    await connect(A, first);
    expect(await disconnectLink(deps, await player(A))).toEqual({ available: true, linked: false, name: null, shiny: 0, code: null });
    expect(await row(A)).toEqual({ discord_id: null, discord_tag: null, discord_verified: false });
    expect(await connect(A, first)).toMatchObject({ ok: true, waiting: 0 });
    await disconnectLink(deps, await player(A));
    // Another Discord account on the same game account, and the used Discord account on another game account.
    expect(await connect(A, second)).toMatchObject({ ok: true, waiting: 0 });
    expect(await connect(B, first)).toMatchObject({ ok: true, waiting: 0 });
    expect([await waiting(A), await waiting(B)]).toEqual([100, 0]);
    expect([await shiny(A), await shiny(B)]).toEqual([1000, 1000]);
  });

  test("a deleted game account's Discord account is not paid again", async () => {
    const account = discordAccount();
    await connect(A, account);
    await sql(`UPDATE bym.discord_link_reward SET userid = NULL WHERE userid = ?`, [A]);
    await sql(`DELETE FROM bym."user" WHERE userid = ?`, [A]);
    expect(await connect(B, account)).toMatchObject({ ok: true, waiting: 0 });
  });

  test("someone else's approval cannot be put on the player who sent the link", async () => {
    const back = await approve(A, discordAccount());
    expect(await finishLink(deps, await player(B), back)).toEqual({ ok: false, reason: "wrongAccount" });
    // And it is used up.
    expect(await finishLink(deps, await player(A), back)).toEqual({ ok: false, reason: "expired" });
    expect(discord.calls).toEqual([]);
  });

  test("refuses a young Discord account and one connected elsewhere before joining the server", async () => {
    const young = discordAccount(3);
    expect(await connect(A, young)).toEqual({ ok: false, reason: "tooNew" });
    const taken = discordAccount();
    await connect(B, taken);
    discord.members.clear();
    expect(await connect(A, taken)).toEqual({ ok: false, reason: "linkedElsewhere" });
    expect(discord.members.size).toBe(0);
    expect(discord.tokens.size).toBe(0);
    expect(await shiny(A)).toBe(1000);
  });

  test("refuses before the tutorial is over, while connected, and while switched off or not set up", async () => {
    // `devConfig.skipTutorial` counts every tutorial as over on a test server; a running guide never is.
    const learning = Object.assign(await player(A), { save: { tutorialstage: 5, onboarding: { guide: { state: "active", step: "welcome" } } } });
    expect(await startLink(deps, learning as User)).toEqual({ ok: false, reason: "tutorial" });
    await connect(A, discordAccount());
    expect(await startLink(deps, await player(A))).toEqual({ ok: false, reason: "otherLinked" });
    await switchLink(em(), false, A);
    expect(await startLink(deps, await player(B))).toEqual({ ok: false, reason: "off" });
    expect(await linkView(em(), await player(B), setup())).toBeNull();
    // A connected player still sees it, to disconnect.
    expect(await linkView(em(), await player(A), setup())).toMatchObject({ available: false, linked: true });
    await switchLink(em(), true, A);
    const bare: LinkDeps = { ...deps, setup: () => discordLinkSetup({}) };
    expect(await startLink(bare, await player(B))).toEqual({ ok: false, reason: "off" });
    expect(await linkView(em(), await player(B), discordLinkSetup({}))).toBeNull();
  });

  test.each([
    ["banned", "discordBanned", false],
    ["full", "serverFull", false],
    ["tooManyServers", "tooManyServers", false],
    ["unverified", "discordUnverified", false],
    ["noPermission", "discordDown", true],
  ] as [JoinTrouble, string, boolean][])("joining refused (%s): %s, nothing connected or paid", async (trouble, reason, ownersProblem) => {
    discord.joinTrouble = trouble;
    expect(await connect(A, discordAccount())).toEqual({ ok: false, reason } as never);
    expect(await row(A)).toMatchObject({ discord_verified: false });
    expect(await shiny(A)).toBe(1000);
    expect(discord.tokens.size).toBe(0);
    expect(lastLinkProblem() !== null).toBe(ownersProblem);
  });

  test("not in the server after all, or Discord down: nothing connected or paid", async () => {
    discord.vanish = true;
    expect(await connect(A, discordAccount())).toEqual({ ok: false, reason: "notInServer" });
    for (const status of [500, 429]) {
      const back = await approve(A, discordAccount());
      discord.down = status;
      expect(await finishLink(deps, await player(A), back)).toEqual({ ok: false, reason: "discordDown" });
      discord.down = null;
    }
    const back = await approve(A, discordAccount());
    expect(await finishLink({ ...deps, fetch: () => Promise.reject(new Error("no line")) }, await player(A), back)).toEqual({ ok: false, reason: "discordDown" });
    expect(await shiny(A)).toBe(1000);
  });

  test("a wrong key is told to the owner without the key", async () => {
    const wrong = () => discordLinkSetup({ ...FAKE_KEYS, DISCORD_LINK_CLIENT_SECRET: "other-secret", WEB_URL: "https://play.example.test", DISCORD_LINK_API_URL: discord.apiUrl });
    const back = await approve(A, discordAccount());
    expect(await finishLink({ ...deps, setup: wrong }, await player(A), back)).toEqual({ ok: false, reason: "discordDown" });
    expect(lastLinkProblem()?.words).toBe("Discord refused the Client ID or Client Secret.");
  });
});
