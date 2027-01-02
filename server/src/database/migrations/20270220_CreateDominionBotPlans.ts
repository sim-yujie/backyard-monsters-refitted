import { Migration } from "@mikro-orm/migrations";

/**
 * The attacks Monster Dominion's bots know (`services/dominion/botBookStore.ts`):
 * copies of saved Repeat attacks with what each did in the event's own battle.
 * No account, name or date of the player is kept with them. Additive only.
 */
export class Migration20270220_CreateDominionBotPlans extends Migration {
  async up(): Promise<void> {
    this.addSql(`
      CREATE TABLE IF NOT EXISTS bym.dominion_bot_plan (
        target text NOT NULL,
        key text NOT NULL,
        plan jsonb NOT NULL,
        added_at timestamptz NOT NULL DEFAULT now(),
        rules smallint,
        result jsonb,
        PRIMARY KEY (target, key)
      );
    `);
  }

  async down(): Promise<void> {
    this.addSql("DROP TABLE IF EXISTS bym.dominion_bot_plan;");
  }
}
