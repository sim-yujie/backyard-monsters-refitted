import { afterAll, beforeAll, describe, expect, mock, test } from "bun:test";
import { MikroORM, RequestContext } from "@mikro-orm/postgresql";

/**
 * The map's plan book on a real Postgres: every saved plan as what it needs,
 * the starts the cap counts, and a stamp the own-yard load gives the same.
 *
 * Opt-in like the other database tests: only when REPEAT_TEST_DB names a
 * throwaway database with every migration applied (never `bym`). The player
 * is `pbtest_997711`.
 */
const dbName = process.env.REPEAT_TEST_DB;
const PLAYER = 997711;

const postgres: { orm?: MikroORM; em?: unknown } = {};
mock.module("../../../server.js", () => ({ postgres, redis: {} }));

const ormConfig = (await import("../../../mikro-orm.config.js")).default;
const { planBookOf, planStampOf, savedPlanFor } = await import("./planBook.js");

describe.skipIf(!dbName)("the map's plan book on a real database", () => {
  let orm: MikroORM;
  const sql = (text: string, params: unknown[] = []) => orm.em.fork().execute(text, params);
  const inRequest = <T>(run: () => Promise<T>): Promise<T> => RequestContext.create(orm.em, run);
  const clean = async () => {
    await sql(`DELETE FROM bym.repeat_start WHERE userid = ?`, [PLAYER]);
    await sql(`DELETE FROM bym.attack_plan WHERE userid = ?`, [PLAYER]);
    await sql(`DELETE FROM bym."user" WHERE userid = ?`, [PLAYER]);
  };
  const addPlan = (wmid: number, level: number, recorded: string, plan: unknown) =>
    sql(`INSERT INTO bym.attack_plan (userid, wmid, level, slot, baseid, plan, recorded_at) VALUES (?, ?, ?, 'last', '10000000240208', ?::jsonb, ?)`, [
      PLAYER,
      wmid,
      level,
      JSON.stringify(plan),
      recorded,
    ]);

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("REPEAT_TEST_DB must be a throwaway database, not bym");
    orm = await MikroORM.init({ ...ormConfig, dbName, debug: false, pool: { min: 0, max: 4 } });
    postgres.orm = orm;
    Object.defineProperty(postgres, "em", { get: () => orm.em, configurable: true });
    await clean();
    await sql(
      `INSERT INTO bym."user" (userid, username, email, password, blocked_users, banned) VALUES (?, 'pbtest_997711', 'pbtest_997711@test.invalid', 'x', '[]', false)`,
      [PLAYER]
    );
  });
  afterAll(async () => {
    if (!orm) return;
    await clean();
    await orm.close(true);
  });

  test("a player with nothing saved: an empty book, stamp 0", async () => {
    expect(await inRequest(() => planBookOf(PLAYER))).toEqual({ plans: [], starts: [], stamp: [0, 0] });
    expect(await inRequest(() => planStampOf(PLAYER))).toEqual([0, 0]);
  });

  test("the plans as what they need, never their drops; the stamp is the load's", async () => {
    const fling = (t: number, monsters: Record<string, number>) => ({ kind: "fling", t, x: 612, y: -77, r: 300, monsters });
    await addPlan(11, 35, "2026-12-30T10:00:00.750Z", { v: 1, tick: 900, events: [fling(10, { C1: 5 }), fling(20, { C1: 9 }), { kind: "bomb", t: 30, x: 612, y: 2, id: "pb1" }] });
    await addPlan(31, 40, "2026-12-31T10:00:00Z", { v: 1, tick: 900, events: [fling(10, { C2: 3 })] });
    // One that no longer reads is left out, but its time counts, so the stamp never asks for it again.
    await addPlan(1, 30, "2026-12-31T11:00:00.999Z", { v: 9 });
    const started = Math.floor(Date.now() / 1000) - 100;
    await sql(`INSERT INTO bym.repeat_start (userid, started_at) VALUES (?, to_timestamp(?)), (?, to_timestamp(?))`, [PLAYER, started, PLAYER, started - 90_000]);

    const book = await inRequest(() => planBookOf(PLAYER));
    expect(book.plans.map(({ tribe, level }) => [tribe, level]).sort()).toEqual([["Dreadnaut", 40], ["Kozu", 35]]);
    const kozu = book.plans.find((plan) => plan.level === 35)!;
    expect(kozu).toMatchObject({ monsters: { C1: 14 }, bombs: ["pb1"], recordedOn: { baseid: "10000000240208", x: 240, y: 208 }, flings: [{ m: { C1: 9 } }] });
    expect(JSON.stringify(book)).not.toContain("612");
    expect(book.starts).toEqual([started]);
    expect(book.stamp).toEqual([Date.parse("2026-12-31T11:00:00Z") / 1000, started]);
    expect(await inRequest(() => planStampOf(PLAYER))).toEqual(book.stamp);
    expect(await inRequest(() => savedPlanFor(PLAYER, { wmid: 11, level: 35 }))).toEqual(kozu);
  });
});
