import { Migration } from "@mikro-orm/migrations";

/**
 * The database tells the server when an alliance's Map Room 2 sight may have
 * changed (server lag fix, 15 Dec 2026; `services/maproom/sight/allianceSight.ts`).
 *
 * The server keeps each alliance's sight union in memory and reads a member
 * again only when told their sight changed. The write paths tell it
 * themselves (cheap, at once), but a path that forgets would leave the union
 * wrong until a restart. These triggers close that for every write, ORM
 * flush, `nativeUpdate` or hand-run SQL alike: they sit on exactly the rows
 * the union is built from, and send a notice on the `bym_sight` channel when
 * the write commits (nothing for a write rolled back; Postgres sends a notice
 * repeated within one transaction once). The server listens on a connection
 * of its own (`services/maproom/sight/sightNotices.ts`).
 *
 * What the union reads, and the notice for it:
 * - `bym.save`, rows of type `main` or `outpost`: a main yard's `userid`,
 *   `worldid`, `homebase` and `outposts`, and every yard's Flinger (`flinger`,
 *   `flingerdata`, its countdown measured from `savetime`, and `buildingdata`
 *   / `buildinghealthdata` for a row whose `flingerdata` could not be made).
 *   An insert, a delete, or an update that moves any of these sends
 *   `y:<alliance>:<userid>:<baseid>` for the row's owner (before and after,
 *   if the owner changed), when the owner is in an alliance: read that member
 *   again, and that yard's Flinger. A `savetime` that moves alone sends one
 *   only while a Flinger countdown runs (`cU`, `cB`): only then does it move
 *   the level's clock. Writes that touch none of these (resources, monsters,
 *   the layout of a yard whose Flinger did not change, which `flingerdata`
 *   already tells apart) send nothing. Cost on lag_sight_db (15 Dec 2026):
 *   an update that sets none of the listed columns, nothing; a save that
 *   sets `savetime` but moves nothing the sight reads, about 30 us (the WHEN
 *   checks); one that sends a notice, about 60 us more (the owner's
 *   alliance looked up, the notice queued at commit).
 * - `bym."user"`: a player joining, leaving or moving alliance, or a player
 *   row inserted or deleted with one (account deletion), sends
 *   `m:<alliance>` for each alliance involved: read its member list again.
 *
 * AFTER triggers: they read the row as written, after the BEFORE triggers
 * that keep `flingerdata` (`20261218_AddFlingerData`), `incomedata` and
 * `mapdata` (`20261225_AddOutpostMapData`), and change nothing.
 */
