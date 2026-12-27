import { Migration } from "@mikro-orm/migrations";

/**
 * The everyday Frozen Wasteland (owner, 27 Dec 2026,
 * `services/wasteland/everyday/`): one row per player, made when their first
 * step plays (or their event progress is taken over). Kept apart from the
 * event's `frostmaw_chain` and `frostmaw_wasteland`, which it never writes,
 * so next Christmas may give them two maps or one.
 *
 * `step`, `last_at`, `seen_step`: Frostmaw's five steps, as `frostmaw_chain`
 * keeps them. `opened_at`: the player's own portal opened; the rings count
 * from it. `cleared`, `yards`, `throne_cleared_at`, `krampus_claimed_at`,
 * `krampus_notice_at`: as `frostmaw_wasteland`. `gone_at`: the snowstorm took
 * the portal, for good.
 *
 * Additive.
 */
export class Migration20270207_CreateEverydayWasteland extends Migration {
  async up(): Promise<void> {
    this.addSql(`
      CREATE TABLE IF NOT EXISTS "bym"."everyday_wasteland" (
        "userid"             integer     PRIMARY KEY,
        "step"               smallint    NOT NULL DEFAULT 0 CHECK ("step" BETWEEN 0 AND 5),
        "last_at"            timestamptz NULL,
        "seen_step"          smallint    NULL,
        "opened_at"          timestamptz NULL,
        "cleared"            jsonb       NOT NULL DEFAULT '{}'::jsonb,
        "yards"              jsonb       NOT NULL DEFAULT '{}'::jsonb,
        "throne_cleared_at"  timestamptz NULL,
        "krampus_claimed_at" timestamptz NULL,
        "krampus_notice_at"  timestamptz NULL,
        "gone_at"            timestamptz NULL,
        "updated_at"         timestamptz NOT NULL DEFAULT now()
      );
    `);
  }
}
