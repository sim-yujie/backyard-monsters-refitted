import { Migration } from "@mikro-orm/migrations";

/**
 * Lets `bym.monster_usage` hold the attacks on the big events' yards too
 * (Beta 13, owner 23 Dec 2026: "record down for all of these larger scale
 * events"): `event` for the event yards (Brukkarg War, Creature Carnage) and
 * `frostmaw` for Frostmaw's Wasteland (`services/stats/monsterUsage.ts`).
 *
 * Only widens the check: every row already there fits it, and the release
 * before this one writes none of the new values.
 */
export class Migration20270128_CountEventArmies extends Migration {
  async up(): Promise<void> {
    this.addSql(`ALTER TABLE "bym"."monster_usage" DROP CONSTRAINT IF EXISTS "monster_usage_arena_check";`);
    this.addSql(`
      ALTER TABLE "bym"."monster_usage" ADD CONSTRAINT "monster_usage_arena_check"
        CHECK ("arena" IN ('mr1', 'mr2', 'inferno', 'descent', 'event', 'frostmaw'));
    `);
  }
}
