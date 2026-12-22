import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { MikroORM } from "@mikro-orm/postgresql";

import { CreateEventProgressTable } from "../../database/migrations/20261020_CreateEventProgressTable.js";
import ormConfig from "../../mikro-orm.config.js";
import { sqlProgressStore as store } from "./progressStore.js";

/**
 * `bym.event_progress` and its store against a real Postgres: the migration
 * (shape, run twice, foreign key), and each write's rule holding under
 * racing transactions.
 *
 * Opt-in: runs only when EVENTS_TEST_DB names a throwaway database with the
 * `bym` schema and the migrations applied, and refuses the shared `bym`.
 * Its players are `zz_ev_*`, user ids 995_000 and up.
 */
const dbName = process.env.EVENTS_TEST_DB;

const A = 995_001;
const B = 995_002;
const EVENT = "zz-test-event";

describe.skipIf(!dbName)("event progress on a real database", () => {
  let orm: MikroORM;
  const em = () => orm.em.fork();
  const sql = <R = Record<string, any>>(query: string, params: unknown[] = []) => em().execute<R[]>(query, params);

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("EVENTS_TEST_DB must be a throwaway database, not bym");
    orm = await MikroORM.init({ ...ormConfig, dbName, debug: false, pool: { min: 0, max: 10 } });
    for (const userid of [A, B]) {
      await sql(
        `INSERT INTO bym."user" (userid, username, email, password, blocked_users) VALUES (?, ?, ?, 'x', '[]') ON CONFLICT DO NOTHING`,
        [userid, `zz_ev_${userid}`, `zz_ev_${userid}@test.invalid`]
      );
    }
  });

  beforeEach(async () => {
    await sql(`DELETE FROM bym.event_progress WHERE userid IN (?, ?)`, [A, B]);
  });

  afterAll(async () => {
    if (!orm) return;
    await sql(`DELETE FROM bym."user" WHERE userid IN (?, ?)`, [A, B]);
    await orm.close();
  });

  test("the migration is additive and can run again", async () => {
    const migration = new CreateEventProgressTable(orm.em.getDriver(), orm.config);
    await migration.up();
    for (const query of migration.getQueries()) await sql(String(query));

    const columns = await sql<{ column_name: string; is_nullable: string }>(
      `SELECT column_name, is_nullable FROM information_schema.columns WHERE table_schema = 'bym' AND table_name = 'event_progress' ORDER BY ordinal_position`
    );
    expect(columns.map((one) => one.column_name)).toEqual([
      "userid",
      "event_id",
      "calendar_days",
      "calendar_last",
      "counter",
      "claimed_tiers",
      "data",
      "created_at",
      "updated_at",
      "counter_at",
    ]);
    const [seen] = await sql(
      `SELECT is_nullable FROM information_schema.columns WHERE table_schema = 'bym' AND table_name = 'user' AND column_name = 'whatsnew_seen'`
    );
    expect(seen).toEqual({ is_nullable: "YES" });
  });

  test("a calendar claim lands once per UTC day, up to the calendar's length", async () => {
    expect(await store.claimCalendarDay(em(), A, EVENT, "2026-10-28", 3)).toBe(1);
    expect(await store.claimCalendarDay(em(), A, EVENT, "2026-10-28", 3)).toBeNull();
    // A clock that went backwards claims nothing either.
    expect(await store.claimCalendarDay(em(), A, EVENT, "2026-10-27", 3)).toBeNull();
    expect(await store.claimCalendarDay(em(), A, EVENT, "2026-10-30", 3)).toBe(2);
    expect(await store.claimCalendarDay(em(), A, EVENT, "2026-10-31", 3)).toBe(3);
    expect(await store.claimCalendarDay(em(), A, EVENT, "2026-11-01", 3)).toBeNull();

    const progress = (await store.read(em(), A, [EVENT, "other"])).get(EVENT);
    expect(progress).toMatchObject({ calendarDays: 3, calendarLast: "2026-10-31", counter: 0, claimedTiers: [] });
    expect((await store.read(em(), B, [EVENT])).size).toBe(0);
  });

  test("racing claims of the same day: exactly one lands, first claim and later ones alike", async () => {
    const race = (day: string) =>
      Promise.all(
        Array.from({ length: 6 }, () => em().transactional((tx) => store.claimCalendarDay(tx, A, EVENT, day, 14)))
      );

    const first = await race("2026-10-28");
    expect(first.filter((day) => day !== null)).toEqual([1]);
    const second = await race("2026-10-29");
    expect(second.filter((day) => day !== null)).toEqual([2]);
  });

  test("ladder tiers: the counter adds up, a tier lands once and only once reached", async () => {
    expect(await store.claimTier(em(), A, EVENT, 0, 1)).toBe(false);
    expect(await store.addToCounter(em(), A, EVENT, 2)).toBe(2);
    expect(await store.addToCounter(em(), A, EVENT, 3)).toBe(5);
    expect(await store.claimTier(em(), A, EVENT, 1, 10)).toBe(false);

    const racing = await Promise.all(
      Array.from({ length: 5 }, () => em().transactional((tx) => store.claimTier(tx, A, EVENT, 0, 5)))
    );
    expect(racing.filter(Boolean)).toHaveLength(1);
    expect((await store.read(em(), A, [EVENT])).get(EVENT)).toMatchObject({ counter: 5, claimedTiers: [0] });
  });

  test("progress goes with the account", async () => {
    await store.addToCounter(em(), B, EVENT, 1);
    await sql(`DELETE FROM bym."user" WHERE userid = ?`, [B]);
    expect(await sql(`SELECT 1 FROM bym.event_progress WHERE userid = ?`, [B])).toEqual([]);
    await sql(
      `INSERT INTO bym."user" (userid, username, email, password, blocked_users) VALUES (?, ?, ?, 'x', '[]') ON CONFLICT DO NOTHING`,
      [B, `zz_ev_${B}`, `zz_ev_${B}@test.invalid`]
    );
  });

  test("a takeover counts once per outpost, even when two race", async () => {
    expect(await store.addTakeover(em(), A, EVENT, "700", 2_000_000)).toBe(2_000_000);
    const raced = await Promise.all([
      store.addTakeover(em(), A, EVENT, "701", 1_000_000),
      store.addTakeover(em(), A, EVENT, "701", 1_000_000),
    ]);
    expect(raced.filter((one) => one !== null)).toEqual([3_000_000]);
    expect(await store.addTakeover(em(), A, EVENT, "700", 2_000_000)).toBeNull();
    const progress = (await store.read(em(), A, [EVENT])).get(EVENT)!;
    expect(progress.counter).toBe(3_000_000);
    expect(progress.data.taken).toEqual(["700", "701"]);
    // Points from loot or picks on the same row still add.
    expect(await store.addToCounter(em(), A, EVENT, 5)).toBe(3_000_005);
  });

  test("a Krallen Hunt's penalty lands once, keeps the row's loot and is told once", async () => {
    const HUNT = "krallen-2099-01";
    await sql(`DELETE FROM bym.event_progress WHERE userid = ? AND event_id = ?`, [A, HUNT]);
    expect(await store.addToCounter(em(), A, HUNT, 40_000_000)).toBe(40_000_000);
    const raced = await Promise.all([
      store.recordKrallenPenalty(em(), A, HUNT, 3, 2),
      store.recordKrallenPenalty(em(), A, HUNT, 3, 2),
    ]);
    expect(raced.filter(Boolean)).toHaveLength(1);
    // A player with no row gets one.
    expect(await store.recordKrallenPenalty(em(), B, HUNT, 1, 0)).toBe(true);
    const progress = (await store.read(em(), A, [HUNT])).get(HUNT)!;
    expect(progress.counter).toBe(40_000_000);
    expect(progress.data.krallenPenalty).toEqual({ from: 3, to: 2, told: false });
    expect(await store.takeKrallenNotices(em(), A)).toEqual([{ event: HUNT, from: 3, to: 2 }]);
    expect(await store.takeKrallenNotices(em(), A)).toEqual([]);
    expect(await store.takeKrallenNotices(em(), B)).toEqual([{ event: HUNT, from: 1, to: 0 }]);
    await sql(`DELETE FROM bym.event_progress WHERE event_id = ?`, [HUNT]);
  });

  test("an unknown player cannot have progress", async () => {
    await expect(store.addToCounter(em(), 995_999, EVENT, 1)).rejects.toThrow();
  });
});
