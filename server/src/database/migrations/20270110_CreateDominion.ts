import { Migration } from "@mikro-orm/migrations";

/** The event owns its roster. No MR2 world, cell, main save or public profile is modified. */
export class Migration20270110_CreateDominion extends Migration {
  async up(): Promise<void> {
    this.addSql(`
      CREATE TABLE IF NOT EXISTS bym.dominion_season (
        starts_at bigint PRIMARY KEY,
        drawn boolean NOT NULL DEFAULT false
      );
    `);
    this.addSql(`
      CREATE TABLE IF NOT EXISTS bym.dominion_entry (
        entry_id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        starts_at bigint NOT NULL REFERENCES bym.dominion_season ON DELETE CASCADE,
        userid integer REFERENCES bym."user"(userid) ON DELETE CASCADE,
        group_key text,
        world integer CHECK (world > 0),
        alias text,
        CHECK ((world IS NULL) = (alias IS NULL)),
        CHECK (userid IS NOT NULL OR (group_key IS NULL AND world IS NOT NULL)),
        UNIQUE (starts_at, userid),
        UNIQUE (starts_at, world, alias),
        UNIQUE (starts_at, world, group_key)
      );
    `);
    this.addSql(`CREATE INDEX IF NOT EXISTS dominion_entry_user ON bym.dominion_entry (userid);`);
  }

  async down(): Promise<void> {
    this.addSql(`DROP TABLE IF EXISTS bym.dominion_entry;`);
    this.addSql(`DROP TABLE IF EXISTS bym.dominion_season;`);
  }
}
