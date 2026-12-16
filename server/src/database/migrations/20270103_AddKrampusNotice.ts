import { Migration } from "@mikro-orm/migrations";

/**
 * "Krampus unlocked" (patch 11.10, owner 16 Dec 2026): like "Korath
 * unlocked", a one-time pop-up on the player's own main yard after the Ice
 * Throne falls, while the claim is open. `krampus_notice_at` is when they
 * were shown it, on any device (`POST /bm/wasteland/krampus/seen`); null
 * while due. Kept across runs, like the claim: shown once ever.
 *
 * Additive: one nullable column with no default, which Postgres adds without
 * rewriting the table.
 */
export class Migration20270103_AddKrampusNotice extends Migration {
  async up(): Promise<void> {
    this.addSql(`ALTER TABLE "bym"."frostmaw_wasteland" ADD COLUMN IF NOT EXISTS "krampus_notice_at" timestamptz NULL;`);
  }
}
