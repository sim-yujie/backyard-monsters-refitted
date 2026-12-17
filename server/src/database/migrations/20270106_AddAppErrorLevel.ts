import { Migration } from "@mikro-orm/migrations";

/**
 * Adds `level` to `bym.app_error` (owner, 17 Dec 2026, desk card server-tidy1
 * "errors"): `info` for something the game handled and only records (its
 * graphics fallbacks: graphics off in the player's browser, Map Room 2 held
 * at Low or on plain tiles, graphics lowered to keep the game smooth),
 * `error` for everything else. Later web clients send fallbacks as info; the
 * server also knows them by their words (`services/errors/errorSort.ts`), so
 * older clients' come in as info too. The kinds stored before this are
 * marked here by the same words.
 *
 * Additive: a column with a constant default (no table rewrite), and one
 * update of a few hundred rows.
 */
export class Migration20270106_AddAppErrorLevel extends Migration {
  async up(): Promise<void> {
    this.addSql(`
      ALTER TABLE "bym"."app_error"
        ADD COLUMN IF NOT EXISTS "level" text NOT NULL DEFAULT 'error' CHECK ("level" IN ('error', 'info'));
    `);
    this.addSql(`
      UPDATE "bym"."app_error" SET "level" = 'info'
       WHERE "source" = 'browser' AND (
             "message" LIKE 'GraphicsOffError: %'
          OR "message" LIKE 'Graphics: map held at Low here%'
          OR "message" LIKE 'Graphics: map on plain tiles here%'
          OR "message" LIKE 'Graphics: graphics lowered to keep the game smooth%');
    `);
  }

  async down(): Promise<void> {
    this.addSql(`ALTER TABLE "bym"."app_error" DROP COLUMN IF EXISTS "level";`);
  }
}
