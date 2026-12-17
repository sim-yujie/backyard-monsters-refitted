import { Migration } from "@mikro-orm/migrations";

/**
 * Indexes for reads the database-read audit found scanning (17 Dec 2026).
 * Additive only: nothing is dropped or changed.
 *
 * - `attack_logs (defender_userid, attacker_userid)` and
 *   `(attacker_userid, defender_userid)`: "has A ever attacked B" and "who
 *   has attacked me", asked by the Map Room 2 red plates
 *   (`maproom/v2/attackers.ts`), the hostile borders (`hostiles.ts`, both
 *   directions) and the fog of war's attacker bases (`sightService.ts`).
 *   Answered from the index alone (an index-only scan), where the old
 *   `(…, attacktime)` indexes had to visit every one of the player's rows.
 * - `attack_logs (attacktime)` and `message (created_at)`: the privacy
 *   retention sweep's batches (`privacy/retention.ts`, `WHERE t < ? ORDER BY
 *   t LIMIT ?`). B-tree, not BRIN: the batch needs its rows in order, which
 *   only a B-tree hands over (a BRIN index can only skip block ranges, and
 *   the query would still sort every old row each batch); both tables are
 *   small, so the B-tree's size does not matter.
 *
 * Plain CREATE INDEX takes a SHARE lock on the table while it builds: reads
 * go on, writes (a new attack log, a new mail) wait. CONCURRENTLY cannot run
 * inside the migrator's transaction. On live, attack_logs (~13k rows) and
 * message (~23k rows) build in milliseconds each. On a much larger table,
 * build these by hand first with CREATE INDEX CONCURRENTLY IF NOT EXISTS
 * under the same names; this migration then does nothing. Same names
 * MikroORM gives the entities' `@Index`, so a schema diff sees no change.
 */
export class Migration20270104_AddAttackLogPairAndAgeIndexes extends Migration {
  async up(): Promise<void> {
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "attack_logs_defender_userid_attacker_userid_index" ON "bym"."attack_logs" ("defender_userid", "attacker_userid");`,
    );
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "attack_logs_attacker_userid_defender_userid_index" ON "bym"."attack_logs" ("attacker_userid", "defender_userid");`,
    );
    this.addSql(`CREATE INDEX IF NOT EXISTS "attack_logs_attacktime_index" ON "bym"."attack_logs" ("attacktime");`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "message_created_at_index" ON "bym"."message" ("created_at");`);
  }

  async down(): Promise<void> {
    this.addSql(`DROP INDEX IF EXISTS "bym"."attack_logs_defender_userid_attacker_userid_index";`);
    this.addSql(`DROP INDEX IF EXISTS "bym"."attack_logs_attacker_userid_defender_userid_index";`);
    this.addSql(`DROP INDEX IF EXISTS "bym"."attack_logs_attacktime_index";`);
    this.addSql(`DROP INDEX IF EXISTS "bym"."message_created_at_index";`);
  }
}
