import { Migration } from "@mikro-orm/migrations";

/**
 * The bot ban wave (patch 11.5, owner 13 Dec 2026; `services/suspicious/banWave.ts`).
 * Written by raw SQL; no entity. Additive only.
 *
 * - `play_mouse` gains three day counts (`services/watch/mouseCounts.ts`,
 *   `noNote.ts`): `unsigned`, real actions that reached the server with no
 *   note from the game page (not sent by an 11.5 page); `oldpage`, the same
 *   from a tab that is probably from before 11.5 (never used); `nopress`,
 *   real actions the game sent with no fresh press (keys, timers). Integer
 *   columns with a constant default, which Postgres adds without rewriting the
 *   table. A partial index on the days with 20+ `unsigned` keeps the
 *   candidate list's read small. Rows with 20+ `unsigned` are kept 30 days,
 *   the rest 14 as before.
 * - `bot_ban`: one row per player banned in a wave: when (`wave_at`, the same
 *   for the whole wave), by whom, the moderation log row of the ban, and the
 *   evidence shown when it was pressed. Lifting it from the dashboard sets
 *   `lifted_at`/`lifted_by`. Kept for good, as the moderation log is; a
 *   deleted account's rows go with it.
 */
export class Migration20261224_AddBanWave extends Migration {
  async up(): Promise<void> {
    this.addSql(`ALTER TABLE "bym"."play_mouse" ADD COLUMN IF NOT EXISTS "unsigned" integer NOT NULL DEFAULT 0;`);
    this.addSql(`ALTER TABLE "bym"."play_mouse" ADD COLUMN IF NOT EXISTS "oldpage" integer NOT NULL DEFAULT 0;`);
    this.addSql(`ALTER TABLE "bym"."play_mouse" ADD COLUMN IF NOT EXISTS "nopress" integer NOT NULL DEFAULT 0;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "play_mouse_no_note" ON "bym"."play_mouse" ("day") WHERE "unsigned" >= 20;`);
    this.addSql(`
      CREATE TABLE IF NOT EXISTS "bym"."bot_ban" (
        "id"        serial      PRIMARY KEY,
        "userid"    integer     NOT NULL REFERENCES "bym"."user" ("userid") ON DELETE CASCADE,
        "wave_at"   timestamptz NOT NULL,
        "banned_by" integer     NOT NULL,
        "action_id" integer     NULL,
        "evidence"  jsonb       NOT NULL,
        "lifted_at" timestamptz NULL,
        "lifted_by" integer     NULL
      );
    `);
    this.addSql(`CREATE INDEX IF NOT EXISTS "bot_ban_wave_at" ON "bym"."bot_ban" ("wave_at");`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "bot_ban_userid" ON "bym"."bot_ban" ("userid");`);
  }
}
