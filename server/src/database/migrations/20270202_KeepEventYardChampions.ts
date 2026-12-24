import { Migration } from "@mikro-orm/migrations";

/**
 * The health an event yard's champions were left at, by champion type
 * (Brukkarg War and Creature Carnage, owner 24 Dec 2026;
 * `services/events/yards/yardStore.ts`): a champion hurt or beaten in one
 * attack stays so in the next, until the yard is whole again a day later.
 *
 * Additive only: one new column with a constant default, so the rows already
 * there mean what they meant (every champion at full health), and the release
 * before this one never names it.
 */
export class Migration20270202_KeepEventYardChampions extends Migration {
  async up(): Promise<void> {
    this.addSql(`ALTER TABLE "bym"."event_yard" ADD COLUMN IF NOT EXISTS "champions" jsonb NOT NULL DEFAULT '{}'::jsonb;`);
  }

  async down(): Promise<void> {
    this.addSql(`ALTER TABLE "bym"."event_yard" DROP COLUMN IF EXISTS "champions";`);
  }
}
