import { Migration } from "@mikro-orm/migrations";

/**
 * Lets `bym.monster_usage` hold Monster Dominion's attacks too, as `dominion`
 * (`services/dominion/armyCounts.ts`).
 *
 * Only widens the check: every row already there fits it, and the release
 * before this one writes none of the new value.
 */
export class Migration20270130_CountDominionArmies extends Migration {
  async up(): Promise<void> {
    this.addSql(`ALTER TABLE "bym"."monster_usage" DROP CONSTRAINT IF EXISTS "monster_usage_arena_check";`);
    this.addSql(`
      ALTER TABLE "bym"."monster_usage" ADD CONSTRAINT "monster_usage_arena_check"
        CHECK ("arena" IN ('mr1', 'mr2', 'inferno', 'descent', 'event', 'frostmaw', 'dominion'));
    `);
  }
}
