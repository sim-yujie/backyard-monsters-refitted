import Router from "@koa/router";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, mock, spyOn, test } from "bun:test";
import { MikroORM } from "@mikro-orm/postgresql";
import { randomUUID } from "node:crypto";

/**
 * The owner's repairs against a real Postgres, through their real addresses:
 * the guard, the preview that writes nothing, the confirm that refuses what
 * changed, one press done once, the limits, and above all a player's own
 * action and a repair at the same moment, both ways round.
 *
 * Opt-in: runs only when DASHBOARD_TEST_DB names a throwaway database with
 * every migration applied (never `bym`). Players are `reptest*`, from 995001.
 */

mock.module("../../server.js", () => ({ postgres: {}, redis: {} }));

const { mountAdminRepairRoutes } = await import("./repairs.js");
const { makeAdminGuard } = await import("../../services/admin/adminGuard.js");
const { default: ormConfig } = await import("../../mikro-orm.config.js");
const { REPAIR_LIMITS } = await import("../../config/RepairConfig.js");
const { User } = await import("../../database/models/user.model.js");
const { costOf } = await import("../../game-data/buildingCosts.js");
const { runYardAction } = await import("../yard/yardAction.js");
const { yardSpeedupAction } = await import("../yard/speedup.js");
const { yardCancelUpgradeAction, yardUpgradeAction } = await import("../yard/upgrade.js");
const { giveShiny } = await import("../../services/admin/shinyAwards.js");
const { normaliseJsonBody } = await import("../../middleware/jsonBody.js");
const { logger } = await import("../../utils/logger.js");

const dbName = process.env.DASHBOARD_TEST_DB;
const OWNER = 995001;
const PLAYER = 995002;
const OTHER = 995003;
const BOT = 995004;
const ALL = [OWNER, PLAYER, OTHER, BOT];
const LIST = ALL.join(",");
const TICKET = "995000000000001";
const OLD_EMAIL = "reptest.old@test.invalid";
const NEW_EMAIL = "reptest.new@test.invalid";
const TOWER = 21;
const FULL = costOf(TOWER, "main")!.costs[4]![4];

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const nowSeconds = () => Math.floor(Date.now() / 1000);

const ADDRESSES = [
  ["GET", "/admin/players/:id/repairs"],
  ["POST", "/admin/players/:id/repairs/preview"],
  ["POST", "/admin/players/:id/repairs"],
  ["GET", "/admin/repairs"],
  ["POST", "/admin/discordbot/tickets/:id/critical"],
] as const;

/** What went out of the database's reach: sessions ended, emails sent. */
const out = { sessions: [] as string[], resets: [] as string[], told: [] as string[], shown: [] as number[], resetAllowed: true, mailFails: false, sessionsFail: false };
const mail = async (list: string[], to: string) => {
  if (out.mailFails) throw Object.assign(new Error(`550 no mailbox ${to}`), { code: "EENVELOPE" });
  list.push(to);
};

const mounted = (em: () => any, userid: number | null = OWNER) => {
  const guard = makeAdminGuard(
    async (ctx, next) => {
      if (userid === null) throw new Error("signed out");
      ctx.authUser = { userid } as never;
      await next();
    },
    (id) => id === OWNER
  );
  const router = new Router();
  mountAdminRepairRoutes(router, "/admin", guard as never, {
    em,
    isGameTeam: (id) => id === OWNER,
    account: {
      endSessions: async ({ email }) => {
        if (out.sessionsFail) throw new Error("redis is away");
        out.sessions.push(email);
      },
      clearLoginFailures: async () => undefined,
      mayEmailReset: async () => out.resetAllowed,
      newResetToken: () => "a-token",
      sendResetLink: (_id, email) => mail(out.resets, email),
      sendEmailChanged: (_id, email) => mail(out.told, email),
    },
    afterYard: async () => undefined,
    showNow: async (id) => void out.shown.push(id),
  });
  return router;
};

const callOn = async (router: Router, method: string, path: string, id: string | number, body?: unknown, query: object = {}) => {
  const layer = router.stack.find((one) => one.methods.includes(method) && one.path === path)!;
  const ctx = { params: { id: String(id), apiVersion: "v1.7.10-beta" }, query, headers: {}, request: { body: normaliseJsonBody(body) }, method, path, set: () => undefined } as any;
  const run = async (i: number): Promise<void> => void (await layer.stack[i]?.(ctx, () => run(i + 1)));
  await run(1); // the first is the address's version check
  return ctx as { status: number; body: any };
};

