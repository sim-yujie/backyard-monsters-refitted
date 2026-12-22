import { Migration } from "@mikro-orm/migrations";

/** One event-only state row per season and draw assignment. */
export class Migration20270112_CreateDominionWorlds extends Migration {
  async up(): Promise<void> {
    this.addSql(`
      ALTER TABLE bym.dominion_entry
      ADD COLUMN IF NOT EXISTS preparation jsonb CHECK (jsonb_typeof(preparation) = 'object');
    `);
    this.addSql(`
      CREATE TABLE IF NOT EXISTS bym.dominion_world (
        starts_at bigint NOT NULL REFERENCES bym.dominion_season ON DELETE CASCADE,
        world integer NOT NULL CHECK (world > 0),
        state jsonb CHECK (jsonb_typeof(state) = 'object'),
        PRIMARY KEY (starts_at, world)
      );
    `);
  }

  async down(): Promise<void> {
    this.addSql("DROP TABLE IF EXISTS bym.dominion_world;");
    this.addSql("ALTER TABLE bym.dominion_entry DROP COLUMN IF EXISTS preparation;");
  }
}
