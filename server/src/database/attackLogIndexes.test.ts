import { describe, expect, test } from "bun:test";
import { MikroORM } from "@mikro-orm/postgresql";
import ormConfig from "../mikro-orm.config.js";
import { Migration20270104_AddAttackLogPairAndAgeIndexes } from "./migrations/20270104_AddAttackLogPairAndAgeIndexes.js";

/** Pins the additive attack-log and mail indexes (database-read audit, 17 Dec 2026) without a database. */
describe("the attack-log pair and age indexes migration", () => {
  test("creates exactly the four indexes, only creates, inside the migration transaction", async () => {
    const orm = await MikroORM.init({ ...ormConfig, host: "127.0.0.1", port: 1, debug: false, pool: { min: 0, max: 1 } });
    try {
      const migration = new Migration20270104_AddAttackLogPairAndAgeIndexes(orm.em.getDriver(), orm.config);
      await migration.up();
      expect(migration.getQueries()).toEqual([
        'CREATE INDEX IF NOT EXISTS "attack_logs_defender_userid_attacker_userid_index" ON "bym"."attack_logs" ("defender_userid", "attacker_userid");',
        'CREATE INDEX IF NOT EXISTS "attack_logs_attacker_userid_defender_userid_index" ON "bym"."attack_logs" ("attacker_userid", "defender_userid");',
        'CREATE INDEX IF NOT EXISTS "attack_logs_attacktime_index" ON "bym"."attack_logs" ("attacktime");',
        'CREATE INDEX IF NOT EXISTS "message_created_at_index" ON "bym"."message" ("created_at");',
      ]);
      expect(migration.isTransactional()).toBe(true);
      expect(migration.getQueries().join("\n")).not.toMatch(/\b(DROP|ALTER|CONCURRENTLY)\b/i);
    } finally {
      await orm.close(true);
    }
  });
});
