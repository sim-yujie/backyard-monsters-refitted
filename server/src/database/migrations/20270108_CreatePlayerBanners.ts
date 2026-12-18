import { Migration } from "@mikro-orm/migrations";

/**
 * Player card banners (beta 12, `game-data/banners.ts`,
 * `services/banners/banners.ts`).
 *
 * - `bym.player_banner`: one row per player per banner they were GIVEN
 *   (beta 13: events, achievements, rewards). Starter banners (beta 12's
 *   `backyard`) are owned by everyone without a row, so no backfill runs.
 * - `bym.player_profile.banner`: the banner the player shows on their card,
 *   null for the default (`backyard`). Only an owned banner can be set.
 *
 * Additive only: a new table (the key starts with `userid`: every read and
 * write names one player) and one nullable column with no default, which
 * Postgres adds without rewriting the table. The rows go with the account
 * (`services/privacy/deleteAccount.ts` lists the table).
 */
export class Migration20270108_CreatePlayerBanners extends Migration {
  async up(): Promise<void> {
    this.addSql(`
      CREATE TABLE IF NOT EXISTS "bym"."player_banner" (
        "userid"      integer     NOT NULL,
        "banner_id"   text        NOT NULL CHECK (length("banner_id") BETWEEN 1 AND 32),
        "obtained_at" timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY ("userid", "banner_id")
      );
    `);
    this.addSql(
      `ALTER TABLE "bym"."player_profile" ADD COLUMN IF NOT EXISTS "banner" text NULL CHECK (length("banner") BETWEEN 1 AND 32);`
    );
  }

  async down(): Promise<void> {
    this.addSql(`ALTER TABLE "bym"."player_profile" DROP COLUMN IF EXISTS "banner";`);
    this.addSql(`DROP TABLE IF EXISTS "bym"."player_banner";`);
  }
}
