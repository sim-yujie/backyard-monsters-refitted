import { Migration } from "@mikro-orm/migrations";

/**
 * Map Room 1 pairs split for good (owner's grilling, 14 Dec 2026, beta 12;
 * `services/maproom/v1/newcomerSplit.ts`). Written by raw SQL; no entity.
 *
 * One row per pair: the player who landed 3 one-sided attacks in 7 days on a
 * newcomer (an account under 14 days old, 3+ levels below, who never hit
 * back), and that newcomer. While a row exists, neither is put on the
 * other's neighbour list again (re-search or attack) and the attack load
 * refuses the pair both ways. Rows are never removed by the game; a deleted
 * account takes its rows with it (ON DELETE CASCADE).
 *
 * - `attacks`: the attacks counted when the split was made (3).
 * - `attacker_level`, `victim_level`: their levels at that moment, for the
 *   dashboard's player page.
 *
 * Additive only.
 */
export class Migration20261229_CreateMr1Split extends Migration {
  async up(): Promise<void> {
    this.addSql(`
      CREATE TABLE IF NOT EXISTS "bym"."mr1_split" (
        "attacker_userid" integer     NOT NULL REFERENCES "bym"."user" ("userid") ON DELETE CASCADE,
        "victim_userid"   integer     NOT NULL REFERENCES "bym"."user" ("userid") ON DELETE CASCADE,
        "split_at"        timestamptz NOT NULL DEFAULT now(),
        "attacks"         smallint    NOT NULL,
        "attacker_level"  integer     NOT NULL,
        "victim_level"    integer     NOT NULL,
        PRIMARY KEY ("attacker_userid", "victim_userid")
      );
    `);
    this.addSql(`CREATE INDEX IF NOT EXISTS "mr1_split_victim" ON "bym"."mr1_split" ("victim_userid");`);
  }
}
