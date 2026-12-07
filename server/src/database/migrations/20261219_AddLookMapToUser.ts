import { Migration } from "@mikro-orm/migrations";

/**
 * Whether Map Room 2 is held back on the player's device (patch 10.3): `ok`,
 * `low` (the map opens at Low there) or `plain` (no painted look either). The
 * web client sends it with the rest of its Look and sound choices
 * (`POST /player/look`, `services/user/lookReport.ts`).
 *
 * Why: the client used to re-send "map held at Low" as a browser error on
 * every page load — 337 rows from about 20 devices in nine days, against 11
 * real stalls. The state now rides along with the look, so the owner counts
 * the held-back devices with SQL:
 *
 * ```sql
 * SELECT look_map, count(*) FROM bym."user"
 *  WHERE look_seen_at >= now() - interval '7 days' GROUP BY 1;
 * ```
 *
 * Null until the player's first load on a client that sends it.
 */
export class AddLookMapToUser extends Migration {
  async up(): Promise<void> {
    this.addSql(`ALTER TABLE "bym"."user" ADD COLUMN IF NOT EXISTS "look_map" varchar(8) NULL;`);
  }

  async down(): Promise<void> {
    this.addSql(`ALTER TABLE "bym"."user" DROP COLUMN IF EXISTS "look_map";`);
  }
}
