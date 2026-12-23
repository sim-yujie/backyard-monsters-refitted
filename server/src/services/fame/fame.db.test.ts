import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import Router from "@koa/router";
import { MikroORM } from "@mikro-orm/postgresql";
import Koa, { type Context, type Next } from "koa";
import bodyParser from "koa-bodyparser";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";

import ormConfig from "../../mikro-orm.config.js";
import { getGameVersion } from "../../config/VersionManifestConfig.js";
import { mountProfileRoutes } from "../../controllers/profile/routes.js";
import { FAME_BANNER } from "../../game-data/fame.js";
import { makeWordFilter } from "../chat/badWords.js";
import { listNotifications } from "../notifications/notifications.js";
import { DELETED_PLAYER_NAME, deleteAccount, findAccount } from "../privacy/deleteAccount.js";
import { earnedTitles } from "../titles/titles.js";
import { fameGives, fameTotal, giveFame, type FameGive } from "./fame.js";
import { fameBoard } from "./fameBoard.js";

/**
 * Fame against a real Postgres (beta 13): every refusal, one a week whatever
 * arrives at once, who learns what, the month's list, the titles and the
 * card, and a deleted account.
 *
 * Opt-in: runs only when DASHBOARD_TEST_DB names a throwaway database with
 * every migration applied (never `bym`). Players are `fametest_*`, account
 * numbers from 996500. Everything is deleted afterwards.
 */

const dbName = process.env.DASHBOARD_TEST_DB;

const GIVER = 996500;
const FRIEND = 996501;
const OTHER = 996502;
const LOW = 996503;
/** Givers for the totals, each level 20 or more. */
const CROWD = Array.from({ length: 100 }, (_, i) => 996510 + i);
const ALL = [GIVER, FRIEND, OTHER, LOW, ...CROWD];
const LIST = ALL.join(",");

/** Wednesday 2 December 2026, noon UTC: week of Monday 30 November. */
const WED = new Date("2026-12-02T12:00:00Z");
const NEXT_MONDAY = Date.UTC(2026, 11, 7) / 1000;
const later = (from: Date, ms: number) => new Date(from.getTime() + ms);
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

