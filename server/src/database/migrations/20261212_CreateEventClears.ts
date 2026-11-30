import { Migration } from "@mikro-orm/migrations";

/**
 * The battle event clears (beta 10, owner 30 Nov 2026,
 * `services/events/eventClears.ts`): one row per player and cleared event
 * run (Brukkarg War's 5th yard, Wild Monster Invasion's wave 30, Monster
 * Madness's 100M points, later Monster Blitzkrieg). Each clear pays one prize
 * the player picks: a Spurtz Cannon (`cannon`), a cannon's next tier
 * (`upgrade`) or a champion crystal (`crystal`).
 *
 * - The primary key is the "a run clears once" rule: a clear is an
 *   `INSERT ... ON CONFLICT DO NOTHING`, so a replay, a double request or two
 *   tabs record it once.
 * - `pick` is null while the prize waits (never lost, offered every time the
 *   player opens Events); the pick is one `UPDATE ... WHERE pick IS NULL`,
 *   so it lands once.
 *
 * Every read and write names one player, and the key starts with `userid`:
 * one index look, never a scan. A player gains a row per event run cleared
 * (a few a month), so the table stays small. No entity: raw SQL only.
 * Additive only.
 */
export class Migration20261212_CreateEventClears extends Migration {
  async up(): Promise<void> {
    this.addSql(`
      CREATE TABLE IF NOT EXISTS "bym"."event_clear" (
        "userid" integer NOT NULL,
        "run_id" text NOT NULL CHECK (length("run_id") BETWEEN 1 AND 64),
        "event_key" text NOT NULL CHECK (length("event_key") BETWEEN 1 AND 32),
        "cleared_at" integer NOT NULL,
        "pick" text NULL CHECK ("pick" IN ('cannon', 'upgrade', 'crystal')),
        "picked_at" integer NULL,
        PRIMARY KEY ("userid", "run_id")
      );
    `);
  }

  async down(): Promise<void> {
    this.addSql(`DROP TABLE IF EXISTS "bym"."event_clear";`);
  }
}
