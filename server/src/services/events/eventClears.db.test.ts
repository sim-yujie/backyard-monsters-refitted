import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { MikroORM } from "@mikro-orm/postgresql";

import { Migration20261212_CreateEventClears } from "../../database/migrations/20261212_CreateEventClears.js";
import ormConfig from "../../mikro-orm.config.js";
import { sqlClearStore as store } from "./eventClears.js";

/**
 * `bym.event_clear` and the SQL clear store against a real Postgres: the
 * migration (run twice), and the two rules holding when requests race. A
 * run is cleared once however many landings record it at the same moment,
 * and its prize is picked once however many tabs pick it.
 *
 * Opt-in: runs only when EVENTS_TEST_DB names a throwaway database with the
 * `bym` schema and the migrations applied, and refuses the shared `bym`.
 * Its players are user ids 995_301 and up (no user rows needed: no key).
 */
const dbName = process.env.EVENTS_TEST_DB;

const A = 995_301;
const B = 995_302;
const NOW = 1_800_000_000;

describe.skipIf(!dbName)("event clears on a real database", () => {
  let orm: MikroORM;
  const em = () => orm.em.fork();
  const sql = <R = Record<string, any>>(query: string, params: unknown[] = []) => em().execute<R[]>(query, params);

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("EVENTS_TEST_DB must be a throwaway database, not bym");
    orm = await MikroORM.init({ ...ormConfig, dbName, debug: false, pool: { min: 0, max: 12 } });
  });

  beforeEach(async () => {
    await sql(`DELETE FROM bym.event_clear WHERE userid IN (?, ?)`, [A, B]);
  });

  afterAll(async () => {
    await sql(`DELETE FROM bym.event_clear WHERE userid IN (?, ?)`, [A, B]);
    await orm.close(true);
  });

  test("the migration runs twice without harm", async () => {
    for (let i = 0; i < 2; i++) {
      const migration = new Migration20261212_CreateEventClears(orm.em.getDriver(), orm.config);
      await migration.up();
      for (const query of migration.getQueries()) await sql(String(query));
    }
    const [row] = await sql<{ n: string }>(`SELECT count(*) AS n FROM bym.event_clear WHERE userid = ?`, [A]);
    expect(Number(row!.n)).toBe(0);
  });

  test("ten landings racing to clear the same run record it once", async () => {
    const results = await Promise.all(
      Array.from({ length: 10 }, () => store.record(em(), A, "wmi1-1800000000", "wmi1", NOW))
    );
    expect(results.filter(Boolean)).toHaveLength(1);
    const clears = await store.read(em(), A);
    expect(clears.total).toBe(1);
    expect(clears.waiting).toEqual([{ run: "wmi1-1800000000", event: "wmi1", clearedAt: NOW, pick: null }]);
  });

  test("ten tabs racing to pick the same prize land one pick", async () => {
    await store.record(em(), A, "brukwar-1800000000", "brukwar", NOW);
    const results = await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        store.pick(em(), A, "brukwar-1800000000", (["cannon", "upgrade", "crystal"] as const)[i % 3]!, NOW + 5)
      )
    );
    expect(results.filter((one) => one !== null)).toHaveLength(1);
    expect((await store.read(em(), A)).waiting).toEqual([]);
    const [row] = await sql<{ pick: string; picked_at: number }>(
      `SELECT pick, picked_at FROM bym.event_clear WHERE userid = ? AND run_id = ?`,
      [A, "brukwar-1800000000"]
    );
    expect(["cannon", "upgrade", "crystal"]).toContain(row!.pick);
    expect(Number(row!.picked_at)).toBe(NOW + 5);
  });

  test("a pick inside a transaction that rolls back leaves the prize waiting", async () => {
    await store.record(em(), A, "monster-madness-1800000000", "monster-madness", NOW);
    await expect(
      em().transactional(async (tx) => {
        expect(await store.pick(tx, A, "monster-madness-1800000000", "crystal", NOW)).not.toBeNull();
        throw new Error("the yard action refused");
      })
    ).rejects.toThrow("refused");
    expect((await store.read(em(), A)).waiting.map((one) => one.run)).toEqual(["monster-madness-1800000000"]);
  });

  test("clears count across events and players stay apart; a later run clears again", async () => {
    await store.record(em(), A, "wmi1-1800000000", "wmi1", NOW);
    await store.record(em(), A, "brukwar-1800100000", "brukwar", NOW + 10);
    await store.record(em(), A, "wmi1-1800900000", "wmi1", NOW + 20);
    await store.record(em(), B, "wmi1-1800000000", "wmi1", NOW);
    await store.pick(em(), A, "brukwar-1800100000", "crystal", NOW + 30);
    const a = await store.read(em(), A);
    expect(a.total).toBe(3);
    expect(a.waiting.map((one) => one.run)).toEqual(["wmi1-1800000000", "wmi1-1800900000"]);
    expect((await store.read(em(), B)).total).toBe(1);
    expect(await store.pick(em(), B, "brukwar-1800100000", "crystal", NOW)).toBeNull();
  });
});
