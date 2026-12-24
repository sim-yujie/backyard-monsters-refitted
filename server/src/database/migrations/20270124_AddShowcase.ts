import { Migration } from "@mikro-orm/migrations";

/**
 * The achievement showcase (beta 13, `services/showcase/showcase.ts`): up to
 * three earned achievements a player pins to their card and profile.
 *
 * `bym.player_profile.showcase` holds their numbers in the order shown, null
 * for none (every account until it pins one). Whether each is earned is
 * checked as it is saved and again as it is shown. The row goes with the
 * account, as the bio does.
 *
 * Additive only: one nullable column with no default, which Postgres adds
 * without rewriting the table.
 */
export class Migration20270124_AddShowcase extends Migration {
  async up(): Promise<void> {
    this.addSql(
      `ALTER TABLE "bym"."player_profile" ADD COLUMN IF NOT EXISTS "showcase" integer[] NULL CHECK (cardinality("showcase") <= 3);`
    );
  }

  async down(): Promise<void> {
    this.addSql(`ALTER TABLE "bym"."player_profile" DROP COLUMN IF EXISTS "showcase";`);
  }
}
