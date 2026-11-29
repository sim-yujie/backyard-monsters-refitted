import { Migration } from "@mikro-orm/migrations";

/**
 * Adds `save.incomedata` (beta 10, server fix 4): the slice of an outpost's
 * `buildingdata` its income reads, so the outpost income payout
 * (`services/maproom/v2/autobank.ts`, `outpostIncomes`) reads about a kilobyte
 * per outpost instead of the whole layout (8 to 15 kB, and a player with 96
 * outposts read 653 kB on every yard state). It was the live database's most
 * sampled query (29 Nov 2026).
 *
 * The column holds `{"v": 1, "b": <buildings>}`: `b` is `buildingdata` with
 * every entry the payout can never count left out (anything but an object
 * with a `t`, and a numeric `t` outside 0.5 to 4.5; harvesters are types 1 to
 * 4, and the payout reads `Number(t)`, so it filters again itself). A
 * `buildingdata` that is not an object (null, or one stored double-encoded as
 * a string) is kept as it is. `v` is the format: the payout trusts only the
 * version it knows (`INCOME_DATA_VERSION`) and reads the whole row otherwise,
 * as it does when the column is NULL.
 *
 * Kept by a trigger, not by the entity, so no write path can miss it: every
 * insert and every update that sets `buildingdata`, `type` or `incomedata`
 * recomputes it from the row being written (the ORM's flushes, `nativeUpdate`,
 * hand-run SQL alike). Rows other than outposts get NULL. The function never
 * raises: a value it cannot read becomes NULL, and the payout then reads the
 * whole row, as before.
 *
 * Backfills every outpost row once, here (one UPDATE; the layouts are not
 * rewritten, only the new column).
 */
export class Migration20261211_AddOutpostIncomeData extends Migration {
  async up(): Promise<void> {
    this.addSql(`ALTER TABLE "bym"."save" ADD COLUMN IF NOT EXISTS "incomedata" jsonb NULL;`);
    this.addSql(`
      CREATE OR REPLACE FUNCTION "bym"."outpost_income_data"(buildings jsonb)
      RETURNS jsonb
      LANGUAGE plpgsql IMMUTABLE
      AS $fn$
      BEGIN
        IF buildings IS NULL OR jsonb_typeof(buildings) <> 'object' THEN
          RETURN jsonb_build_object('v', 1, 'b', buildings);
        END IF;
        RETURN jsonb_build_object('v', 1, 'b', COALESCE((
          SELECT jsonb_object_agg(e.key, e.value)
          FROM jsonb_each(buildings) AS e
          WHERE CASE
            WHEN jsonb_typeof(e.value) <> 'object' THEN false
            WHEN (e.value -> 't') IS NULL THEN false
            WHEN jsonb_typeof(e.value -> 't') = 'number' THEN (e.value -> 't')::numeric BETWEEN 0.5 AND 4.5
            ELSE true
          END
        ), '{}'::jsonb));
      EXCEPTION WHEN OTHERS THEN
        RETURN NULL;
      END;
      $fn$;
    `);
    this.addSql(`
      CREATE OR REPLACE FUNCTION "bym"."save_sync_incomedata"()
      RETURNS trigger
      LANGUAGE plpgsql
      AS $fn$
      BEGIN
        IF NEW."type" = 'outpost' THEN
          NEW."incomedata" := "bym"."outpost_income_data"(NEW."buildingdata");
        ELSE
          NEW."incomedata" := NULL;
        END IF;
        RETURN NEW;
      END;
      $fn$;
    `);
    this.addSql(`DROP TRIGGER IF EXISTS "save_sync_incomedata" ON "bym"."save";`);
    this.addSql(`
      CREATE TRIGGER "save_sync_incomedata"
        BEFORE INSERT OR UPDATE OF "buildingdata", "type", "incomedata" ON "bym"."save"
        FOR EACH ROW EXECUTE FUNCTION "bym"."save_sync_incomedata"();
    `);
    // The backfill: setting the column fires the trigger above, which works
    // the slice out from each outpost's row (once; about 0.2 ms an outpost
    // on a dev PC).
    this.addSql(`UPDATE "bym"."save" SET "incomedata" = NULL WHERE "type" = 'outpost' AND "incomedata" IS NULL;`);
  }
}
