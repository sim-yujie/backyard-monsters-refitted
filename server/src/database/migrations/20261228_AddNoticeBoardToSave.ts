import { Migration } from "@mikro-orm/migrations";

/**
 * Adds save.noticeboard, the Notice Board's record (beta 12,
 * `services/noticeBoard/state.ts`): the UTC day it last opened by itself,
 * when it was last opened, the poster keys the player has seen, and where the
 * "while you were away" list starts. Server-only, main saves only, written
 * under the main row's lock. NULL until the board's first read.
 */
export class Migration20261228_AddNoticeBoardToSave extends Migration {
  async up(): Promise<void> {
    this.addSql(`
      ALTER TABLE "bym"."save"
        ADD COLUMN IF NOT EXISTS "noticeboard" jsonb NULL;
    `);
  }

  async down(): Promise<void> {
    this.addSql(`ALTER TABLE "bym"."save" DROP COLUMN IF EXISTS "noticeboard";`);
  }
}
