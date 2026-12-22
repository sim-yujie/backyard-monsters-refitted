import { Migration } from "@mikro-orm/migrations";

/**
 * The service account (owner, 22 Dec 2026, `services/serviceAccount/`,
 * docs/design/service-account.md): the 3-hourly bug report check and the
 * limited key.
 *
 * - `bym.service_account`: one row, the owner's switch (off, suggest, on),
 *   when it was first switched on (older reports are never touched), when the
 *   check last ran, and the maintenance the account itself turned on.
 * - `bym.service_triage`: one row per report the check has taken, so each is
 *   handled once. Goes with the report (and so with the player's account).
 * - `bym.service_reply`: which standard reply each report's player was sent;
 *   the primary key makes a second copy impossible.
 * - `bym.service_usage`: every Claude API call, its cost reserved before the
 *   call. No report contents, kept when the report goes, or the month's
 *   total would drop.
 * - `bym.service_account_log`: everything the account did, for the dashboard.
 *
 * Additive only: five new tables, starting switched off.
 */
export class Migration20270115_CreateServiceAccount extends Migration {
  async up(): Promise<void> {
    this.addSql(`
      CREATE TABLE IF NOT EXISTS "bym"."service_account" (
        "id"                     boolean     PRIMARY KEY DEFAULT true CHECK ("id"),
        "mode"                   text        NOT NULL DEFAULT 'off' CHECK ("mode" IN ('off', 'suggest', 'on')),
        "mode_changed_at"        timestamptz NULL,
        "first_on_at"            timestamptz NULL,
        "last_run_at"            timestamptz NULL,
        "last_run_result"        text        NOT NULL DEFAULT '',
        "key_last_used_at"       timestamptz NULL,
        "maintenance_started_at" bigint      NULL
      );
    `);
    this.addSql(`INSERT INTO "bym"."service_account" ("id") VALUES (true) ON CONFLICT DO NOTHING;`);

    this.addSql(`
      CREATE TABLE IF NOT EXISTS "bym"."service_triage" (
        "bug_report_id" bigint      PRIMARY KEY REFERENCES "bym"."bug_report" ("id") ON DELETE CASCADE,
        "state"         text        NOT NULL DEFAULT 'pending'
                                    CHECK ("state" IN ('pending', 'suggested', 'applied', 'flagged', 'skipped')),
        "attempts"      integer     NOT NULL DEFAULT 1,
        "claimed_until" timestamptz NOT NULL,
        "category"      text        NULL,
        "status"        text        NULL,
        "template"      text        NULL,
        "reason"        text        NOT NULL DEFAULT '',
        "note"          text        NOT NULL DEFAULT '',
        "decided_at"    timestamptz NULL
      );
    `);
    this.addSql(`CREATE INDEX IF NOT EXISTS "service_triage_state" ON "bym"."service_triage" ("state", "decided_at");`);

    this.addSql(`
      CREATE TABLE IF NOT EXISTS "bym"."service_reply" (
        "bug_report_id" bigint      NOT NULL REFERENCES "bym"."bug_report" ("id") ON DELETE CASCADE,
        "template"      text        NOT NULL,
        "sent_at"       timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY ("bug_report_id", "template")
      );
    `);

    this.addSql(`
      CREATE TABLE IF NOT EXISTS "bym"."service_usage" (
        "id"              bigserial   PRIMARY KEY,
        "at"              timestamptz NOT NULL DEFAULT now(),
        "month"           text        NOT NULL,
        "bug_report_id"   bigint      NULL REFERENCES "bym"."bug_report" ("id") ON DELETE SET NULL,
        "reserved_micros" bigint      NOT NULL CHECK ("reserved_micros" >= 0),
        "actual_micros"   bigint      NULL,
        "input_tokens"    integer     NULL,
        "output_tokens"   integer     NULL,
        "outcome"         text        NOT NULL DEFAULT 'started'
      );
    `);
    this.addSql(`CREATE INDEX IF NOT EXISTS "service_usage_month" ON "bym"."service_usage" ("month");`);

    this.addSql(`
      CREATE TABLE IF NOT EXISTS "bym"."service_account_log" (
        "id"            bigserial   PRIMARY KEY,
        "at"            timestamptz NOT NULL DEFAULT now(),
        "actor"         text        NOT NULL CHECK ("actor" IN ('check', 'key', 'owner')),
        "action"        text        NOT NULL,
        "bug_report_id" bigint      NULL REFERENCES "bym"."bug_report" ("id") ON DELETE SET NULL,
        "summary"       text        NOT NULL
      );
    `);
  }

  async down(): Promise<void> {
    for (const table of ["service_account_log", "service_usage", "service_reply", "service_triage", "service_account"]) {
      this.addSql(`DROP TABLE IF EXISTS "bym"."${table}";`);
    }
  }
}
