import { Migration } from "@mikro-orm/migrations";

/** Who changed the Monster Dominion season from the dashboard, and what it was after. Additive only. */
export class Migration20270113_CreateDominionLog extends Migration {
  async up(): Promise<void> {
    this.addSql(`
      CREATE TABLE IF NOT EXISTS bym.dominion_log (
        id bigserial PRIMARY KEY,
        at timestamptz NOT NULL DEFAULT now(),
        by_user integer,
        action text NOT NULL,
        summary text NOT NULL,
        value jsonb NOT NULL
      );
    `);
  }

  async down(): Promise<void> {
    this.addSql("DROP TABLE IF EXISTS bym.dominion_log;");
  }
}
