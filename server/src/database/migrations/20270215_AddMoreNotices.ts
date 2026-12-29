import { Migration } from "@mikro-orm/migrations";

/**
 * The last part of the owner's new dashboard (30 Dec 2026, everything under
 * More, docs/design/new-dashboard.md):
 *
 * - notices on `bym_desk` for what those pages show, as
 *   `20270212_AddDashboardNotices` does for the cases. None of these tables is
 *   busy: each is written by the owner's own presses, a moderator, or a job
 *   that runs a few times a day.
 * - an index by time on the records "Everything done" reads page by page, so
 *   it never reads a whole table.
 */
const TABLES: readonly (readonly [table: string, topic: string])[] = [
  ["announcement", "announcements"],
  ["event_schedule", "events"],
  ["game_setting", "settings"],
  ["service_account", "service"],
  ["service_account_log", "service"],
  ["chat_watch_word", "words"],
  ["chat_moderator", "moderators"],
  ["player_watch", "watches"],
  ["suspicious_scan", "scans"],
  ["bot_ban", "bans"],
  ["alliance_report", "alliances"],
  ["alliance_admin_action", "alliances"],
];

const BY_TIME: readonly (readonly [table: string, column: string])[] = [
  ["moderation_action", "created_at"],
  ["player_repair", "repaired_at"],
  ["bug_report_change", "changed_at"],
  ["service_account_log", "at"],
  ["event_schedule_log", "at"],
  ["alliance_admin_action", "created_at"],
];

const name = (table: string, when: string): string => `"${table}_desk_notice_${when}"`;

export class Migration20270215_AddMoreNotices extends Migration {
  async up(): Promise<void> {
    for (const [table, topic] of TABLES) {
      for (const when of ["rows", "update"]) this.addSql(`DROP TRIGGER IF EXISTS ${name(table, when)} ON "bym"."${table}";`);
      const run = `FOR EACH ROW %s EXECUTE FUNCTION "bym"."desk_notice"('${topic}');`;
      this.addSql(`CREATE TRIGGER ${name(table, "rows")} AFTER INSERT OR DELETE ON "bym"."${table}" ${run.replace("%s", "")}`);
      this.addSql(
        `CREATE TRIGGER ${name(table, "update")} AFTER UPDATE ON "bym"."${table}" ${run.replace("%s", "WHEN (OLD.* IS DISTINCT FROM NEW.*)")}`
      );
    }
    for (const [table, column] of BY_TIME) {
      this.addSql(`CREATE INDEX IF NOT EXISTS "${table}_by_time" ON "bym"."${table}" ("${column}", "id");`);
    }
  }

  async down(): Promise<void> {
    for (const [table] of TABLES) {
      for (const when of ["rows", "update"]) this.addSql(`DROP TRIGGER IF EXISTS ${name(table, when)} ON "bym"."${table}";`);
    }
    for (const [table] of BY_TIME) this.addSql(`DROP INDEX IF EXISTS "bym"."${table}_by_time";`);
  }
}
