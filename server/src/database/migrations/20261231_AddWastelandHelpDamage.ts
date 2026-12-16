import { Migration } from "@mikro-orm/migrations";

/**
 * Who helped, for the caller (patch 11.9, owner 16 Dec 2026): a player who
 * called for help in the Frozen Wasteland sees which friends were paid for
 * helping, each with the damage their attack added ("Helped by Shiro
 * (+34%)"), on the yard's card and once in a note.
 *
 * - `bym.frostmaw_wasteland_help.damage`: the points of damage the helper's
 *   attack added itself (`wasteland.ts` `helperAddedDamage`), written with
 *   each paid help from now on. Null on the helps paid before this patch:
 *   those are not shown (owner: leave them out).
 * - `seen_at`: when the caller had the note for it, on any device
 *   (`POST /bm/wasteland/helped/seen`); null while new.
 * - `frostmaw_wasteland_help_owner`: the caller's helps in a run, read when
 *   their map opens (the primary key leads with the helper).
 *
 * Additive: nullable columns with no default, which Postgres adds without
 * rewriting the table, and an index on a table of a few rows a day.
 */
export class Migration20261231_AddWastelandHelpDamage extends Migration {
  async up(): Promise<void> {
    this.addSql(`ALTER TABLE "bym"."frostmaw_wasteland_help" ADD COLUMN IF NOT EXISTS "damage" smallint NULL;`);
    this.addSql(`ALTER TABLE "bym"."frostmaw_wasteland_help" ADD COLUMN IF NOT EXISTS "seen_at" timestamptz NULL;`);
    this.addSql(`
      CREATE INDEX IF NOT EXISTS "frostmaw_wasteland_help_owner"
          ON "bym"."frostmaw_wasteland_help" ("owner_userid", "run_start");
    `);
  }
}
