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
 * new clock" is "the same value as before". A clock worked out from columns
 * the update does not set brings those along as the request read them (`of`):
 * it is stored only if the row still has them, so two requests that each write
 * a part cannot leave a clock of neither. It compares a few short values and
 * only on such an update.
 *
 * Additive, and instant on a table of any size: nothing is filled in here
 * (`scripts/yard-clock-fill.ts` does that slowly, once the switch is on).
 */
export class Migration20270210_AddYardClock extends Migration {
  async up(): Promise<void> {
    // The two changes to the table need every other transaction on it to end first, and hold up every save that comes
    // after them while they wait. Three seconds, then the migration fails and can be run again.
    this.addSql(`SET LOCAL lock_timeout = '3s';`);
    this.addSql(`ALTER TABLE "bym"."save" ADD COLUMN IF NOT EXISTS "yardclock" jsonb NULL;`);
    this.addSql(`
      CREATE OR REPLACE FUNCTION "bym"."save_drop_old_yardclock"()
      RETURNS trigger
      LANGUAGE plpgsql
      AS $fn$
      DECLARE
        read_as jsonb := NEW."yardclock"->'of';
      BEGIN
        IF NEW."yardclock" IS NOT DISTINCT FROM OLD."yardclock"
          OR (jsonb_exists(read_as, 'buildingdata') AND read_as->'buildingdata' IS DISTINCT FROM COALESCE(NEW."buildingdata"::jsonb, 'null'))
          OR (jsonb_exists(read_as, 'buildinghealthdata') AND read_as->'buildinghealthdata' IS DISTINCT FROM COALESCE(NEW."buildinghealthdata"::jsonb, 'null'))
          OR (jsonb_exists(read_as, 'savetime') AND read_as->>'savetime' IS DISTINCT FROM NEW."savetime"::text)
        THEN
          NEW."yardclock" := NULL;
        ELSE
          NEW."yardclock" := NEW."yardclock" - 'of';
        END IF;
        RETURN NEW;
      END;
      $fn$;
    `);
    this.addSql(`DROP TRIGGER IF EXISTS "save_drop_old_yardclock" ON "bym"."save";`);
    this.addSql(`
      CREATE TRIGGER "save_drop_old_yardclock"
        BEFORE UPDATE OF "buildingdata", "buildinghealthdata", "savetime", "type" ON "bym"."save"
        FOR EACH ROW
        WHEN (
          (OLD."yardclock" IS NOT NULL AND NEW."yardclock" IS NOT DISTINCT FROM OLD."yardclock")
          OR NEW."yardclock"->'of' IS NOT NULL
        )
        EXECUTE FUNCTION "bym"."save_drop_old_yardclock"();
    `);
  }
}
