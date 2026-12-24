import { Migration } from "@mikro-orm/migrations";

/**
 * The Christmas present (beta 13, owner 24 Dec 2026;
 * `services/raids/christmasGiftList.ts`): the top 100 players of the
 * leaderboard on the day beta 13 goes live, each with the tribe their present
 * comes from.
 *
 * - `christmas_gift_list` holds one row at most (`id` is always 1): when the
 *   list was saved and when an unopened present goes. The key is what makes
 *   the list one of a kind, whatever starts at once.
 * - `christmas_gift` holds the listed players. A deleted account takes its
 *   row with it; nobody takes the place.
 *
 * Additive only: two new, empty tables. The server fills them on its first
 * start with this release.
 */
export class Migration20270131_CreateChristmasGift extends Migration {
  async up(): Promise<void> {
    this.addSql(`
      CREATE TABLE IF NOT EXISTS "bym"."christmas_gift_list" (
        "id"         smallint NOT NULL DEFAULT 1 PRIMARY KEY CHECK ("id" = 1),
        "saved_at"   integer  NOT NULL,
        "expires_at" integer  NOT NULL
      );
    `);
    this.addSql(`
      CREATE TABLE IF NOT EXISTS "bym"."christmas_gift" (
        "userid" integer  NOT NULL PRIMARY KEY REFERENCES "bym"."user" ("userid") ON DELETE CASCADE,
        "rank"   smallint NOT NULL,
        "tribe"  text     NOT NULL
      );
    `);
  }

  async down(): Promise<void> {
    this.addSql(`DROP TABLE IF EXISTS "bym"."christmas_gift";`);
    this.addSql(`DROP TABLE IF EXISTS "bym"."christmas_gift_list";`);
  }
}
