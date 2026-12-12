import { Migration } from "@mikro-orm/migrations";

/**
 * The Frozen Wasteland (owner's grilling, 8 Dec 2026, `services/wasteland/`):
 *
 * 1. `bym.frostmaw_wasteland`: one row per player, made the first time they
 *    attack a Wasteland yard or call for help. `run_start` is the Frostmaw
 *    run the map belongs to (a new run starts a fresh map), `cleared` the
 *    yards cleared (base id -> unix seconds), `yards` what the yards attacked
 *    but not cleared kept (base id -> health, defenders, loot given up,
 *    damage), `throne_cleared_at` the Ice Throne cleared, `krampus_claimed_at`
 *    its owned Krampus claimed (once ever), `call_baseid`/`call_at` the yard
 *    the player called their friends to. The friends' list reads the calls
 *    by the partial index.
 *
 * 2. `bym.frostmaw_wasteland_help`: one row per yard a friend was paid for
 *    clearing (once per helper, player, run and yard), and the helper's day
 *    count by the index.
 *
 * Additive.
 */
export class Migration20261221_CreateFrostmawWasteland extends Migration {
  async up(): Promise<void> {
    this.addSql(`
      CREATE TABLE IF NOT EXISTS "bym"."frostmaw_wasteland" (
        "userid"             integer     PRIMARY KEY,
        "run_start"          timestamptz NOT NULL,
        "cleared"            jsonb       NOT NULL DEFAULT '{}'::jsonb,
        "yards"              jsonb       NOT NULL DEFAULT '{}'::jsonb,
        "throne_cleared_at"  timestamptz NULL,
        "krampus_claimed_at" timestamptz NULL,
        "call_baseid"        text        NULL,
        "call_at"            timestamptz NULL,
        "updated_at"         timestamptz NOT NULL DEFAULT now()
      );
    `);
    this.addSql(`
      CREATE INDEX IF NOT EXISTS "frostmaw_wasteland_calls"
          ON "bym"."frostmaw_wasteland" ("userid") WHERE "call_baseid" IS NOT NULL;
    `);
    this.addSql(`
      CREATE TABLE IF NOT EXISTS "bym"."frostmaw_wasteland_help" (
        "helper_userid" integer     NOT NULL,
        "owner_userid"  integer     NOT NULL,
        "run_start"     timestamptz NOT NULL,
        "baseid"        text        NOT NULL,
        "shiny"         integer     NOT NULL,
        "at"            timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY ("helper_userid", "owner_userid", "run_start", "baseid")
      );
    `);
    this.addSql(`
      CREATE INDEX IF NOT EXISTS "frostmaw_wasteland_help_day"
          ON "bym"."frostmaw_wasteland_help" ("helper_userid", "at");
    `);
  }
}
