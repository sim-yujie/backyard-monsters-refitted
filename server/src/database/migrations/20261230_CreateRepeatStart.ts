import { Migration } from "@mikro-orm/migrations";

/**
 * Repeat attack's cap (owner, desk cards repeat-cap1-3, 15-16 Dec 2026, beta
 * 12; `services/base/autoAttack/repeatCap.ts`). Written by raw SQL; no entity.
 *
 * `repeat_start`: one row per Repeat attack a player started (committed: fee
 * burned, camp under attack). The server refuses a Repeat when a player has
 * 100 rows from the last 24 hours. A player's rows older than 24 hours are
 * deleted as their next start is written; a deleted account takes its rows
 * with it (ON DELETE CASCADE). Additive only.
 */
export class Migration20261230_CreateRepeatStart extends Migration {
  async up(): Promise<void> {
    this.addSql(`
      CREATE TABLE IF NOT EXISTS "bym"."repeat_start" (
        "id"         bigserial   PRIMARY KEY,
        "userid"     integer     NOT NULL REFERENCES "bym"."user" ("userid") ON DELETE CASCADE,
        "started_at" timestamptz NOT NULL DEFAULT now()
      );
    `);
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "repeat_start_user_at" ON "bym"."repeat_start" ("userid", "started_at");`,
    );
  }

  async down(): Promise<void> {
    this.addSql(`DROP TABLE IF EXISTS "bym"."repeat_start";`);
  }
}