describe.skipIf(!dbName)("fame on a real database", () => {
  let orm: MikroORM;
  let server: Server;
  let base = "";
  let now = WED;
  const em = () => orm.em.fork();
  const sql = <R = Record<string, any>>(query: string, params: unknown[] = []) => em().execute<R[]>(query, params);

  const addPlayer = async (userid: number) => {
    const name = `fametest_${userid}`;
    await sql(`INSERT INTO bym."user" (userid, username, email, password, blocked_users) VALUES (?, ?, ?, 'x', '[]') ON CONFLICT DO NOTHING`, [
      userid,
      name,
      `${name}@test.invalid`,
    ]);
    const [save] = await sql(
      `INSERT INTO bym.save (userid, saveuserid, baseid, type, points, basevalue, createtime, name, credits, attacks,
                             takeover_date, created_at, lastupdate_at)
       VALUES (?, ?, ?, 'main', ?, '0', 0, 'yard', 0, '[]', now(), now(), now()) RETURNING basesaveid`,
      [userid, userid, `${userid}00`, userid === LOW ? "0" : "50000000"],
    );
    await sql(`UPDATE bym."user" SET save_basesaveid = ? WHERE userid = ?`, [save!.basesaveid, userid]);
  };

  const clean = async () => {
    await sql(`DELETE FROM bym.fame WHERE receiver_userid IN (${LIST}) OR giver_userid IN (${LIST})`);
    for (const table of ["notification", "player_banner", "player_title", "player_profile", "play_link"]) {
      await sql(`DELETE FROM bym.${table} WHERE userid IN (${LIST})`);
    }
  };

  const call = async (method: string, path: string, as: number, body?: unknown) => {
    const response = await fetch(`${base}/api/${getGameVersion() ?? "v"}${path}`, {
      method,
      headers: { Authorization: `Bearer ${as}`, "Content-Type": "application/json" },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    return { status: response.status, text, body: JSON.parse(text) as any };
  };

  /** Fame put straight in the table, from the crowd, `count` of it a minute apart. */
  const seed = async (receiver: number, count: number, from: Date, givers = CROWD) => {
    for (let i = 0; i < count; i++) {
      await sql(`INSERT INTO bym.fame (giver_userid, receiver_userid, week, reason, given_at) VALUES (?, ?, date_trunc('week', ?::timestamptz AT TIME ZONE 'UTC')::date, 'battle', ?)`, [
        givers[i]!,
        receiver,
        from,
        later(from, i * 60_000),
      ]);
    }
  };

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("DASHBOARD_TEST_DB must be a throwaway database, not bym");
    orm = await MikroORM.init({ ...ormConfig, dbName, debug: false, pool: { min: 0, max: 12 } });
    for (const userid of ALL) await addPlayer(userid);
    const app = new Koa();
    const router = new Router();
    const pass = async (_ctx: Context, next: Next) => next();
    mountProfileRoutes(router, {
      em,
      signedIn: [
        async (ctx: Context, next: Next) => {
          ctx.authUser = { userid: Number(ctx.get("Authorization").slice(7)) } as never;
          await next();
        },
      ],
      adminOnly: pass,
      limiters: { read: pass, write: pass, upload: pass, report: pass, image: pass, showcase: pass },
      filter: () => makeWordFilter({}),
      now: () => now,
    });
    app.use(bodyParser());
    app.use(router.routes());
    server = app.listen(0);
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }, 60_000);

  beforeEach(async () => {
    now = WED;
    await clean();
    await sql(`UPDATE bym."user" SET blocked_users = '[]', banned = false WHERE userid IN (${LIST})`);
  });

  afterAll(async () => {
    if (!orm) return;
    server?.close();
    await clean();
    await sql(`UPDATE bym."user" SET save_basesaveid = NULL WHERE userid IN (${LIST})`);
    await sql(`DELETE FROM bym.save WHERE userid IN (${LIST})`);
    await sql(`DELETE FROM bym."user" WHERE userid IN (${LIST})`);
    await orm.close();
  }, 60_000);

  test("one a week: the second is refused until Monday 00:00 UTC, and it is not saved up", async () => {
    expect(await giveFame(em(), GIVER, FRIEND, "battle", WED)).toMatchObject({ outcome: "given", total: 1 });
    expect(await giveFame(em(), GIVER, OTHER, "trade", WED)).toEqual({
      outcome: "refused",
      give: { can: false, reason: "usedThisWeek", nextAt: NEXT_MONDAY },
    });
    const sunday = new Date(NEXT_MONDAY * 1000 - 1);
    expect((await giveFame(em(), GIVER, OTHER, "trade", sunday)).outcome).toBe("refused");
    // Weeks go by without giving: still only one.
    const third = later(new Date(NEXT_MONDAY * 1000), 14 * DAY);
    expect((await giveFame(em(), GIVER, OTHER, "trade", third)).outcome).toBe("given");
    expect((await giveFame(em(), GIVER, CROWD[0]!, "trade", third)).outcome).toBe("refused");
    expect((await giveFame(em(), CROWD[1]!, OTHER, "trade", new Date(NEXT_MONDAY * 1000))).outcome).toBe("given");
  });

  test("ten requests at once, to ten players or to one, give exactly one", async () => {
    const many = await Promise.all(CROWD.slice(0, 10).map((to) => giveFame(em(), GIVER, to, "battle", WED)));
    expect(many.filter((one) => one.outcome === "given")).toHaveLength(1);
    for (const one of many) if (one.outcome === "refused") expect(one.give.reason).toBe("usedThisWeek");
    expect((await sql(`SELECT 1 FROM bym.fame WHERE giver_userid = ?`, [GIVER])).length).toBe(1);

    const same = await Promise.all(Array.from({ length: 10 }, () => giveFame(em(), OTHER, FRIEND, "battle", WED)));
    expect(same.filter((one) => one.outcome === "given")).toHaveLength(1);
    expect(await fameTotal(em(), FRIEND)).toBe(1);
  });

  test("the same player only after 4 weeks", async () => {
    await giveFame(em(), GIVER, FRIEND, "battle", WED);
    const nextAt = later(WED, 28 * DAY).getTime() / 1000;
    expect(await giveFame(em(), GIVER, FRIEND, "battle", later(WED, 28 * DAY - 1000))).toEqual({
      outcome: "refused",
      give: { can: false, reason: "recently", nextAt },
    });
    expect((await giveFame(em(), GIVER, FRIEND, "battle", later(WED, 28 * DAY))).outcome).toBe("given");
  });

  test("refused: oneself, nobody, a banned player, a block on either side, under level 20", async () => {
    const reasons = async (giver: number, to: number) => {
      const give = (await fameGives(em(), giver, [to], WED)).get(to)!;
      return give.can ? "can" : give.reason;
    };
    expect(await reasons(GIVER, GIVER)).toBe("self");
    expect(await reasons(GIVER, 999_999_999)).toBe("notFound");
    expect(await reasons(LOW, GIVER)).toBe("lowLevel");
    // Anyone can receive.
    expect(await reasons(GIVER, LOW)).toBe("can");
    await sql(`UPDATE bym."user" SET blocked_users = ?::jsonb WHERE userid = ?`, [JSON.stringify([FRIEND]), GIVER]);
    expect(await reasons(GIVER, FRIEND)).toBe("unavailable");
    expect(await reasons(FRIEND, GIVER)).toBe("unavailable");
    await sql(`UPDATE bym."user" SET banned = true WHERE userid = ?`, [OTHER]);
    expect(await reasons(GIVER, OTHER)).toBe("notFound");

    for (const [giver, to] of [[GIVER, GIVER], [LOW, GIVER], [GIVER, FRIEND], [FRIEND, GIVER], [GIVER, OTHER]] as const) {
      expect((await giveFame(em(), giver, to, "mate", WED)).outcome).toBe("refused");
    }
    expect((await sql(`SELECT 1 FROM bym.fame WHERE receiver_userid IN (${LIST})`)).length).toBe(0);
  });

  test("refused: the same network and browser on the same day; not another day, network or browser", async () => {
    const mark = (userid: number, day: string, net: string, dev: string) =>
      sql(`INSERT INTO bym.play_link (day, userid, net, dev, device, logins) VALUES (?, ?, ?, ?, 'pc', 1)`, [day, userid, net, dev]);
    await mark(GIVER, "2026-12-01", "home", "chrome");
    await mark(FRIEND, "2026-12-01", "home", "chrome");
    await mark(OTHER, "2026-12-01", "home", "safari");
    await mark(CROWD[0]!, "2026-12-02", "home", "chrome");
    await mark(CROWD[1]!, "2026-12-01", "work", "chrome");
    const gives = await fameGives(em(), GIVER, [FRIEND, OTHER, CROWD[0]!, CROWD[1]!, CROWD[2]!], WED);
    expect([...gives.values()]).toEqual([{ can: false, reason: "samePlace" }, ...Array.from({ length: 4 }, (): FameGive => ({ can: true }))]);
    expect((await fameGives(em(), FRIEND, [GIVER], WED)).get(GIVER)).toEqual({ can: false, reason: "samePlace" });
    const refused = await call("POST", `/bm/profile/${FRIEND}/fame`, GIVER, { reason: "battle" });
    expect([refused.status, refused.body.reason, refused.body.error]).toEqual([409, "samePlace", "You play from the same place as this player."]);
    expect(await fameTotal(em(), FRIEND)).toBe(0);
  });

  test("the route: a fixed reason only, then the new total; a refusal says why", async () => {
    for (const reason of [undefined, "", "because", "toString", 3]) {
      const bad = await call("POST", `/bm/profile/${FRIEND}/fame`, GIVER, { reason });
      expect([bad.status, bad.body.reason]).toEqual([400, "badReason"]);
    }
    expect((await call("GET", `/bm/profile/${FRIEND}`, GIVER)).body.profile.giveFame).toEqual({ can: true });
    const done = await call("POST", `/bm/profile/${FRIEND}/fame`, GIVER, { reason: "taught" });
    expect(done.status).toBe(200);
    expect(done.body).toMatchObject({ fame: 1, giveFame: { can: false, reason: "recently" } });
    const again = await call("POST", `/bm/profile/${OTHER}/fame`, GIVER, { reason: "taught" });
    expect(again.status).toBe(409);
    expect(again.body).toMatchObject({ reason: "usedThisWeek", giveFame: { nextAt: NEXT_MONDAY } });
    expect((await call("POST", `/bm/profile/999999999/fame`, OTHER, { reason: "taught" })).status).toBe(404);
  });

  test("only the receiver learns who and why: their bell, and no other answer", async () => {
    await call("POST", `/bm/profile/${FRIEND}/fame`, GIVER, { reason: "battle" });
    const [notice, ...rest] = await listNotifications(em(), FRIEND, WED);
    expect(rest).toEqual([]);
    expect(notice).toMatchObject({
      kind: "friend",
      read: false,
      jobs: [{ event: "fame", userid: GIVER, username: `fametest_${GIVER}`, reason: "Helped me in battle" }],
    });
    for (const viewer of [OTHER, GIVER, FRIEND]) {
      const { text, body } = await call("GET", `/bm/profile/${FRIEND}`, viewer);
      expect(body.profile.stats.fame).toBe(1);
      expect(text).not.toContain(`fametest_${GIVER}`);
      expect(text).not.toContain("Helped me in battle");
      expect(text).not.toContain('"battle"');
    }
    const board = JSON.stringify(await fameBoard(em(), OTHER, WED));
    expect(board).not.toContain(String(GIVER));
    expect(board).not.toContain("battle");
    expect(await listNotifications(em(), OTHER, WED)).toEqual([]);
    expect(await listNotifications(em(), GIVER, WED)).toEqual([]);
  });

  test("the month's list: this UTC month only, ties to whoever got there first, no banned players", async () => {
    const dec = new Date("2026-12-01T00:00:00Z");
    await seed(GIVER, 3, new Date("2026-11-30T20:00:00Z"));
    // OTHER reaches 2 before FRIEND does; LOW has 3 but is banned later on.
    await seed(OTHER, 2, dec, CROWD.slice(10));
    await seed(FRIEND, 2, later(dec, HOUR), CROWD.slice(20));
    await seed(LOW, 3, later(dec, 2 * HOUR), CROWD.slice(30));
    const names = async (at: Date, as = FRIEND) => {
      const board = await fameBoard(em(), as, at);
      const mine = board.top.filter((row) => ALL.includes(row.userId));
      return { rows: mine.map((row) => [row.userId, row.fame]), you: board.you?.userId ?? null };
    };
    expect(await names(WED)).toEqual({ rows: [[LOW, 3], [OTHER, 2], [FRIEND, 2]], you: FRIEND });
    await sql(`UPDATE bym."user" SET banned = true WHERE userid = ?`, [LOW]);
    expect((await names(WED)).rows).toEqual([[OTHER, 2], [FRIEND, 2]]);
    // The last month's own list, and a fresh one on the 1st.
    expect((await names(new Date("2026-11-30T23:59:59Z"))).rows).toEqual([[GIVER, 3]]);
    expect(await names(new Date("2027-01-01T00:00:00Z"))).toEqual({ rows: [], you: null });
    // The total on the profile is for all time.
    expect(await fameTotal(em(), GIVER)).toBe(3);
  });

  test("titles at 5, 25 and 100; the 100th fame gives the card, once", async () => {
    const mine = async () => [...(await earnedTitles(em(), FRIEND, WED)).keys()].filter((id) => ["helping-hand", "backyard-friend", "backyard-hero"].includes(id)).sort();
    const cards = async () => (await sql(`SELECT banner_id FROM bym.player_banner WHERE userid = ?`, [FRIEND])).map((row) => row.banner_id);
    const month = new Date("2026-11-03T00:00:00Z");
    await seed(FRIEND, 4, month);
    expect(await mine()).toEqual([]);
    await giveFame(em(), GIVER, FRIEND, "battle", WED);
    expect(await mine()).toEqual(["helping-hand"]);
    await seed(FRIEND, 20, month, CROWD.slice(4));
    expect(await mine()).toEqual(["backyard-friend", "helping-hand"]);
    await seed(FRIEND, 73, month, CROWD.slice(24));
    expect(await fameTotal(em(), FRIEND)).toBe(98);
    expect(await cards()).toEqual([]);
    // The 99th and the 100th at once: the card still comes.
    await Promise.all([OTHER, CROWD[99]!].map((from) => giveFame(em(), from, FRIEND, "trade", WED)));
    expect(await fameTotal(em(), FRIEND)).toBe(100);
    expect(await mine()).toEqual(["backyard-friend", "backyard-hero", "helping-hand"]);
    expect(await cards()).toEqual([FAME_BANNER]);
  });

  test("a deleted account: fame it got goes; fame it gave stays, with nothing left of the giver", async () => {
    await giveFame(em(), CROWD[50]!, FRIEND, "battle", WED);
    await giveFame(em(), GIVER, CROWD[50]!, "battle", WED);
    const redis = { send: async (command: string) => (command === "SCAN" ? ["0", []] : []) };
    await deleteAccount(orm.em, redis, await findAccount(orm.em, `id:${CROWD[50]}`));
    expect(await fameTotal(em(), CROWD[50]!)).toBe(0);
    expect(await sql(`SELECT giver_userid, reason FROM bym.fame WHERE receiver_userid = ?`, [FRIEND])).toEqual([{ giver_userid: null, reason: "battle" }]);
    const [notice] = await listNotifications(em(), FRIEND, WED);
    expect(notice!.jobs).toEqual([{ event: "fame", userid: 0, username: DELETED_PLAYER_NAME, reason: "Helped me in battle" }]);
    // The fame GIVER gave them went with them, so this week's is free again.
    expect((await fameGives(em(), GIVER, [OTHER], WED)).get(OTHER)).toEqual({ can: true });
  });
});
