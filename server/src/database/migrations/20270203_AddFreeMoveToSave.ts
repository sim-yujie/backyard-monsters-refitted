import { Migration } from "@mikro-orm/migrations";

/**
 * Adds `save.freemoveuntil` (patch 13.1): one free move of the main yard onto
 * the player's own outpost, for everyone on Map Room 2 when this runs, which
 * is when the patch goes live. It holds the unix second the free move ends, 14
 * days from now; `migrateBase.ts` sets it back to null when it is used.
 *
 * Null is no free move: every other yard, and everyone who joins Map Room 2
 * later. Additive only: the release before this one never names the column.
 */
export class Migration20270203_AddFreeMoveToSave extends Migration {
  async up(): Promise<void> {
    this.addSql(`ALTER TABLE "bym"."save" ADD COLUMN IF NOT EXISTS "freemoveuntil" int NULL;`);
    this.addSql(`
      UPDATE "bym"."save"
        SET "freemoveuntil" = EXTRACT(EPOCH FROM now())::int + 14 * 24 * 60 * 60
        WHERE "type" = 'main' AND "mapversion" = 2;
    `);
  }

  async down(): Promise<void> {
    this.addSql(`ALTER TABLE "bym"."save" DROP COLUMN IF EXISTS "freemoveuntil";`);
  }
}
