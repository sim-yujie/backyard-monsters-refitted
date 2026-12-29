import { Migration } from "@mikro-orm/migrations";

/**
 * What the owner repaired for one player from the dashboard (29 Dec 2026,
 * `services/repairs/`, docs/design/new-dashboard.md "Repairs"): one row per
 * repair, written in the same transaction as the repair itself.
 *
 * `request_id` makes one press do its work once. `changes` is what the owner
 * was shown and confirmed, `[{label, before, after}]`; an email is only ever
 * in it masked. `given` holds the amounts, for the limits per day. The rows
 * go with the account (`services/privacy/deleteAccount.ts`).
 *
 * Additive only. Uses `bym.desk_notice()` from 20270212_AddDashboardNotices.
 */
export class Migration20270213_CreatePlayerRepairs extends Migration {
  async up(): Promise<void> {
    this.addSql(`
      CREATE TABLE IF NOT EXISTS "bym"."player_repair" (
        "id"            bigserial   PRIMARY KEY,
        "request_id"    text        NOT NULL UNIQUE,
        "userid"        integer     NOT NULL,
        "username"      text        NOT NULL,
        "kind"          text        NOT NULL,
        "yard"          text        NULL,
        "title"         text        NOT NULL,
        "reason"        text        NOT NULL,
        "message"       text        NULL,
        "changes"       jsonb       NOT NULL DEFAULT '[]',
        "given"         jsonb       NOT NULL DEFAULT '{}',
        "bug_report_id" bigint      NULL REFERENCES "bym"."bug_report" ("id") ON DELETE SET NULL,
        "ticket_id"     text        NULL,
        "delivery"      text        NULL CHECK ("delivery" IN ('waiting', 'sent', 'failed')),
        "repaired_by"   integer     NULL,
        "repaired_at"   timestamptz NOT NULL
      );
    `);
    this.addSql(`CREATE INDEX IF NOT EXISTS "player_repair_userid" ON "bym"."player_repair" ("userid", "repaired_at");`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "player_repair_bug_report" ON "bym"."player_repair" ("bug_report_id") WHERE "bug_report_id" IS NOT NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "player_repair_ticket" ON "bym"."player_repair" ("ticket_id") WHERE "ticket_id" IS NOT NULL;`);
    this.addSql(`DROP TRIGGER IF EXISTS "player_repair_desk_notice_rows" ON "bym"."player_repair";`);
    this.addSql(
      `CREATE TRIGGER "player_repair_desk_notice_rows" AFTER INSERT OR UPDATE OR DELETE ON "bym"."player_repair" FOR EACH ROW EXECUTE FUNCTION "bym"."desk_notice"('repairs');`
    );
  }

  async down(): Promise<void> {
    this.addSql(`DROP TABLE IF EXISTS "bym"."player_repair";`);
  }
}
