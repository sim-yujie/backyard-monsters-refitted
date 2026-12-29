import { Migration } from "@mikro-orm/migrations";

/**
 * The database tells the owner's dashboard when something it shows changed
 * (29 Dec 2026, `services/desk/`, docs/design/new-dashboard.md), as it already
 * does for Map Room 2 sight (`20261226_AddSightNotices`).
 *
 * About sixty places write to these tables: the game, the dashboard, the
 * service account, the Discord bot, clean-ups and hand-run SQL. A trigger on
 * the table catches them all, and only once the write is committed.
 *
 * A notice on `bym_desk` is one word, the part of the dashboard to read again
 * (`reports`, `tickets`, `suggestions`, `chat`, `photos`, `moderation`,
 * `shiny`): no id, no name, no text. Postgres sends the same word once per
 * transaction however many rows changed. With no dashboard open nobody
 * listens and the notice goes nowhere.
 *
 * Only what the dashboard shows counts: a ticket marked as seen by reading it
 * sends nothing, or reading would cause the next read. `bym.message` is the
 * one busy table: its triggers compare the two account numbers and nothing
 * else unless the mail is to or from the game team (-1).
 */
const WHOLE_ROWS: readonly (readonly [table: string, topic: string])[] = [
  ["bug_report_change", "reports"],
  ["discord_suggestion", "suggestions"],
  ["discord_suggestion_group", "suggestions"],
  ["discord_idea_record", "suggestions"],
  ["chat_case", "chat"],
  ["chat_flag", "chat"],
  ["chat_report", "chat"],
  ["photo_report", "photos"],
  ["moderation_action", "moderation"],
  ["shiny_award", "shiny"],
];

/** Tables where only some columns count, or a comparison of all of them would read pictures. */
const SOME_COLUMNS: readonly (readonly [table: string, topic: string, columns: readonly string[]])[] = [
  ["bug_report", "reports", ["message", "status", "owner_notes", "mail_thread_id"]],
  [
    "discord_ticket",
    "tickets",
    ["kind", "title", "summary", "pictures", "sure", "failed", "opened_at", "changed_at", "closed_at", "due_at", "bug_report_id", "player_userid", "finding"],
  ],
  ["discord_ticket_critical", "tickets", ["state", "reason", "title", "note", "bug_report_id"]],
  ["discord_bot", "tickets", ["on"]],
];

const name = (table: string, when: string): string => `"${table}_desk_notice_${when}"`;

export class Migration20270212_AddDashboardNotices extends Migration {
  async up(): Promise<void> {
    this.addSql(`
      CREATE OR REPLACE FUNCTION "bym"."desk_notice"()
      RETURNS trigger
      LANGUAGE plpgsql
      AS $fn$
      BEGIN
        PERFORM pg_notify('bym_desk', TG_ARGV[0]);
        RETURN NULL;
      END;
      $fn$;
    `);
    const trigger = (table: string, when: string, event: string, topic: string, condition = ""): void => {
      this.addSql(`DROP TRIGGER IF EXISTS ${name(table, when)} ON "bym"."${table}";`);
      this.addSql(
        `CREATE TRIGGER ${name(table, when)} AFTER ${event} ON "bym"."${table}" FOR EACH ROW ${condition} EXECUTE FUNCTION "bym"."desk_notice"('${topic}');`
      );
    };
    for (const [table, topic] of WHOLE_ROWS) {
      trigger(table, "rows", "INSERT OR DELETE", topic);
      trigger(table, "update", "UPDATE", topic, "WHEN (OLD.* IS DISTINCT FROM NEW.*)");
    }
    for (const [table, topic, columns] of SOME_COLUMNS) {
      trigger(table, "rows", "INSERT OR DELETE", topic);
      const row = (side: string): string => `(${columns.map((column) => `${side}."${column}"`).join(", ")})`;
      trigger(table, "update", "UPDATE", topic, `WHEN (${row("OLD")} IS DISTINCT FROM ${row("NEW")})`);
    }
    // Mail to or from the game team: a player's answer, a reply, and an answer read on another device.
    trigger("message", "insert", "INSERT", "reports", `WHEN (NEW."targetid" = -1 OR NEW."userid" = -1)`);
    trigger("message", "update", `UPDATE OF "target_unread"`, "reports", `WHEN (NEW."targetid" = -1 AND OLD."target_unread" IS DISTINCT FROM NEW."target_unread")`);
  }

  async down(): Promise<void> {
    for (const [table] of [...WHOLE_ROWS, ...SOME_COLUMNS]) {
      for (const when of ["rows", "update"]) this.addSql(`DROP TRIGGER IF EXISTS ${name(table, when)} ON "bym"."${table}";`);
    }
    for (const when of ["insert", "update"]) this.addSql(`DROP TRIGGER IF EXISTS ${name("message", when)} ON "bym"."message";`);
    this.addSql(`DROP FUNCTION IF EXISTS "bym"."desk_notice"();`);
  }
}
