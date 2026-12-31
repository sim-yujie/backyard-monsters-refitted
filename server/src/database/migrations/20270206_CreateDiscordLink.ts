import { Migration } from "@mikro-orm/migrations";

/**
 * "Connect Discord" (owner, 27 Dec 2026, `services/discordLink/store.ts`).
 *
 * - `bym.discord_link_reward`: one row per 100 Shiny paid, once per game
 *   account and once per Discord account, ever. The Discord id is kept only
 *   as a keyed scramble. `userid` is emptied when the account is deleted;
 *   the row stays, so a new game account cannot be paid for the same Discord.
 * - a unique index: a Discord account is on one game account at a time.
 *
 * Additive only.
 */
export class Migration20270206_CreateDiscordLink extends Migration {
  async up(): Promise<void> {
    this.addSql(`
      CREATE TABLE IF NOT EXISTS "bym"."discord_link_reward" (
        "discord_hash" text        PRIMARY KEY,
        "userid"       integer     NULL UNIQUE,
        "amount"       integer     NOT NULL CHECK ("amount" > 0),
        "paid_at"      timestamptz NOT NULL DEFAULT now()
      );
    `);
    this.addSql(`
      CREATE UNIQUE INDEX IF NOT EXISTS "user_discord_id_verified_unique"
        ON "bym"."user" ("discord_id") WHERE "discord_verified" AND "discord_id" IS NOT NULL;
    `);
  }

  async down(): Promise<void> {
    this.addSql(`DROP INDEX IF EXISTS "bym"."user_discord_id_verified_unique";`);
    this.addSql(`DROP TABLE IF EXISTS "bym"."discord_link_reward";`);
  }
}
