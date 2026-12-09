import { Migration } from "@mikro-orm/migrations";

/**
 * Adds `user.outpost_bonus_collapsed`: the player folded the outpost view's
 * bonus panel (owner, 9 Dec 2026: "collapsible ... synced across all
 * outposts"). One choice for every outpost and every device; open for
 * everyone to start with.
 */
export class AddOutpostBonusCollapsedToUser extends Migration {
  async up(): Promise<void> {
    this.addSql(
      `ALTER TABLE "bym"."user" ADD COLUMN IF NOT EXISTS "outpost_bonus_collapsed" boolean NOT NULL DEFAULT false;`
    );
  }

  async down(): Promise<void> {
    this.addSql(`ALTER TABLE "bym"."user" DROP COLUMN IF EXISTS "outpost_bonus_collapsed";`);
  }
}
