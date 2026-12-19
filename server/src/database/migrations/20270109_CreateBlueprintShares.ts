import { Migration } from "@mikro-orm/migrations";

/**
 * Shared Yard Planner blueprints (beta 12, owner 18 Dec 2026,
 * `services/yardplanner/blueprintShares.ts`).
 *
 * - `bym.blueprint_share`: one row per code a player made. A frozen copy of
 *   their planner layout: building types and positions only (never their
 *   building ids or levels), the yard kind it is for, the plot size it was
 *   made on, whether traps were kept, a short word-filtered name. Codes never
 *   expire.
 * - `bym.blueprint_received`: the codes a player pasted, newest first; the
 *   server keeps the last 5 per yard kind, so the list follows the player
 *   between devices. A share that goes (its maker's account is deleted)
 *   takes its received rows with it.
 *
 * Additive only: two new tables. Both go with the account
 * (`services/privacy/deleteAccount.ts` lists them).
 */
export class Migration20270109_CreateBlueprintShares extends Migration {
  async up(): Promise<void> {
    this.addSql(`
      CREATE TABLE IF NOT EXISTS "bym"."blueprint_share" (
        "code"       text        PRIMARY KEY CHECK ("code" ~ '^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{5}$'),
        "userid"     integer     NOT NULL,
        "name"       text        NOT NULL CHECK (length("name") BETWEEN 1 AND 20),
        "yard_kind"  text        NOT NULL CHECK ("yard_kind" IN ('main', 'inferno')),
        "expansion"  smallint    NOT NULL CHECK ("expansion" BETWEEN 0 AND 6),
        "traps"      boolean     NOT NULL,
        "nodes"      jsonb       NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now()
      );
    `);
    this.addSql(`CREATE INDEX IF NOT EXISTS "blueprint_share_userid_idx" ON "bym"."blueprint_share" ("userid");`);
    this.addSql(`
      CREATE TABLE IF NOT EXISTS "bym"."blueprint_received" (
        "userid"   integer     NOT NULL,
        "code"     text        NOT NULL REFERENCES "bym"."blueprint_share" ("code") ON DELETE CASCADE,
        "added_at" timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY ("userid", "code")
      );
    `);
  }

  async down(): Promise<void> {
    this.addSql(`DROP TABLE IF EXISTS "bym"."blueprint_received";`);
    this.addSql(`DROP TABLE IF EXISTS "bym"."blueprint_share";`);
  }
}
