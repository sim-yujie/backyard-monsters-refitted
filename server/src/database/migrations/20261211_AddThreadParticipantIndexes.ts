import { Migration } from "@mikro-orm/migrations";

/**
 * Finds a player's mail threads without scanning the whole thread table
 * (beta 10, finding #17). Both participants need their own lookup index.
 *
 * Plain CREATE INDEX takes a SHARE lock: reads continue, writes wait until
 * the transaction commits. CONCURRENTLY cannot run in the migrator's master
 * transaction; opting out would use another connection that can wait on it.
 * On a very large table, build these by hand first, outside a transaction,
 * with CREATE INDEX CONCURRENTLY IF NOT EXISTS under the same names. This
 * migration then does nothing.
 */
export class Migration20261211_AddThreadParticipantIndexes extends Migration {
  async up(): Promise<void> {
    this.addSql(`CREATE INDEX IF NOT EXISTS "thread_userid_threadid_index" ON "bym"."thread" ("userid", "threadid");`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "thread_targetid_threadid_index" ON "bym"."thread" ("targetid", "threadid");`);
  }
}
