import { Migration } from "@mikro-orm/migrations";

/** Each local practice world belongs to one account and is deleted with it. */
export class Migration20270111_CreateDominionPractice extends Migration {
  async up(): Promise<void> {
    this.addSql(`
      CREATE TABLE IF NOT EXISTS bym.dominion_practice (
        userid integer PRIMARY KEY REFERENCES bym."user"(userid) ON DELETE CASCADE,
        world jsonb NOT NULL CHECK (jsonb_typeof(world) = 'object')
      );
    `);
  }

  async down(): Promise<void> {
    this.addSql("DROP TABLE IF EXISTS bym.dominion_practice;");
  }
}
