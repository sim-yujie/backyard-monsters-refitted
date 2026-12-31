import { Migration } from "@mikro-orm/migrations";

/**
 * The Cinder Pit (beta 12, `config/PitConfig.ts`, `services/inferno/pit.ts`):
 * the player's pit, on their `bym.inferno_progress` row.
 *
 * - `pit_opened_at`: when the pit raid was won and the pit opened; null until then.
 * - `pit_raid`: the pit raid's tries, `{ tries, lastAt, best }` (best = the
 *   best share of the yard left standing, 0-1).
 * - `pit_destroyed`: the floors in order, 1 once cleared.
 * - `pit_best`: the best damage (0-100) on each floor, in order.
 * - `pit_yards`: what each floor not yet cleared kept from the attacks on it,
 *   by base id: `{ health, looted, monsters }` (as `descent_yards`).
 * - `pit_rewards`: the milestones paid, by floor number: unix seconds each.
 *
 * Additive only: new columns, the nullable one with no default and the
 * jsonb ones with a constant default, which Postgres adds without rewriting
 * the table. Every existing row reads "pit sealed, nothing done".
 */
export class Migration20261226_AddPitToInfernoProgress extends Migration {
  async up(): Promise<void> {
    this.addSql(`ALTER TABLE "bym"."inferno_progress"
      ADD COLUMN IF NOT EXISTS "pit_opened_at" timestamptz NULL,
      ADD COLUMN IF NOT EXISTS "pit_raid"      jsonb NOT NULL DEFAULT '{}'::jsonb,
      ADD COLUMN IF NOT EXISTS "pit_destroyed" jsonb NOT NULL DEFAULT '[]'::jsonb,
      ADD COLUMN IF NOT EXISTS "pit_best"      jsonb NOT NULL DEFAULT '[]'::jsonb,
      ADD COLUMN IF NOT EXISTS "pit_yards"     jsonb NOT NULL DEFAULT '{}'::jsonb,
      ADD COLUMN IF NOT EXISTS "pit_rewards"   jsonb NOT NULL DEFAULT '{}'::jsonb;`);
  }
}
