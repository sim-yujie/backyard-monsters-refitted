import { Migration } from "@mikro-orm/migrations";

/**
 * Brukkarg War's bonus yards (beta 13, owner 24 Dec 2026;
 * `services/events/yards/bonusYardCopy.ts`): the copies of other players'
 * yards each player fights after the event's fifth, one row per player, run
 * and yard.
 *
 * `source_userid` is whose yard was copied, kept so that a player's three
 * differ; it is never served. A deleted account takes its own rows with it
 * and is forgotten as a source.
 *
 * Additive only: one new, empty table. `event_yard_copy` (the fifth yard)
 * stays as it is.
 */
export class Migration20270201_CreateEventYardBonus extends Migration {
  async up(): Promise<void> {
    this.addSql(`
      CREATE TABLE IF NOT EXISTS "bym"."event_yard_bonus" (
        "userid"        integer NOT NULL REFERENCES "bym"."user" ("userid") ON DELETE CASCADE,
        "run_id"        text NOT NULL CHECK (length("run_id") BETWEEN 1 AND 64),
        "baseid"        text NOT NULL CHECK (length("baseid") BETWEEN 1 AND 16),
        "yard"          jsonb NOT NULL,
        "source_userid" integer REFERENCES "bym"."user" ("userid") ON DELETE SET NULL,
        "created_at"    timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY ("userid", "run_id", "baseid")
      );
    `);
    this.addSql(`CREATE INDEX IF NOT EXISTS "event_yard_bonus_source" ON "bym"."event_yard_bonus" ("source_userid");`);
  }

  async down(): Promise<void> {
    this.addSql(`DROP TABLE IF EXISTS "bym"."event_yard_bonus";`);
  }
}