test("a player, the service account or anyone signed out gets the plain 404 of an unknown address", async () => {
  const touched = mock(() => {
    throw new Error("the database was asked");
  });
  for (const who of [PLAYER, null]) {
    const router = mounted(touched, who);
    expect(router.stack).toHaveLength(ADDRESSES.length);
    for (const [method, path] of ADDRESSES) expect(await callOn(router, method, path, PLAYER, {})).toMatchObject({ status: 404, body: "Not Found" });
  }
  expect(touched).not.toHaveBeenCalled();
});

describe.skipIf(!dbName)("the owner's repairs on a real database", () => {
  let orm: MikroORM;
  let router: Router;
  const saves = new Map<number, number>();

  const sql = <R = Record<string, any>>(query: string, params: unknown[] = []) => orm.em.fork().execute<R[]>(query, params);
  const saveOf = async (userid = PLAYER) => (await sql(`SELECT * FROM bym.save WHERE basesaveid = ?`, [saves.get(userid)]))[0]!;
  const records = () => sql(`SELECT * FROM bym.player_repair WHERE userid IN (${LIST}) ORDER BY id`);
  const messages = () => sql(`SELECT * FROM bym.message WHERE targetid = ? ORDER BY updatetime`, [PLAYER]);
  const preview = (repair: object, id = PLAYER) => callOn(router, "POST", "/admin/players/:id/repairs/preview", id, { repair });
  const confirm = (repair: object, press: object, id = PLAYER) =>
    callOn(router, "POST", "/admin/players/:id/repairs", id, { repair, reason: "a test", message: null, requestId: randomUUID(), ...press });
  const look = (id = PLAYER) => callOn(router, "GET", "/admin/players/:id/repairs", id);
  const seen = async (repair: object): Promise<string> => {
    const answer = await preview(repair);
    if (answer.status !== 200) throw new Error(JSON.stringify(answer.body));
    return answer.body.preview.seen;
  };

  const silo = (id: number) => ({ [id]: { id, t: 6, l: 10, X: id * 100, Y: 400 } });
  const BUILDINGS = {
    "1": { id: 1, t: 14, l: 8, X: 0, Y: 0 },
    ...silo(2),
    ...silo(3),
    ...silo(4),
    ...silo(6),
    ...silo(7),
    "5": { id: 5, t: TOWER, l: 4, X: 300, Y: 0, cU: 600, cL: FULL, hp: "broken" },
    "8": { id: 8, t: TOWER, l: 2, X: 500, Y: 0, cU: 2000, cL: 2000 },
    "9": { id: 9, t: 15, l: 1, X: 700, Y: 0 },
    "10": { id: 10, t: TOWER, l: 1, X: 900, Y: 0 },
    "11": { id: 11, t: 8, l: 2, X: 900, Y: 300 },
  };
  const STUCK = { kind: "stuck", problem: "building:5:damageMark", fix: "restart" };

  const put = async (columns: Record<string, unknown>, userid = PLAYER) => {
    const names = Object.keys(columns);
    await sql(`UPDATE bym.save SET ${names.map((name) => `"${name}" = ?`).join(", ")} WHERE basesaveid = ?`, [
      ...names.map((name) => (typeof columns[name] === "object" && columns[name] !== null ? JSON.stringify(columns[name]) : columns[name])),
      saves.get(userid),
    ]);
  };

  const reset = async () => {
    await sql(`DELETE FROM bym.player_repair WHERE userid IN (${LIST})`);
    await sql(`DELETE FROM bym.shiny_award WHERE userid IN (${LIST})`);
    await sql(`DELETE FROM bym.discord_ticket_critical WHERE channel_id = ?`, [TICKET]);
    await sql(`DELETE FROM bym.discord_ticket WHERE channel_id = ?`, [TICKET]);
    await sql(`DELETE FROM bym.bug_report WHERE userid IN (${LIST})`);
    await sql(`UPDATE bym.thread SET last_message_id = NULL WHERE targetid IN (${LIST})`);
    await sql(`DELETE FROM bym.message WHERE targetid IN (${LIST})`);
    await sql(`DELETE FROM bym.thread WHERE targetid IN (${LIST})`);
    await sql(`UPDATE bym."user" SET email = ?, reset_token = 'pending' WHERE userid = ?`, [OLD_EMAIL, PLAYER]);
    for (const id of [PLAYER, OTHER]) {
      await put(
        {
          buildingdata: BUILDINGS,
          buildinghealthdata: {},
          resources: { r1: 1000, r2: 1000, r3: 1000, r4: 1000 },
          monsters: { housed: { C1: 2 }, h: [], hcc: [] },
          lockerdata: { C1: { t: 2 }, C2: { t: 2 } },
          academy: {},
          storedata: { BEW: { q: 4 } },
          credits: 5000,
          savetime: nowSeconds(),
          attackid: 0,
          attacks: [],
          points: "0",
        },
        id
      );
    }
    Object.assign(out, { sessions: [], resets: [], told: [], shown: [], resetAllowed: true, mailFails: false, sessionsFail: false });
  };

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("DASHBOARD_TEST_DB must be a throwaway database, not bym");
    orm = await MikroORM.init({ ...ormConfig, dbName, debug: false, pool: { min: 0, max: 12 } });
    router = mounted(() => orm.em.fork());
    await clean();
    for (const userid of ALL) {
      await sql(`INSERT INTO bym."user" (userid, username, email, password, blocked_users) VALUES (?, ?, ?, 'x', '[]') ON CONFLICT DO NOTHING`, [userid, `reptest${userid % 10}`, `reptest${userid}@test.invalid`]);
      const [row] = await sql(
        `INSERT INTO bym.save (userid, saveuserid, baseid, type, points, basevalue, createtime, name, credits, attacks, takeover_date, created_at, lastupdate_at)
         VALUES (?, ?, ?, 'main', '0', '0', 0, 'yard', 0, '[]', now(), now(), now()) RETURNING basesaveid`,
        [userid, userid, `${userid}00`]
      );
      saves.set(userid, Number(row!.basesaveid));
      await sql(`UPDATE bym."user" SET save_basesaveid = ? WHERE userid = ?`, [row!.basesaveid, userid]);
    }
    await sql(`INSERT INTO bym.bot (userid, seed, persona, level, level_since) VALUES (?, 1, 'x', 1, now())`, [BOT]);
  });
  beforeEach(reset);
  afterEach(() => mock.restore());
  afterAll(async () => {
    if (!orm) return;
    await reset();
    await clean();
    await orm.close(true);
  });

  /** The players themselves; also what a run that broke off left. */
  const clean = async () => {
    await sql(`DELETE FROM bym.notification WHERE userid IN (${LIST})`).catch(() => undefined);
    await sql(`UPDATE bym."user" SET save_basesaveid = NULL WHERE userid IN (${LIST})`);
    await sql(`DELETE FROM bym.save WHERE userid IN (${LIST})`);
    await sql(`DELETE FROM bym.bot WHERE userid = ?`, [BOT]);
    await sql(`DELETE FROM bym."user" WHERE userid IN (${LIST})`);
  };

  /* ── The shared path ─────────────────────────────────────────────── */

  test("the look and the preview write nothing at all", async () => {
    const before = await saveOf();
    const looked = await look();
    expect(looked.status).toBe(200);
    expect(looked.body.yards).toMatchObject([{ baseid: null, name: "Main yard", problems: [{ id: "building:5:damageMark", fixes: ["restart", "finish"] }], jobs: { running: 1, waiting: 1, busy: 2 }, workers: 5 }]);
    for (const repair of [STUCK, { kind: "resources", r1: 500 }, { kind: "monsters", monsters: { C1: 3 } }, { kind: "shiny", amount: 10 }, { kind: "signOut" }, { kind: "resetEmail" }, { kind: "changeEmail", email: NEW_EMAIL }]) {
      expect(await preview(repair)).toMatchObject({ status: 200, body: { preview: { kind: repair.kind } } });
    }
    expect(await saveOf()).toEqual(before);
    expect(await records()).toEqual([]);
    expect(await messages()).toEqual([]);
    expect([out.sessions, out.resets, out.told]).toEqual([[], [], []]);
  });

  test("a confirm does it and records who, when, why, before and after, with the player's message", async () => {
    const [{ id: report }] = (await sql(`INSERT INTO bym.bug_report (userid, message) VALUES (?, 'my tower is stuck') RETURNING id`, [PLAYER])) as [{ id: string }];
    const done = await confirm(STUCK, { seen: await seen(STUCK), reason: "the mark was unreadable", message: "All good again!", reportId: Number(report) });
    expect(done).toMatchObject({ status: 200, body: { already: false, repair: { kind: "stuck", yard: "Main yard", reason: "the mark was unreadable", message: "All good again!", by: OWNER, bugReportId: Number(report) } } });
    const { buildingdata } = await saveOf();
    expect(buildingdata["5"].hp).toBeUndefined();
    expect(buildingdata["5"].cU).toBeGreaterThan(590);
    expect(buildingdata["5"].l).toBe(4);
    const [record] = await records();
    expect(record!.changes).toContainEqual({ label: "Damage mark", before: "Cannot be read", after: "Gone, at full health" });
    expect(Date.now() - new Date(record!.repaired_at).getTime()).toBeLessThan(10_000);
    const [message] = await messages();
    expect(message).toMatchObject({ message: "All good again!", messagetype: "team" });
    expect((await sql(`SELECT mail_thread_id FROM bym.bug_report WHERE id = ?`, [report]))[0]!.mail_thread_id).toBe(message!.threadid);
    expect(out.shown).toEqual([PLAYER]);
    // In the case it came from, and on the player's page.
    expect((await callOn(router, "GET", "/admin/repairs", "", undefined, { report: String(report) })).body.repairs).toHaveLength(1);
    expect((await look()).body.repairs).toHaveLength(1);
    expect((await look()).body.yards[0].problems).toEqual([]);
  });

  test("a confirm of something that changed is refused, does nothing and shows the new look", async () => {
    const old = await seen(STUCK);
    await put({ buildingdata: { ...BUILDINGS, "5": { ...BUILDINGS["5"], cU: 300 } } });
    const refused = await confirm(STUCK, { seen: old });
    expect(refused).toMatchObject({ status: 409, body: { reason: "changed", preview: { kind: "stuck" } } });
    expect(refused.body.preview.seen).not.toBe(old);
    expect((await saveOf()).buildingdata["5"].hp).toBe("broken");
    expect(await records()).toEqual([]);
    // The new look can be confirmed as it is.
    expect((await confirm(STUCK, { seen: refused.body.preview.seen })).status).toBe(200);
  });

  test("a made-up preview is refused", async () => {
    expect(await confirm({ kind: "resources", r1: 500 }, { seen: "0".repeat(32) })).toMatchObject({ status: 409, body: { reason: "changed" } });
    expect(await confirm({ kind: "shiny", amount: 5 }, { seen: "0".repeat(32) })).toMatchObject({ status: 409, body: { reason: "changed" } });
    expect(await confirm({ kind: "signOut" }, { seen: "0".repeat(32) })).toMatchObject({ status: 409, body: { reason: "changed" } });
    expect(await records()).toEqual([]);
  });

  test("a double press, and a retry after it, do it once", async () => {
    for (const repair of [STUCK, { kind: "resources", r2: 700 }, { kind: "monsters", monsters: { C2: 1 } }, { kind: "shiny", amount: 40 }, { kind: "signOut" }, { kind: "changeEmail", email: NEW_EMAIL }]) {
      await reset();
      const press = { requestId: randomUUID(), seen: await seen(repair), checked: true, message: "Hello" };
      const both = await Promise.all([confirm(repair, press), confirm(repair, press)]);
      const again = await confirm(repair, press);
      expect([...both, again].map(({ status }) => status)).toEqual([200, 200, 200]);
      expect([...both.map(({ body }) => body.already)].sort()).toEqual([false, true]);
      expect(again.body.already).toBe(true);
      expect(await records()).toHaveLength(1);
      const save = await saveOf();
      if (repair.kind === "resources") expect(Number(save.resources.r2)).toBe(1700);
      if (repair.kind === "monsters") expect(save.monsters.housed).toEqual({ C1: 2, C2: 1 });
      if (repair.kind === "shiny") expect(Number(save.credits)).toBe(5040);
      expect(await messages()).toHaveLength(["signOut", "changeEmail"].includes(repair.kind) ? 0 : 1);
    }
    // One press's id is no good for another player or another repair.
    const [record] = await records();
    expect(await confirm({ kind: "signOut" }, { requestId: record!.request_id, seen: "0".repeat(32) })).toMatchObject({ status: 409, body: { reason: "badRequest" } });
    expect(await confirm({ kind: "changeEmail", email: NEW_EMAIL }, { requestId: record!.request_id, seen: "0".repeat(32), checked: true }, OTHER)).toMatchObject({ status: 409, body: { reason: "badRequest" } });
  });

  test("when any part fails, nothing is kept: no repair, no record, no message", async () => {
    await sql(`CREATE FUNCTION bym.reptest_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.targetid = ${PLAYER} THEN RAISE EXCEPTION 'no'; END IF; RETURN NEW; END; $$`);
    await sql(`CREATE TRIGGER reptest_fail BEFORE INSERT ON bym.message FOR EACH ROW EXECUTE FUNCTION bym.reptest_fail()`);
    const before = await saveOf();
    try {
      for (const repair of [STUCK, { kind: "resources", r2: 700 }, { kind: "monsters", monsters: { C2: 1 } }, { kind: "shiny", amount: 40 }]) {
        expect(await confirm(repair, { seen: await seen(repair), message: "Hello" })).toMatchObject({ status: 500, body: { reason: "failed" } });
      }
    } finally {
      await sql(`DROP TRIGGER reptest_fail ON bym.message`);
      await sql(`DROP FUNCTION bym.reptest_fail()`);
    }
    expect(await saveOf()).toEqual(before);
    expect(await records()).toEqual([]);
    expect(await sql(`SELECT 1 FROM bym.shiny_award WHERE userid = ?`, [PLAYER])).toEqual([]);
    // And an account change whose sessions cannot be ended.
    out.sessionsFail = true;
    const repair = { kind: "changeEmail", email: NEW_EMAIL };
    expect((await confirm(repair, { seen: await seen(repair), checked: true })).status).toBe(500);
    expect((await sql(`SELECT email, reset_token FROM bym."user" WHERE userid = ?`, [PLAYER]))[0]).toEqual({ email: OLD_EMAIL, reset_token: "pending" });
    expect(await records()).toEqual([]);
  });

  test("a computer-run player, a missing one, and a case of someone else are refused", async () => {
    expect(await look(BOT)).toMatchObject({ status: 409, body: { reason: "bot" } });
    expect(await preview({ kind: "shiny", amount: 5 }, 999_999_99)).toMatchObject({ status: 409, body: { reason: "noPlayer" } });
    const [{ id }] = (await sql(`INSERT INTO bym.bug_report (userid, message) VALUES (?, 'x') RETURNING id`, [OTHER])) as [{ id: string }];
    expect(await confirm({ kind: "resources", r1: 5 }, { seen: await seen({ kind: "resources", r1: 5 }), reportId: Number(id) })).toMatchObject({ status: 409, body: { reason: "notTheirCase" } });
    expect(await confirm({ kind: "resources", r1: 5 }, { seen: "0".repeat(32), reason: "  " })).toMatchObject({ status: 409, body: { reason: "badRequest" } });
  });

  /* ── The player is online ────────────────────────────────────────── */

  /** How many are waiting for a lock on this database. */
  const waiting = async (): Promise<number> =>
    Number((await sql(`SELECT count(*) AS n FROM pg_stat_activity WHERE datname = ? AND wait_event_type = 'Lock'`, [dbName]))[0]!.n);

  /** Starts `first`, then `second` once the first waits for the yard, then lets both go. Postgres serves them in that order. */
  const inOrder = async <A, B>(first: () => Promise<A>, second: () => Promise<B>): Promise<[A, B]> => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    let locked!: () => void;
    const taken = new Promise<void>((resolve) => (locked = resolve));
    const holder = orm.em.fork().transactional(async (tx) => {
      await tx.execute(`SELECT 1 FROM bym.save WHERE basesaveid = ? FOR UPDATE`, [saves.get(PLAYER)]);
      locked();
      await held;
    });
    await taken;
    const until = async (count: number) => {
      for (let i = 0; i < 200 && (await waiting()) < count; i++) await sleep(10);
      expect(await waiting()).toBe(count);
    };
    const one = first();
    await until(1);
    const two = second();
    await until(2);
    release();
    await holder;
    return Promise.all([one, two]);
  };

  const plays = async (action: any, body: object) => {
    const em = orm.em.fork();
    // Read before the lock, as every request of the game does.
    const user = (await em.findOne(User, { userid: PLAYER }, { populate: ["save"] }))!;
    return runYardAction(em, user, action, body);
  };

  test("the player spends Shiny on another job at the same moment: both stay, whichever comes first", async () => {
    for (const playerFirst of [true, false]) {
      await reset();
      const press = { seen: await seen(STUCK) };
      const [play, repair] = [() => plays(yardSpeedupAction, { id: 8, item: "SP4" }), () => confirm(STUCK, press)];
      const [first, second] = await inOrder<any, any>(playerFirst ? play : repair, playerFirst ? repair : play);
      expect([first.status, second.status]).toEqual([200, 200]);
      const save = await saveOf();
      expect(save.buildingdata["5"].hp).toBeUndefined();
      expect(save.buildingdata["5"].cU).toBeGreaterThan(500);
      expect(save.buildingdata["8"]).toMatchObject({ l: 3 });
      expect(save.buildingdata["8"].cU).toBeUndefined();
      expect(Number(save.credits)).toBeLessThan(5000);
      expect(await records()).toHaveLength(1);
      // The player's own answer after the repair already shows it, so their game draws it.
      if (!playerFirst) expect(second.body.buildingdata["5"].hp).toBeUndefined();
    }
  });

  test("the player spends resources while some are given back: the pool is exact both ways round", async () => {
    const repair = { kind: "resources", r1: 700_000, r2: 700_000 };
    const [r1, r2] = costOf(TOWER, "main")!.costs[1]!;
    for (const playerFirst of [true, false]) {
      await reset();
      await put({ resources: { r1: 5_000_000, r2: 5_000_000, r3: 5_000_000, r4: 5_000_000 } });
      const press = { seen: await seen(repair) };
      const [play, give] = [() => plays(yardUpgradeAction, { id: 10 }), () => confirm(repair, press)];
      const [first, second] = await inOrder<any, any>(playerFirst ? play : give, playerFirst ? give : play);
      expect([first.status, first.body.error, second.status, second.body.error]).toEqual([200, 0, 200, 0]);
      const save = await saveOf();
      expect(Number(save.resources.r1)).toBe(5_700_000 - r1);
      expect(Number(save.resources.r2)).toBe(5_700_000 - r2);
      expect(save.buildingdata["10"].cU).toBeGreaterThan(0);
    }
  });

  test("the player spends Shiny while Shiny is given back: neither is lost", async () => {
    const repair = { kind: "shiny", amount: 300 };
    for (const playerFirst of [true, false]) {
      await reset();
      const press = { seen: await seen(repair) };
      const [play, give] = [() => plays(yardSpeedupAction, { id: 8, item: "SP4" }), () => confirm(repair, press)];
      const [first, second] = await inOrder<any, any>(playerFirst ? play : give, playerFirst ? give : play);
      const played = playerFirst ? first : second;
      expect([first.status, second.status]).toEqual([200, 200]);
      expect(Number((await saveOf()).credits)).toBe(5300 - played.body.report.credits);
    }
  });

  test("the player cancels the very job being repaired: never both", async () => {
    const LONG = { kind: "stuck", problem: "building:8:tooLong", fix: "restart" };
    const long = { ...BUILDINGS, "8": { ...BUILDINGS["8"], cU: 90_000_000, cL: 90_000_000 } };
    // The cancel first: nothing is stuck any more, so the repair does nothing and is not recorded.
    await put({ buildingdata: long });
    const press = { seen: await seen(LONG) };
    const [cancelled, refused] = await inOrder<any, any>(() => plays(yardCancelUpgradeAction, { id: 8 }), () => confirm(LONG, press));
    expect(cancelled.status).toBe(200);
    expect(refused).toMatchObject({ status: 409, body: { reason: "notStuck" } });
    expect((await saveOf()).buildingdata["8"].cU).toBeUndefined();
    expect(await records()).toEqual([]);
    // The repair first: the player then cancels a normal job.
    await reset();
    await put({ buildingdata: long });
    const again = { seen: await seen(LONG) };
    const [repaired, after] = await inOrder<any, any>(() => confirm(LONG, again), () => plays(yardCancelUpgradeAction, { id: 8 }));
    expect([repaired.status, after.status]).toEqual([200, 200]);
    expect((await saveOf()).buildingdata["8"].cU).toBeUndefined();
    expect(await records()).toHaveLength(1);
  });

  test("a yard under attack is left alone", async () => {
    const press = { seen: await seen(STUCK) };
    await put({ attackid: 77, attacks: [{ starttime: nowSeconds(), userid: OTHER, name: "x" }] });
    for (const answer of [await preview(STUCK), await confirm(STUCK, press), await preview({ kind: "resources", r1: 5 })]) {
      expect(answer).toMatchObject({ status: 409, body: { reason: "underAttack" } });
    }
    expect(await records()).toEqual([]);
  });

  /* ── Giving back ─────────────────────────────────────────────────── */

  test("resources never go above what storage holds, and what does not fit is said", async () => {
    await put({ buildingdata: { "1": BUILDINGS["1"] }, resources: { r1: 0, r2: 0, r3: 0, r4: 0 } });
    const { body } = await look();
    const cap = body.holds.resources.cap as number;
    const repair = { kind: "resources", r1: cap + 5000 };
    const looked = await preview(repair);
    expect(looked.body.preview.warnings[0]).toContain("The other 5,000 is not given");
    expect((await confirm(repair, { seen: looked.body.preview.seen })).status).toBe(200);
    expect(Number((await saveOf()).resources.r1)).toBe(cap);
    // Only what arrived counts towards the day.
    expect((await look()).body.today.r1).toBe(cap);
    expect(await preview({ kind: "resources", r1: 5 })).toMatchObject({ status: 409, body: { reason: "full" } });
  });

  test("the limits of one repair and of a day hold, for three presses at once too", async () => {
    const { once, day } = REPAIR_LIMITS.resource;
    expect(await preview({ kind: "resources", r1: once + 1 })).toMatchObject({ status: 409, body: { reason: "overLimit" } });
    const repair = { kind: "resources", r1: once };
    const press = await seen(repair);
    const three = await Promise.all([1, 2, 3].map(() => confirm(repair, { seen: press })));
    expect(three.map(({ status }) => status).sort()).toEqual([200, 200, 409]);
    expect(three.find(({ status }) => status === 409)!.body.reason).toBe("overDay");
    expect(Number((await saveOf()).resources.r1)).toBe(1000 + day);
    // Another resource has its own limit; a day later the first is open again.
    expect((await preview({ kind: "resources", r2: once })).status).toBe(200);
    await sql(`UPDATE bym.player_repair SET repaired_at = now() - interval '25 hours' WHERE userid = ?`, [PLAYER]);
    expect((await preview({ kind: "resources", r1: 5 })).status).toBe(200);
  });

  test("Shiny has its limits, and a gift from the old dashboard counts too", async () => {
    const { once, day } = REPAIR_LIMITS.shiny;
    expect(await preview({ kind: "shiny", amount: once + 1 })).toMatchObject({ status: 409, body: { reason: "overLimit" } });
    await giveShiny(orm.em.fork(), { userid: PLAYER, amount: day - 10, reason: "old", bugReportId: null, requestId: randomUUID() }, OWNER, nowSeconds());
    expect(await preview({ kind: "shiny", amount: 11 })).toMatchObject({ status: 409, body: { reason: "overDay" } });
    const ten = { kind: "shiny", amount: 10 };
    const press = await seen(ten);
    const both = await Promise.all([confirm(ten, { seen: press }), confirm(ten, { seen: press })]);
    expect(both.map(({ status }) => status).sort()).toEqual([200, 409]);
    expect(Number((await saveOf()).credits)).toBe(5000 + day);
  });

  test("monsters: only unlocked kinds, only what fits, and the limit", async () => {
    expect(await preview({ kind: "monsters", monsters: { C5: 1 } })).toMatchObject({ status: 409, body: { reason: "locked" } });
    expect(await preview({ kind: "monsters", monsters: { C999: 1 } })).toMatchObject({ status: 409, body: { reason: "locked" } });
    expect(await preview({ kind: "monsters", monsters: { IC1: 1 } })).toMatchObject({ status: 409, body: { reason: "badRequest" } });
    expect(await preview({ kind: "monsters", monsters: { C1: -4 } })).toMatchObject({ status: 409, body: { reason: "badRequest" } });
    // A level 1 Housing holds 200.
    const { space } = (await look()).body.holds.monsters.find((one: { id: string }) => one.id === "C1");
    const room = Math.floor(200 / space) - 2;
    expect(await preview({ kind: "monsters", monsters: { C1: room + 1 } })).toMatchObject({ status: 409, body: { reason: "full" } });
    const repair = { kind: "monsters", monsters: { C1: room } };
    expect((await confirm(repair, { seen: await seen(repair) })).status).toBe(200);
    expect((await saveOf()).monsters).toMatchObject({ housed: { C1: room + 2 }, h: [], hcc: [] });
    expect((await look()).body.today.space).toBe(room * space);
    expect(await preview({ kind: "monsters", monsters: { C1: Math.ceil(REPAIR_LIMITS.monsterSpace.once / space) + 1 } })).toMatchObject({ status: 409, body: { reason: "overLimit" } });
  });

  /* ── Account help ────────────────────────────────────────────────── */

  test("the reset email: once per press, within the game's own limit, and a failed one says so", async () => {
    const repair = { kind: "resetEmail" };
    const done = await confirm(repair, { seen: await seen(repair) });
    expect(done).toMatchObject({ status: 200, body: { repair: { delivery: "sent" } } });
    expect(out.resets).toEqual([OLD_EMAIL]);
    const token = async () => (await sql(`SELECT reset_token FROM bym."user" WHERE userid = ?`, [PLAYER]))[0]!.reset_token;
    expect(await token()).toMatch(/^[0-9a-f]{64}$/);
    out.resetAllowed = false;
    await sql(`UPDATE bym."user" SET reset_token = 'kept' WHERE userid = ?`, [PLAYER]);
    expect(await confirm(repair, { seen: await seen(repair) })).toMatchObject({ status: 409, body: { reason: "tooMany" } });
    expect(await token()).toBe("kept");
    expect(await records()).toHaveLength(1);
    Object.assign(out, { resetAllowed: true, mailFails: true });
    expect(await confirm(repair, { seen: await seen(repair) })).toMatchObject({ status: 200, body: { repair: { delivery: "failed" } } });
  });

  test("the email change: checked, unique and valid; ends every session, clears the reset, tells the old address", async () => {
    const repair = { kind: "changeEmail", email: ` ${NEW_EMAIL.toUpperCase()} ` };
    const press = await seen(repair);
    expect(await confirm(repair, { seen: press })).toMatchObject({ status: 409, body: { reason: "notChecked" } });
    expect(await preview({ kind: "changeEmail", email: "not an email" })).toMatchObject({ status: 409, body: { reason: "badRequest" } });
    expect(await preview({ kind: "changeEmail", email: OLD_EMAIL })).toMatchObject({ status: 409, body: { reason: "sameEmail" } });
    expect(await preview({ kind: "changeEmail", email: `reptest${OTHER}@test.invalid` })).toMatchObject({ status: 409, body: { reason: "emailTaken" } });
    expect(await preview({ kind: "changeEmail", email: NEW_EMAIL }, OWNER)).toMatchObject({ status: 409, body: { reason: "gameTeam" } });

    const done = await confirm(repair, { seen: press, checked: true });
    expect(done).toMatchObject({ status: 200, body: { repair: { delivery: "sent" } } });
    expect((await sql(`SELECT email, reset_token FROM bym."user" WHERE userid = ?`, [PLAYER]))[0]).toEqual({ email: NEW_EMAIL, reset_token: "" });
    expect(new Set(out.sessions)).toEqual(new Set([OLD_EMAIL, NEW_EMAIL]));
    expect(out.told).toEqual([OLD_EMAIL]);
    // Neither address is anywhere in the record or the answer.
    const text = JSON.stringify([await records(), done.body, (await look()).body]);
    expect(text).not.toContain(OLD_EMAIL);
    expect(text).not.toContain(NEW_EMAIL);
    expect(text).toContain("r•••••");
  });

  test("the address is taken between the look and the press: refused, nothing changed", async () => {
    const repair = { kind: "changeEmail", email: NEW_EMAIL };
    const press = await seen(repair);
    await sql(`UPDATE bym."user" SET email = ? WHERE userid = ?`, [NEW_EMAIL, OTHER]);
    try {
      expect(await confirm(repair, { seen: press, checked: true })).toMatchObject({ status: 409, body: { reason: "emailTaken" } });
    } finally {
      await sql(`UPDATE bym."user" SET email = ? WHERE userid = ?`, [`reptest${OTHER}@test.invalid`, OTHER]);
    }
    expect(await records()).toEqual([]);
    expect(out.sessions).toEqual([]);
  });

  test("no email reaches the log, whatever goes wrong", async () => {
    const lines: unknown[] = [];
    for (const level of ["debug", "info", "warn", "error"] as const) spyOn(logger, level).mockImplementation(((...args: unknown[]) => void lines.push(args)) as never);
    for (const level of ["log", "info", "warn", "error"] as const) spyOn(console, level).mockImplementation((...args: unknown[]) => void lines.push(args));
    const repair = { kind: "changeEmail", email: NEW_EMAIL };
    out.mailFails = true;
    expect((await confirm(repair, { seen: await seen(repair), checked: true })).body.repair.delivery).toBe("failed");
    await reset();
    // A query that fails carries its values in its text.
    await sql(`ALTER TABLE bym."user" ADD CONSTRAINT reptest_no CHECK (email <> '${NEW_EMAIL}')`);
    try {
      expect(await confirm(repair, { seen: await seen(repair), checked: true })).toMatchObject({ status: 500, body: { reason: "failed" } });
    } finally {
      await sql(`ALTER TABLE bym."user" DROP CONSTRAINT reptest_no`);
    }
    const reset2 = { kind: "resetEmail" };
    out.mailFails = true;
    await confirm(reset2, { seen: await seen(reset2) });
    const text = lines.map((line) => Bun.inspect(line)).join("\n");
    expect(text).toContain("EENVELOPE");
    expect(text).not.toContain("reptest.");
  });

  test("signing out everywhere ends the sessions and changes nothing else", async () => {
    const repair = { kind: "signOut" };
    expect((await confirm(repair, { seen: await seen(repair) })).status).toBe(200);
    expect(out.sessions).toEqual([OLD_EMAIL]);
    expect((await sql(`SELECT email, reset_token FROM bym."user" WHERE userid = ?`, [PLAYER]))[0]).toEqual({ email: OLD_EMAIL, reset_token: "pending" });
  });

  /* ── Critical tickets ────────────────────────────────────────────── */

  test("a critical ticket is set to solved or not critical, only with a note", async () => {
    await sql(`INSERT INTO bym.discord_ticket_critical (channel_id, reason, title, marked_by, marked_at) VALUES (?, 'lost_progress', 'reptest', 'bot', now())`, [TICKET]);
    const set = (body: object, id = TICKET) => callOn(router, "POST", "/admin/discordbot/tickets/:id/critical", id, body);
    const state = async () => (await sql(`SELECT state, note FROM bym.discord_ticket_critical WHERE channel_id = ?`, [TICKET]))[0];
    expect(await set({ state: "solved", note: " " })).toMatchObject({ status: 409, body: { reason: "badRequest", error: "Write a short note first." } });
    expect(await set({ state: "open", note: "x" })).toMatchObject({ status: 409, body: { reason: "badRequest" } });
    expect(await set({ state: "solved", note: "x" }, "995000000000009")).toMatchObject({ status: 409, body: { reason: "notFound" } });
    expect(await state()).toMatchObject({ state: "open" });
    expect((await set({ state: "solved", note: "Gave the Shiny back" })).status).toBe(200);
    expect(await state()).toEqual({ state: "solved", note: "Gave the Shiny back" });
  });
});
