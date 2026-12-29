import { Migration } from "@mikro-orm/migrations";

/**
 * What the server and Claude worked out about a player's case, a bug report
 * from the game or a Discord ticket (30 Dec 2026, `services/cases/`,
 * docs/design/new-dashboard.md "Cases that think along").
 *
 * - `bym.desk_case`: one row per case, made when there is something to keep.
 *   `answer`: Claude's checked suggestion. `group_id`: cases about the same
 *   fault share a number. `hand_*`: the case given to the lead for a code
 *   fix, with the facts as they were then, without names.
 *   It goes with its report or ticket, so account deletion and the 180-day
 *   clean-up take it along.
 * - The dashboard is told of a change as of the report's or ticket's own.
 * - Errors by player, for a case's facts and the player page, get an index.
 *
 * Additive only. Needs 20270212_AddDashboardNotices.
 */
export class Migration20270214_CreateDeskCases extends Migration {
  async up(): Promise<void> {
    this.addSql(`CREATE SEQUENCE IF NOT EXISTS "bym"."desk_case_group";`);
    this.addSql(`
      CREATE TABLE IF NOT EXISTS "bym"."desk_case" (
        "case_key"      text        PRIMARY KEY,
        "bug_report_id" bigint      NULL UNIQUE REFERENCES "bym"."bug_report" ("id") ON DELETE CASCADE,
        "ticket_id"     text        NULL UNIQUE REFERENCES "bym"."discord_ticket" ("channel_id") ON DELETE CASCADE,
        "ask_state"     text        NOT NULL DEFAULT 'none' CHECK ("ask_state" IN ('none', 'waiting', 'done', 'failed')),
        "due_at"        timestamptz NULL,
        "claimed_until" timestamptz NULL,
        "attempts"      integer     NOT NULL DEFAULT 0,
        "why"           text        NOT NULL DEFAULT '' CHECK ("why" IN ('', 'limit', 'setup', 'busy', 'unreadable', 'many')),
        "by_owner"      boolean     NOT NULL DEFAULT false,
        "asked_at"      timestamptz NULL,
        "owner_asks"    integer     NOT NULL DEFAULT 0,
        "answer"        jsonb       NULL,
        "group_id"      bigint      NULL,
        "grouped_by"    text        NOT NULL DEFAULT '' CHECK ("grouped_by" IN ('', 'server', 'claude', 'owner')),
        "apart"         boolean     NOT NULL DEFAULT false,
        "hand_state"    text        NULL CHECK ("hand_state" IN ('with', 'back')),
        "handed_at"     timestamptz NULL,
        "hand_note"     text        NOT NULL DEFAULT '',
        "hand_facts"    jsonb       NULL,
        "hand_result"   text        NOT NULL DEFAULT '' CHECK ("hand_result" IN ('', 'fix_ready', 'not_a_fault', 'need_info', 'other')),
        "hand_words"    text        NOT NULL DEFAULT '',
        "back_at"       timestamptz NULL,
        "finding"       text        NOT NULL DEFAULT '',
        "finding_at"    timestamptz NULL,
        CHECK (("bug_report_id" IS NULL) <> ("ticket_id" IS NULL)),
        CHECK (("hand_state" IS NULL) = ("handed_at" IS NULL))
      );
    `);
    this.addSql(`CREATE INDEX IF NOT EXISTS "desk_case_due" ON "bym"."desk_case" ("due_at") WHERE "due_at" IS NOT NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "desk_case_group_id" ON "bym"."desk_case" ("group_id") WHERE "group_id" IS NOT NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "desk_case_handed" ON "bym"."desk_case" ("handed_at") WHERE "hand_state" IS NOT NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "app_error_reporter_userid" ON "bym"."app_error_reporter" ("userid", "last_seen") WHERE "userid" <> 0;`);

    // The owner can mark a case as critical too, and not only a ticket (then the id is "report-12").
    this.addSql(`ALTER TABLE "bym"."discord_ticket_critical" DROP CONSTRAINT IF EXISTS "discord_ticket_critical_marked_by_check";`);
    this.addSql(`ALTER TABLE "bym"."discord_ticket_critical" ADD CONSTRAINT "discord_ticket_critical_marked_by_check" CHECK ("marked_by" IN ('bot', 'lead', 'owner'));`);

    // Only what the page shows: a claim or a try in between says nothing new.
    const shown = ["ask_state", "why", "answer", "group_id", "hand_state", "hand_note", "hand_result", "hand_words", "finding"];
    const row = (side: string): string => `(${shown.map((column) => `${side}."${column}"`).join(", ")})`;
    for (const [topic, column] of [
      ["reports", "bug_report_id"],
      ["tickets", "ticket_id"],
    ] as const) {
      for (const when of ["insert", "update"] as const) {
        const name = `"desk_case_notice_${topic}_${when}"`;
        const changed = when === "update" ? ` AND ${row("OLD")} IS DISTINCT FROM ${row("NEW")}` : "";
        this.addSql(`DROP TRIGGER IF EXISTS ${name} ON "bym"."desk_case";`);
        this.addSql(
          `CREATE TRIGGER ${name} AFTER ${when.toUpperCase()} ON "bym"."desk_case" FOR EACH ROW WHEN (NEW."${column}" IS NOT NULL${changed}) EXECUTE FUNCTION "bym"."desk_notice"('${topic}');`
        );
      }
    }
  }

  async down(): Promise<void> {
    this.addSql(`DELETE FROM "bym"."discord_ticket_critical" WHERE "channel_id" LIKE 'report-%';`);
    this.addSql(`UPDATE "bym"."discord_ticket_critical" SET "marked_by" = 'lead' WHERE "marked_by" = 'owner';`);
    this.addSql(`ALTER TABLE "bym"."discord_ticket_critical" DROP CONSTRAINT IF EXISTS "discord_ticket_critical_marked_by_check";`);
    this.addSql(`ALTER TABLE "bym"."discord_ticket_critical" ADD CONSTRAINT "discord_ticket_critical_marked_by_check" CHECK ("marked_by" IN ('bot', 'lead'));`);
    this.addSql(`DROP INDEX IF EXISTS "bym"."app_error_reporter_userid";`);
    this.addSql(`DROP TABLE IF EXISTS "bym"."desk_case";`);
    this.addSql(`DROP SEQUENCE IF EXISTS "bym"."desk_case_group";`);
  }
}
