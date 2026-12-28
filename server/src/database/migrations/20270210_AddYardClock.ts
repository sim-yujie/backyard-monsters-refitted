import { Migration } from "@mikro-orm/migrations";

/**
 * Adds `save.yardclock` (`docs/design/yard-clock.md` §7, step 4): the second
 * each job and repair of a yard ends, beside the old "seconds left" fields.
 * The server writes it with every write of those while `YARD_CLOCK_STORE` is
 * on (`Save.syncYardClock`).
 *
 * The trigger keeps a stored clock from outliving the fields it came from. An
 * update that sets one of them without a new clock (an older release, a
 * server with the switch off, hand-run SQL) leaves NULL, and the row is then
 * read from its old fields. Every clock carries its own write number, so "no
 * new clock" is "the same value as before". It compares two short values and
 * only on such an update.
 *
 * Additive, and instant on a table of any size: nothing is filled in here
 * (`scripts/yard-clock-fill.ts` does that slowly, once the switch is on).
 */
export class Migration20270210_AddYardClock extends Migration {
  async up(): Promise<void> {
    this.addSql(`ALTER TABLE "bym"."save" ADD COLUMN IF NOT EXISTS "yardclock" jsonb NULL;`);
    this.addSql(`
      CREATE OR REPLACE FUNCTION "bym"."save_drop_old_yardclock"()
      RETURNS trigger
      LANGUAGE plpgsql
      AS $fn$
      BEGIN
        NEW."yardclock" := NULL;
        RETURN NEW;
      END;
      $fn$;
    `);
    this.addSql(`DROP TRIGGER IF EXISTS "save_drop_old_yardclock" ON "bym"."save";`);
    this.addSql(`
      CREATE TRIGGER "save_drop_old_yardclock"
        BEFORE UPDATE OF "buildingdata", "buildinghealthdata", "savetime", "type" ON "bym"."save"
        FOR EACH ROW
        WHEN (OLD."yardclock" IS NOT NULL AND NEW."yardclock" IS NOT DISTINCT FROM OLD."yardclock")
        EXECUTE FUNCTION "bym"."save_drop_old_yardclock"();
    `);
  }
}
