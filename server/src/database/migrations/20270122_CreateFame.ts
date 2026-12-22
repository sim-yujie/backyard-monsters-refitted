import { Migration } from "@mikro-orm/migrations";

/**
 * Fame (beta 13, owner 22 Dec 2026; `game-data/fame.ts`,
 * `services/fame/fame.ts`): one row per fame given.
 *
 * - `week` is the Monday (UTC) of the week it was given in. The unique key on
 *   giver and week is what holds "one a week", whatever arrives at once.
 * - `giver_userid` becomes NULL when the giver deletes their account: the
 *   receiver keeps the fame, and nothing says any more who gave it. (NULLs
 *   never collide in the unique key.) The receiver's rows go with theirs.
 * - `reason` is one of the fixed ids; only the receiver is ever told it.
 *
 * Additive only: one new, empty table.
 */
export class Migration20270122_CreateFame extends Migration {
  async up(): Promise<void> {
    this.addSql(`
      CREATE TABLE IF NOT EXISTS "bym"."fame" (
        "id"              bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        "giver_userid"    integer     NULL REFERENCES "bym"."user" ("userid") ON DELETE SET NULL,
        "receiver_userid" integer     NOT NULL REFERENCES "bym"."user" ("userid") ON DELETE CASCADE,
        "week"            date        NOT NULL,
        "reason"          text        NOT NULL CHECK ("reason" IN ('battle', 'taught', 'trade', 'mate')),
        "given_at"        timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "fame_not_self" CHECK ("giver_userid" <> "receiver_userid"),
        CONSTRAINT "fame_one_a_week" UNIQUE ("giver_userid", "week")
      );
    `);
    // A player's total; the month's list.
    this.addSql(`CREATE INDEX IF NOT EXISTS "fame_receiver" ON "bym"."fame" ("receiver_userid");`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "fame_given_at" ON "bym"."fame" ("given_at");`);
  }

  async down(): Promise<void> {
    this.addSql(`DROP TABLE IF EXISTS "bym"."fame";`);
  }
}
