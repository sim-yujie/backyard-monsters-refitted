import { Migration } from "@mikro-orm/migrations";

/**
 * Player titles (beta 12, `game-data/titles.ts`, `services/titles/titles.ts`).
 *
 * - `bym.player_title`: one row per player per title earned, kept for good.
 *   Titles are worked out from data the game already keeps (event clears,
 *   ladders, Inferno, Frostmaw, achievements), and each one found is stored
 *   here the first time it is seen, so a source that is later reset (a new
 *   Frostmaw Wasteland run clears `throne_cleared_at`) cannot take it away.
 *   Nothing needs a backfill here: a player's titles are worked out (and
 *   stored) the first time their title list is read.
 * - `bym.player_profile.title`: the title the player shows under their
 *   name, null for none. Only a title they earned can be set.
 *
 * Additive only: a new table (the key starts with `userid`: every read and
 * write names one player) and one nullable column with no default, which
 * Postgres adds without rewriting the table. The rows go with the account
 * (`services/privacy/deleteAccount.ts` lists the table).
 */
export class Migration20270107_CreatePlayerTitles extends Migration {
  async up(): Promise<void> {
    this.addSql(`
      CREATE TABLE IF NOT EXISTS "bym"."player_title" (
        "userid"    integer     NOT NULL,
        "title_id"  text        NOT NULL CHECK (length("title_id") BETWEEN 1 AND 32),
        "earned_at" timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY ("userid", "title_id")
      );
    `);
    this.addSql(
      `ALTER TABLE "bym"."player_profile" ADD COLUMN IF NOT EXISTS "title" text NULL CHECK (length("title") BETWEEN 1 AND 32);`
    );
  }

  async down(): Promise<void> {
    this.addSql(`ALTER TABLE "bym"."player_profile" DROP COLUMN IF EXISTS "title";`);
    this.addSql(`DROP TABLE IF EXISTS "bym"."player_title";`);
  }
}
