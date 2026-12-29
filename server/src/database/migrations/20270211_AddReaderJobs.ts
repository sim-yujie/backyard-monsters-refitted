import { Migration } from "@mikro-orm/migrations";

/**
 * The Discord bot's two jobs for the owner (29 Dec 2026, `services/discordBot/`,
 * docs/design/discord-bot.md): critical tickets, and a record of which
 * suggestions were built.
 *
 * - `bym.discord_ticket.player_userid`: whose ticket it is in the game, when
 *   that is certain. `finding`: the lead's facts and proposed fix. Both go
 *   with the row; account deletion clears them.
 * - `bym.discord_ticket_critical`: a ticket marked critical and what became of
 *   it. A table of its own, without a link to the ticket's row, because
 *   deleting a ticket on Discord must not unblock a release.
 * - `bym.discord_suggestion.marked_done`: the post has a tag like "Done".
 *   `went_quiet`: Discord closed the post because nobody wrote, not a person.
 * - `bym.discord_idea_record`: one row per idea, kept when its posts are
 *   deleted. No player's name or id.
 *
 * Additive only. Needs nothing newer than 20270205_CreateDiscordBot.
 */
export class Migration20270211_AddReaderJobs extends Migration {
  async up(): Promise<void> {
    this.addSql(`ALTER TABLE "bym"."discord_ticket" ADD COLUMN IF NOT EXISTS "player_userid" integer NULL;`);
    this.addSql(`ALTER TABLE "bym"."discord_ticket" ADD COLUMN IF NOT EXISTS "finding" text NOT NULL DEFAULT '';`);
    this.addSql(`ALTER TABLE "bym"."discord_ticket" ADD COLUMN IF NOT EXISTS "finding_at" timestamptz NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "discord_ticket_player" ON "bym"."discord_ticket" ("player_userid") WHERE "player_userid" IS NOT NULL;`);

    this.addSql(`
      CREATE TABLE IF NOT EXISTS "bym"."discord_ticket_critical" (
        "channel_id"    text        PRIMARY KEY,
        "state"         text        NOT NULL DEFAULT 'open' CHECK ("state" IN ('open', 'solved', 'not_critical')),
        "reason"        text        NULL CHECK ("reason" IN ('lost_progress', 'cannot_play', 'cheat_bug', 'many_players')),
        "title"         text        NOT NULL DEFAULT '',
        "note"          text        NOT NULL DEFAULT '',
        "marked_by"     text        NOT NULL CHECK ("marked_by" IN ('bot', 'lead')),
        "marked_at"     timestamptz NOT NULL,
        "set_at"        timestamptz NULL,
        "told_at"       timestamptz NULL,
        "bug_report_id" bigint      NULL REFERENCES "bym"."bug_report" ("id") ON DELETE SET NULL
      );
    `);
    this.addSql(`CREATE INDEX IF NOT EXISTS "discord_ticket_critical_open" ON "bym"."discord_ticket_critical" ("marked_at") WHERE "state" = 'open';`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "discord_ticket_critical_report" ON "bym"."discord_ticket_critical" ("bug_report_id") WHERE "bug_report_id" IS NOT NULL;`);

    this.addSql(`ALTER TABLE "bym"."discord_suggestion" ADD COLUMN IF NOT EXISTS "marked_done" boolean NOT NULL DEFAULT false;`);
    this.addSql(`ALTER TABLE "bym"."discord_suggestion" ADD COLUMN IF NOT EXISTS "went_quiet" boolean NOT NULL DEFAULT false;`);

    this.addSql(`
      CREATE TABLE IF NOT EXISTS "bym"."discord_idea_record" (
        "id"              bigserial   PRIMARY KEY,
        "group_id"        bigint      NULL UNIQUE REFERENCES "bym"."discord_suggestion_group" ("id") ON DELETE SET NULL,
        "idea"            text        NOT NULL,
        "first_posted_at" timestamptz NOT NULL,
        "players"         integer     NOT NULL DEFAULT 1,
        "reactions"       integer     NOT NULL DEFAULT 0,
        "outcome"         text        NOT NULL CHECK ("outcome" IN ('open', 'built', 'already_there', 'not_doing', 'unclear')),
        "why"             text        NOT NULL DEFAULT '' CHECK ("why" IN ('', 'closed', 'quiet', 'no_version')),
        "version"         text        NULL,
        "built_at"        timestamptz NULL,
        "note"            text        NOT NULL DEFAULT '',
        "settled_by"      text        NOT NULL DEFAULT 'bot' CHECK ("settled_by" IN ('bot', 'kept', 'lead')),
        "changed_at"      timestamptz NOT NULL DEFAULT now(),
        CHECK ("outcome" <> 'built' OR "built_at" IS NOT NULL)
      );
    `);
  }

  async down(): Promise<void> {
    this.addSql(`DROP TABLE IF EXISTS "bym"."discord_idea_record";`);
    this.addSql(`DROP TABLE IF EXISTS "bym"."discord_ticket_critical";`);
    this.addSql(`ALTER TABLE "bym"."discord_suggestion" DROP COLUMN IF EXISTS "went_quiet";`);
    this.addSql(`ALTER TABLE "bym"."discord_suggestion" DROP COLUMN IF EXISTS "marked_done";`);
    for (const column of ["finding_at", "finding", "player_userid"]) this.addSql(`ALTER TABLE "bym"."discord_ticket" DROP COLUMN IF EXISTS "${column}";`);
  }
}
