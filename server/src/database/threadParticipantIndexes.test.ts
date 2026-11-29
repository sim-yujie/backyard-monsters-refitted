import { describe, expect, test } from "bun:test";
import { MikroORM } from "@mikro-orm/postgresql";
import ormConfig from "../mikro-orm.config.js";
import { Migration20261211_AddThreadParticipantIndexes } from "./migrations/20261211_AddThreadParticipantIndexes.js";

/** Pins the additive mailbox indexes without connecting to a database. */
describe("the thread participant indexes migration (#17)", () => {
  test("creates exactly the two participant indexes, safely inside the migration transaction", async () => {
    const orm = await MikroORM.init({ ...ormConfig, host: "127.0.0.1", port: 1, debug: false, pool: { min: 0, max: 1 } });
    try {
      const migration = new Migration20261211_AddThreadParticipantIndexes(orm.em.getDriver(), orm.config);
      await migration.up();
      expect(migration.getQueries()).toEqual([
        'CREATE INDEX IF NOT EXISTS "thread_userid_threadid_index" ON "bym"."thread" ("userid", "threadid");',
        'CREATE INDEX IF NOT EXISTS "thread_targetid_threadid_index" ON "bym"."thread" ("targetid", "threadid");',
      ]);
      expect(migration.isTransactional()).toBe(true);
      expect(migration.getQueries().join("\n")).not.toMatch(/\bCONCURRENTLY\b/i);
    } finally {
      await orm.close(true);
    }
  });
});