export class Migration20261226_AddSightNotices extends Migration {
  async up(): Promise<void> {
    this.addSql(`
      CREATE OR REPLACE FUNCTION "bym"."sight_notice_save"()
      RETURNS trigger
      LANGUAGE plpgsql
      AS $fn$
      DECLARE alliance integer;
      BEGIN
        IF TG_OP IN ('UPDATE', 'DELETE') AND OLD."type" IN ('main', 'outpost') THEN
          SELECT u."alliance_id" INTO alliance FROM "bym"."user" u WHERE u."userid" = OLD."userid";
          IF alliance IS NOT NULL THEN
            PERFORM pg_notify('bym_sight', 'y:' || alliance || ':' || OLD."userid" || ':' || COALESCE(OLD."baseid", ''));
          END IF;
        END IF;
        IF TG_OP IN ('INSERT', 'UPDATE') AND NEW."type" IN ('main', 'outpost') AND (
          TG_OP = 'INSERT'
          OR OLD."type" IS NULL OR OLD."type" NOT IN ('main', 'outpost')
          OR OLD."userid" IS DISTINCT FROM NEW."userid"
          OR OLD."baseid" IS DISTINCT FROM NEW."baseid"
        ) THEN
          SELECT u."alliance_id" INTO alliance FROM "bym"."user" u WHERE u."userid" = NEW."userid";
          IF alliance IS NOT NULL THEN
            PERFORM pg_notify('bym_sight', 'y:' || alliance || ':' || NEW."userid" || ':' || COALESCE(NEW."baseid", ''));
          END IF;
        END IF;
        RETURN NULL;
      END;
      $fn$;
    `);
    this.addSql(`DROP TRIGGER IF EXISTS "save_sight_notice_insert" ON "bym"."save";`);
    this.addSql(`
      CREATE TRIGGER "save_sight_notice_insert"
        AFTER INSERT ON "bym"."save"
        FOR EACH ROW WHEN (NEW."type" IN ('main', 'outpost'))
        EXECUTE FUNCTION "bym"."sight_notice_save"();
    `);
    this.addSql(`DROP TRIGGER IF EXISTS "save_sight_notice_delete" ON "bym"."save";`);
    this.addSql(`
      CREATE TRIGGER "save_sight_notice_delete"
        AFTER DELETE ON "bym"."save"
        FOR EACH ROW WHEN (OLD."type" IN ('main', 'outpost'))
        EXECUTE FUNCTION "bym"."sight_notice_save"();
    `);
    // No SQL function in a WHEN: Postgres would inline (parse) it again for
    // every statement. Two update triggers, each listing only its own columns, so a write that
    // sets neither list (most saves set `savetime`, never `outposts`) pays only
    // the cheap checks: a main yard's `outposts` can be tens of kilobytes, and
    // comparing it on every save would cost more than the rest together. A
    // write that fires both sends the same notice, which Postgres sends once.
    this.addSql(`DROP TRIGGER IF EXISTS "save_sight_notice_update" ON "bym"."save";`);
    this.addSql(`
      CREATE TRIGGER "save_sight_notice_update"
        AFTER UPDATE OF "userid", "baseid", "type", "flinger", "flingerdata", "savetime", "buildingdata", "buildinghealthdata"
        ON "bym"."save"
        FOR EACH ROW WHEN (
          (OLD."type" IN ('main', 'outpost') OR NEW."type" IN ('main', 'outpost')) AND (
            OLD."userid" IS DISTINCT FROM NEW."userid"
            OR OLD."baseid" IS DISTINCT FROM NEW."baseid"
            OR OLD."type" IS DISTINCT FROM NEW."type"
            OR OLD."flinger" IS DISTINCT FROM NEW."flinger"
            OR OLD."flingerdata" IS DISTINCT FROM NEW."flingerdata"
            OR (OLD."savetime" IS DISTINCT FROM NEW."savetime" AND (
              NEW."flingerdata" IS NULL
              OR jsonb_path_exists(NEW."flingerdata", '$.b.* ? (exists(@.cU) || exists(@.cB))')))
            OR (NEW."flingerdata" IS NULL AND (
              OLD."buildingdata" IS DISTINCT FROM NEW."buildingdata"
              OR OLD."buildinghealthdata" IS DISTINCT FROM NEW."buildinghealthdata"))
          )
        )
        EXECUTE FUNCTION "bym"."sight_notice_save"();
    `);
    this.addSql(`DROP TRIGGER IF EXISTS "save_sight_notice_bases" ON "bym"."save";`);
    this.addSql(`
      CREATE TRIGGER "save_sight_notice_bases"
        AFTER UPDATE OF "userid", "baseid", "type", "worldid", "homebase", "outposts"
        ON "bym"."save"
        FOR EACH ROW WHEN (
          (OLD."type" = 'main' OR NEW."type" = 'main') AND (
            OLD."userid" IS DISTINCT FROM NEW."userid"
            OR OLD."baseid" IS DISTINCT FROM NEW."baseid"
            OR OLD."type" IS DISTINCT FROM NEW."type"
            OR OLD."worldid" IS DISTINCT FROM NEW."worldid"
            OR OLD."homebase" IS DISTINCT FROM NEW."homebase"
            OR OLD."outposts" IS DISTINCT FROM NEW."outposts"
          )
        )
        EXECUTE FUNCTION "bym"."sight_notice_save"();
    `);
    this.addSql(`
      CREATE OR REPLACE FUNCTION "bym"."sight_notice_member"()
      RETURNS trigger
      LANGUAGE plpgsql
      AS $fn$
      BEGIN
        IF TG_OP IN ('UPDATE', 'DELETE') AND OLD."alliance_id" IS NOT NULL THEN
          PERFORM pg_notify('bym_sight', 'm:' || OLD."alliance_id");
        END IF;
        IF TG_OP IN ('INSERT', 'UPDATE') AND NEW."alliance_id" IS NOT NULL THEN
          PERFORM pg_notify('bym_sight', 'm:' || NEW."alliance_id");
        END IF;
        RETURN NULL;
      END;
      $fn$;
    `);
    this.addSql(`DROP TRIGGER IF EXISTS "user_sight_notice_insert" ON "bym"."user";`);
    this.addSql(`
      CREATE TRIGGER "user_sight_notice_insert"
        AFTER INSERT ON "bym"."user"
        FOR EACH ROW WHEN (NEW."alliance_id" IS NOT NULL)
        EXECUTE FUNCTION "bym"."sight_notice_member"();
    `);
    this.addSql(`DROP TRIGGER IF EXISTS "user_sight_notice_update" ON "bym"."user";`);
    this.addSql(`
      CREATE TRIGGER "user_sight_notice_update"
        AFTER UPDATE OF "alliance_id" ON "bym"."user"
        FOR EACH ROW WHEN (OLD."alliance_id" IS DISTINCT FROM NEW."alliance_id")
        EXECUTE FUNCTION "bym"."sight_notice_member"();
    `);
    this.addSql(`DROP TRIGGER IF EXISTS "user_sight_notice_delete" ON "bym"."user";`);
    this.addSql(`
      CREATE TRIGGER "user_sight_notice_delete"
        AFTER DELETE ON "bym"."user"
        FOR EACH ROW WHEN (OLD."alliance_id" IS NOT NULL)
        EXECUTE FUNCTION "bym"."sight_notice_member"();
    `);
  }
}
