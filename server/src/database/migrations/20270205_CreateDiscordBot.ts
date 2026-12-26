import { Migration } from "@mikro-orm/migrations";

/**
 * The Discord bot (owner, 26 Dec 2026, `services/discordBot/`,
 * docs/design/discord-bot.md).
 *
 * - `bym.bug_report.source`: `game`, or `discord` for a bug found in a
 *   Discord ticket. Those have no player and get no mail.
 * - `bym.service_usage.used_for`: which part made a Claude call. The month's
 *   limit counts both together.
 * - `bym.discord_bot`: one row, the owner's switch (starts off) and what the
 *   bot must remember over a restart.
 * - `bym.discord_suggestion_group`, `bym.discord_suggestion`: one line per
 *   idea, one row per post in #suggestions. The player's words are not kept,
 *   only the title, Claude's one line and the author's Discord id (to count
 *   different players).
 * - `bym.discord_ticket`: one row per ticket, Claude's short summary only.
 *
 * Additive only.
 */
export class Migration20270205_CreateDiscordBot extends Migration {
  async up(): Promise<void> {
    this.addSql(`
      ALTER TABLE "bym"."bug_report" ADD COLUMN IF NOT EXISTS "source" text NOT NULL DEFAULT 'game'
        CHECK ("source" IN ('game', 'discord'));
    `);
    this.addSql(`
      ALTER TABLE "bym"."service_usage" ADD COLUMN IF NOT EXISTS "used_for" text NOT NULL DEFAULT 'reports'
        CHECK ("used_for" IN ('reports', 'discord'));
    `);

    this.addSql(`
      CREATE TABLE IF NOT EXISTS "bym"."discord_bot" (
        "id"               boolean     PRIMARY KEY DEFAULT true CHECK ("id"),
        "on"               boolean     NOT NULL DEFAULT false,
        "switched_at"      timestamptz NULL,
        "first_listed_at"  timestamptz NULL,
        "limit_told_month" text        NOT NULL DEFAULT ''
      );
    `);
    this.addSql(`INSERT INTO "bym"."discord_bot" ("id") VALUES (true) ON CONFLICT DO NOTHING;`);

    this.addSql(`
      CREATE TABLE IF NOT EXISTS "bym"."discord_suggestion_group" (
        "id"         bigserial   PRIMARY KEY,
        "title"      text        NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now()
      );
    `);
    this.addSql(`
      CREATE TABLE IF NOT EXISTS "bym"."discord_suggestion" (
        "thread_id"        text        PRIMARY KEY,
        "group_id"         bigint      NULL REFERENCES "bym"."discord_suggestion_group" ("id") ON DELETE SET NULL,
        "keep_apart"       boolean     NOT NULL DEFAULT false,
        "title"            text        NOT NULL,
        "summary"          text        NOT NULL DEFAULT '',
        "author_id"        text        NULL,
        "posted_at"        timestamptz NOT NULL,
        "category"         text        NOT NULL DEFAULT '',
        "status"           text        NULL CHECK ("status" IN ('not_doing', 'already_exists', 'planned', 'under_review')),
        "archived"         boolean     NOT NULL DEFAULT false,
        "reactions"        integer     NOT NULL DEFAULT 0,
        "state"            text        NOT NULL DEFAULT 'waiting' CHECK ("state" IN ('waiting', 'read', 'failed', 'gone')),
        "attempts"         integer     NOT NULL DEFAULT 0,
        "words_hash"       text        NULL,
        "suggested_status" text        NULL CHECK ("suggested_status" IN ('not_doing', 'already_exists', 'planned', 'under_review')),
        "reason"           text        NOT NULL DEFAULT '',
        "version"          text        NULL,
        "read_at"          timestamptz NULL
      );
    `);
    this.addSql(`CREATE INDEX IF NOT EXISTS "discord_suggestion_group_id" ON "bym"."discord_suggestion" ("group_id");`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "discord_suggestion_waiting" ON "bym"."discord_suggestion" ("posted_at") WHERE "state" = 'waiting';`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "discord_suggestion_author" ON "bym"."discord_suggestion" ("author_id") WHERE "author_id" IS NOT NULL;`);

    this.addSql(`
      CREATE TABLE IF NOT EXISTS "bym"."discord_ticket" (
        "channel_id"    text        PRIMARY KEY,
        "opened_at"     timestamptz NOT NULL,
        "closed_at"     timestamptz NULL,
        "due_at"        timestamptz NULL,
        "first_due_at"  timestamptz NULL,
        "attempts"      integer     NOT NULL DEFAULT 0,
        "words_hash"    text        NULL,
        "words_deleted" boolean     NOT NULL DEFAULT false,
        "pictures_read" jsonb       NOT NULL DEFAULT '[]'::jsonb,
        "kind"          text        NULL CHECK ("kind" IN ('bug', 'ban_appeal', 'payment', 'account', 'player_report', 'question', 'other')),
        "title"         text        NOT NULL DEFAULT '',
        "summary"       text        NOT NULL DEFAULT '',
        "pictures"      text        NOT NULL DEFAULT '',
        "sure"          boolean     NOT NULL DEFAULT true,
        "failed"        boolean     NOT NULL DEFAULT false,
        "bug_report_id" bigint      NULL REFERENCES "bym"."bug_report" ("id") ON DELETE SET NULL,
        "changed_at"    timestamptz NULL,
        "seen_at"       timestamptz NULL
      );
    `);
    this.addSql(`CREATE INDEX IF NOT EXISTS "discord_ticket_due" ON "bym"."discord_ticket" ("due_at") WHERE "due_at" IS NOT NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "discord_ticket_bug_report" ON "bym"."discord_ticket" ("bug_report_id") WHERE "bug_report_id" IS NOT NULL;`);
  }

  async down(): Promise<void> {
    for (const table of ["discord_ticket", "discord_suggestion", "discord_suggestion_group", "discord_bot"]) {
      this.addSql(`DROP TABLE IF EXISTS "bym"."${table}";`);
    }
    this.addSql(`DELETE FROM "bym"."bug_report" WHERE "source" = 'discord';`);
    this.addSql(`ALTER TABLE "bym"."service_usage" DROP COLUMN IF EXISTS "used_for";`);
    this.addSql(`ALTER TABLE "bym"."bug_report" DROP COLUMN IF EXISTS "source";`);
  }
}
