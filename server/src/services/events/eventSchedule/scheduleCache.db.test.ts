import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { MikroORM } from "@mikro-orm/postgresql";

import { Migration20261215_CreateEventSchedule } from "../../../database/migrations/20261215_CreateEventSchedule.js";
import ormConfig from "../../../mikro-orm.config.js";
import { heldSchedule, loadSchedule, readLegacyRows, resetHeldSchedule, seedScheduleIfMissing } from "./scheduleCache.js";
import { runByRef, runsBetween } from "./scheduleDoc.js";
import { seedScheduleDoc } from "./scheduleSeed.js";

/**
 * The stored events schedule against a real Postgres: the migration (twice),
 * the first seeding from this database's own old dashboard rows, two servers
 * seeding at once, and the fallback when the stored doc is broken.
 *
 * Opt-in: runs only when EVENTS_TEST_DB names a throwaway database with the
 * `bym` schema and the migrations applied, and refuses the shared `bym`.
 * It EMPTIES `bym.event_schedule` there and seeds it again.
 */
const dbName = process.env.EVENTS_TEST_DB;
const DAY = 86_400;
const NOW = Date.parse("2026-11-30T12:00:00Z") / 1000;

describe.skipIf(!dbName)("the events schedule on a real database", () => {
  let orm: MikroORM;
  const em = () => orm.em.fork();
  const sql = <R = Record<string, any>>(query: string, params: unknown[] = []) => em().execute<R[]>(query, params);

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("EVENTS_TEST_DB must be a throwaway database, not bym");
    orm = await MikroORM.init({ ...ormConfig, dbName, debug: false, pool: { min: 0, max: 12 } });
    for (let i = 0; i < 2; i++) {
      const migration = new Migration20261215_CreateEventSchedule(orm.em.getDriver(), orm.config);
      await migration.up();
      for (const query of migration.getQueries()) await sql(String(query));
    }
    await sql(`DELETE FROM bym.event_schedule`);
  });

  afterAll(async () => {
    resetHeldSchedule();
    await orm.close(true);
  });

  test("the first start seeds it from the code and this database's old rows; five servers at once store one", async () => {
    const results = await Promise.all(Array.from({ length: 5 }, () => seedScheduleIfMissing(em(), NOW)));
    expect(results.filter(Boolean)).toHaveLength(1);
    const [row] = await sql<{ version: number; doc: unknown }>(`SELECT version, doc FROM bym.event_schedule WHERE id = 1`);
    expect(row!.version).toBe(1);
    const expected = seedScheduleDoc(NOW, await readLegacyRows(em()));
    expect(row!.doc).toEqual(JSON.parse(JSON.stringify(expected)));
    const [log] = await sql<{ n: string }>(`SELECT count(*) AS n FROM bym.event_schedule_log WHERE action = 'seed'`);
    expect(Number(log!.n)).toBeGreaterThanOrEqual(1);
  });

  test("loading holds it: the running runs frozen with their ids", async () => {
    const held = await loadSchedule(em(), NOW);
    expect(held.source).toBe("stored");
    expect(held.version).toBe(1);
    expect(runByRef(held.doc, "thanksgiving.0")!.run).toMatchObject({ gameId: "thanksgiving-2026", frozen: true });
    expect(runByRef(held.doc, "krallen.0")!.run).toMatchObject({ gameId: "krallen-2026-11", frozen: true });
    expect(held.game.calendarEvents.map((event) => event.id)).toEqual(expect.arrayContaining(["thanksgiving-2026", "krallen-2026-12", "christmas-2026"]));
  });

  test("a broken stored doc keeps the last good one in memory; a server starting on it runs the built-in schedule", async () => {
    const [good] = await sql<{ doc: unknown }>(`SELECT doc FROM bym.event_schedule WHERE id = 1`);
    await sql(`UPDATE bym.event_schedule SET doc = '{"format": 1, "series": [{"id": "x"}]}'::jsonb WHERE id = 1`);
    try {
      const kept = await loadSchedule(em(), NOW);
      expect(kept.source).toBe("stored");
      expect(kept.version).toBe(1);
      resetHeldSchedule();
      const fresh = await loadSchedule(em(), NOW);
      expect(fresh.source).toBe("fallback");
      expect(runsBetween(fresh.doc, NOW, NOW + 30 * DAY).some((run) => run.gameId === "christmas-2026")).toBe(true);
    } finally {
      await sql(`UPDATE bym.event_schedule SET doc = ?::jsonb WHERE id = 1`, [JSON.stringify(good!.doc)]);
    }
    resetHeldSchedule();
    expect((await loadSchedule(em(), NOW)).source).toBe("stored");
    expect(heldSchedule(NOW).source).toBe("stored");
  });
});
