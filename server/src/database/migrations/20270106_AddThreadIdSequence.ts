import { Migration } from "@mikro-orm/migrations";

/**
 * Mail thread numbers from a sequence (patch 11.10): every writer of a new thread took the highest
 * `threadid` and added one, so two at the same moment took the same number and the second failed on
 * `thread_threadid_unique` (live, Nov-Dec 2026: lost defence notices). `nextThreadId` now takes
 * `nextval` of this sequence. It starts after the highest number in use; on an empty table its
 * first number is 1.
 *
 * Additive: a new sequence, no change to the table.
 */
export class Migration20270106_AddThreadIdSequence extends Migration {
  async up(): Promise<void> {
    this.addSql(`CREATE SEQUENCE IF NOT EXISTS "bym"."thread_threadid_seq" AS integer MINVALUE 1;`);
    this.addSql(
      `SELECT setval('"bym"."thread_threadid_seq"', COALESCE((SELECT MAX("threadid") FROM "bym"."thread"), 0) + 1, false);`,
    );
  }

  async down(): Promise<void> {
    this.addSql(`DROP SEQUENCE IF EXISTS "bym"."thread_threadid_seq";`);
  }
}
