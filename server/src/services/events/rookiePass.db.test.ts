import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { MikroORM } from "@mikro-orm/postgresql";

import ormConfig from "../../mikro-orm.config.js";
import { sqlPassStore } from "./dailyPass.js";
import { ROOKIE_PASS, rookieStartOf } from "./rookiePass.js";
import { CHECKLIST_EVENT_ID, sqlChecklistStore } from "./starterChecklist.js";

/**
 * The Rookie Pass and the starter checklist on a real Postgres (the daily
 * pass's SQL with one reward, no one-set legacy): the UTC day-1 edge (the
 * tutorial ends at 23:50, claim 1 is open until 00:00), one a day, 7 in all,
 * only inside the 10 days, two racing claims, and the checklist's Discord tap
 * kept once.
 *
 * Opt-in: runs only when EVENTS_TEST_DB names a throwaway database with the
 * `bym` schema and the migrations applied, and refuses the shared `bym`.
 * Its players are `zz_rp_*`, user ids 995_201 and up.
 */
const dbName = process.env.EVENTS_TEST_DB;

const A = 995_201;
const B = 995_202;
const DAY = 86_400;
/** 2027-01-15T00:00:00Z. */
const MIDNIGHT = Date.UTC(2027, 0, 15) / 1000;
/** The tutorial ends at 23:50 UTC. */
const ENDED = MIDNIGHT + DAY - 600;

describe.skipIf(!dbName)("Rookie Pass on a real database", () => {
  let orm: MikroORM;
  const em = () => orm.em.fork();
  const sql = <R = Record<string, any>>(query: string, params: unknown[] = []) => em().execute<R[]>(query, params);
  const store = sqlPassStore(ROOKIE_PASS);

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("EVENTS_TEST_DB must be a throwaway database, not bym");
    orm = await MikroORM.init({ ...ormConfig, dbName, debug: false, pool: { min: 0, max: 10 } });
    for (const userid of [A, B]) {
      await sql(
        `INSERT INTO bym."user" (userid, username, email, password, blocked_users) VALUES (?, ?, ?, 'x', '[]') ON CONFLICT DO NOTHING`,
        [userid, `zz_rp_${userid}`, `zz_rp_${userid}@test.invalid`]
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

  test("tutorial ends 23:50 UTC: claim 1 is open at once and until 00:00; day 2 opens another", async () => {
    await store.start(em(), A, rookieStartOf(ENDED));
    expect(await store.claim(em(), A, "coupon", ENDED + 60)).toBe(true);
    expect(await store.claim(em(), A, "coupon", MIDNIGHT + DAY - 1)).toBe(false);
    expect(await store.claim(em(), A, "coupon", MIDNIGHT + DAY)).toBe(true);
    expect(await store.read(em(), A)).toEqual({
      start: MIDNIGHT,
      uses: { coupon: [ENDED + 60, MIDNIGHT + DAY] },
      lastDay: { coupon: "2027-01-16" },
    });
  });

  test("day 1 missed: at 00:00 one claim, not two", async () => {
    await store.start(em(), A, rookieStartOf(ENDED));
    expect(await store.claim(em(), A, "coupon", MIDNIGHT + DAY + 5)).toBe(true);
    expect(await store.claim(em(), A, "coupon", MIDNIGHT + DAY + 6)).toBe(false);
  });

  test("7 in all, and none from 00:00 after day 10", async () => {
    await store.start(em(), A, MIDNIGHT);
    for (let day = 0; day < 7; day++) expect(await store.claim(em(), A, "coupon", MIDNIGHT + day * DAY + 1)).toBe(true);
    expect(await store.claim(em(), A, "coupon", MIDNIGHT + 8 * DAY)).toBe(false);

    await store.start(em(), B, MIDNIGHT);
    expect(await store.claim(em(), B, "coupon", MIDNIGHT + 10 * DAY)).toBe(false);
    expect(await store.claim(em(), B, "coupon", MIDNIGHT + 10 * DAY - 1)).toBe(true);
  });

  test("two claims racing on one day: only one lands", async () => {
    await store.start(em(), A, MIDNIGHT);
    const results = await Promise.all(
      Array.from({ length: 4 }, () => orm.em.fork().transactional((tx) => store.claim(tx, A, "coupon", MIDNIGHT + 50)))
    );
    expect(results.filter(Boolean)).toHaveLength(1);
  });

  test("the checklist's Discord tap is kept once", async () => {
    await sqlChecklistStore.start(em(), A, { endedAt: ENDED, tribes: 1 });
    await sqlChecklistStore.start(em(), A, { endedAt: ENDED + 9, tribes: 5 });
    await sqlChecklistStore.discord(em(), A, ENDED + 100);
    await sqlChecklistStore.discord(em(), A, ENDED + 200);
    expect(await sqlChecklistStore.read(em(), A)).toEqual({ endedAt: ENDED, tribes: 1, discordAt: ENDED + 100 });
    const [row] = await sql<{ n: number }>(`SELECT count(*)::int AS n FROM bym.event_progress WHERE event_id = ?`, [
      CHECKLIST_EVENT_ID,
    ]);
    expect(row!.n).toBeGreaterThanOrEqual(1);
  });
});
