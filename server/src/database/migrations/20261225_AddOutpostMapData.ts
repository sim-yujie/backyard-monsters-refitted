import { Migration } from "@mikro-orm/migrations";

/**
 * Adds `save.mapdata` (patch 11.8, server lag fix 1): the slice of an
 * outpost's `buildingdata` that its owner's map reads, so `getareas` builds an
 * own outpost's army (`m`) and worker marks (`wi`, `wb`, `wf`) from about a
 * kilobyte instead of the whole layout (about 10 kB). A player with a thousand
 * outposts in view had every layout read twice and caught up on each map
 * call, the live server's heaviest request (15 Dec 2026).
 *
 * The column holds `{"v": 1, "b": <buildings>}`. Of a `buildingdata` object,
 * `b` keeps every entry the army catch-up or the worker can read
 * (`services/maproom/v2/ownOutpostsNow.ts`):
 * - the hatcheries, the Housing, the Hatchery Control Centre and the Housing
 *   Bunkers (types 13, 15, 16, 128);
 * - every building with a build, upgrade or fortify countdown key (`cB`,
 *   `cU`, `cF`), whatever its type: the worker's jobs;
 * - anything unusual (an entry that is not an object, a `t` that is not a
 *   number), so nothing is guessed: keeping a building is always safe, since
 *   both rules read each building on its own;
 * - when nothing else is kept from a layout that has buildings, its first
 *   entry, so the slice is empty exactly when the layout is (the catch-up
 *   culls only a yard with buildings).
 * Buildings of other types without countdowns (walls, towers, harvesters,
 * ...) are left out: neither rule ever reads them. A `buildingdata` that is
 * not an object (null, or one stored double-encoded as a string) is kept as
 * it is. `v` is the format: the reader trusts only the version it knows
 * (`MAP_DATA_VERSION`) and reads the whole row otherwise, as when the column
 * is NULL.
 *
 * Everything else the map reads (`monsters`, `savetime`,
 * `buildinghealthdata`, `storedata`, ...) is read from its own column, so
 * only `buildingdata` needs the slice. "As of now" is worked out at read
 * time by the same catch-up the whole row gets: values that change on their
 * own clock (a monster hatching, a countdown running out) are exact without
 * anything being written or polled.
 *
 * Kept by a trigger, as `incomedata` and `flingerdata` are, so no write path
 * can miss it: every insert and every update that sets `buildingdata`,
 * `type` or `mapdata` recomputes it from the row being written (the ORM's
 * flushes, `nativeUpdate`, hand-run SQL alike). Rows other than outposts get
 * NULL. The function never raises: a value it cannot read becomes NULL, and
 * the reader then reads the whole row, as before.
 *
 * Backfills every outpost row once, here (one UPDATE; the layouts are not
 * rewritten, only the new column).
 */
export class Migration20261225_AddOutpostMapData extends Migration {
  async up(): Promise<void> {
    this.addSql(`ALTER TABLE "bym"."save" ADD COLUMN IF NOT EXISTS "mapdata" jsonb NULL;`);
    this.addSql(`
      CREATE OR REPLACE FUNCTION "bym"."outpost_map_data"(buildings jsonb)
      RETURNS jsonb
      LANGUAGE plpgsql IMMUTABLE
      AS $fn$
      DECLARE kept jsonb;
      BEGIN
        IF buildings IS NULL OR jsonb_typeof(buildings) <> 'object' THEN
          RETURN jsonb_build_object('v', 1, 'b', buildings);
        END IF;
        SELECT jsonb_object_agg(e.key, e.value) INTO kept
        FROM jsonb_each(buildings) AS e
        WHERE CASE
          WHEN jsonb_typeof(e.value) <> 'object' THEN true
          WHEN e.value ? 'cB' OR e.value ? 'cU' OR e.value ? 'cF' THEN true
          WHEN (e.value -> 't') IS NULL OR jsonb_typeof(e.value -> 't') = 'null' THEN false
          WHEN jsonb_typeof(e.value -> 't') = 'number' THEN (e.value -> 't')::numeric::double precision IN (13, 15, 16, 128)
          ELSE true
        END;
        IF kept IS NULL THEN
          SELECT jsonb_build_object(e.key, e.value) INTO kept FROM jsonb_each(buildings) AS e LIMIT 1;
        END IF;
        RETURN jsonb_build_object('v', 1, 'b', COALESCE(kept, '{}'::jsonb));
      EXCEPTION WHEN OTHERS THEN
        RETURN NULL;
      END;
      $fn$;
    `);
    this.addSql(`
      CREATE OR REPLACE FUNCTION "bym"."save_sync_mapdata"()
      RETURNS trigger
      LANGUAGE plpgsql
      AS $fn$
      BEGIN
        IF NEW."type" = 'outpost' THEN
          NEW."mapdata" := "bym"."outpost_map_data"(NEW."buildingdata");
        ELSE
          NEW."mapdata" := NULL;
        END IF;
        RETURN NEW;
      END;
      $fn$;
    `);
    this.addSql(`DROP TRIGGER IF EXISTS "save_sync_mapdata" ON "bym"."save";`);
    this.addSql(`
      CREATE TRIGGER "save_sync_mapdata"
        BEFORE INSERT OR UPDATE OF "buildingdata", "type", "mapdata" ON "bym"."save"
        FOR EACH ROW EXECUTE FUNCTION "bym"."save_sync_mapdata"();
    `);
    // The backfill: setting the column fires the trigger above, which works
    // the slice out from each outpost's row.
    this.addSql(`UPDATE "bym"."save" SET "mapdata" = NULL WHERE "type" = 'outpost' AND "mapdata" IS NULL;`);
  }
}
