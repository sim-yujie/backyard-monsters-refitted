import { Migration } from "@mikro-orm/migrations";

/**
 * The owner's private note on a suggestion (owner, 30 Dec 2026), for planning
 * later work: `bym.discord_suggestion.owner_note`, on one post of the idea.
 * It never goes to Discord or to Claude's reader.
 */
export class Migration20270217_AddSuggestionNotes extends Migration {
  async up(): Promise<void> {
    this.addSql(`ALTER TABLE "bym"."discord_suggestion" ADD COLUMN IF NOT EXISTS "owner_note" text NOT NULL DEFAULT '';`);
  }

  async down(): Promise<void> {
    this.addSql(`ALTER TABLE "bym"."discord_suggestion" DROP COLUMN IF EXISTS "owner_note";`);
  }
}
