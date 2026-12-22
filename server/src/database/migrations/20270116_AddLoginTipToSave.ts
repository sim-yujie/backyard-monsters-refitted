import { Migration } from "@mikro-orm/migrations";

/**
 * Adds save.logintip, the login tip's memory (`services/loginTip/loginTip.ts`):
 * when a tip was last on the player's screen, and when each kind was.
 * Server-only, main saves only. NULL until the first tip shows. A nullable
 * column with no default: no row is rewritten.
 */
export class Migration20270116_AddLoginTipToSave extends Migration {
  async up(): Promise<void> {
    this.addSql(`
      ALTER TABLE "bym"."save"
        ADD COLUMN IF NOT EXISTS "logintip" jsonb NULL;
    `);
  }

  async down(): Promise<void> {
    this.addSql(`ALTER TABLE "bym"."save" DROP COLUMN IF EXISTS "logintip";`);
  }
}
