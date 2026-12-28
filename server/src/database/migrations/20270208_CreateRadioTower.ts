import { Migration } from "@mikro-orm/migrations";

/**
 * The Radio Tower's alerts on Discord (`services/radio/`,
 * docs/design/radio-tower.md).
 *
 * `radio_tower`: one row per player who set one up. Their choices (`is_on`,
 * `kinds`, `daily`, `quiet_*` in minutes of their own day, `tz`), the Discord
 * account and private chat its test message reached (`discord_id`,
 * `channel_id`, `tested`), why it is paused (`paused`), today's messages
 * (`day`, `day_count`) and the last one with an attack (`attack_sent_at`).
 * `told_to`: what ended up to this second was told or seen; `look_at`: when
 * their yards are looked at next, null for never.
 *
 * `radio_alert`: what waits to be told, due at `due_at`.
 * `radio_message`: what is on its way to Discord. No foreign key on either: an
 * attack's landing writes the first, and a key would lock the player's row.
 *
 * Every time is Unix seconds. Additive.
 */
export class Migration20270208_CreateRadioTower extends Migration {
  async up(): Promise<void> {
    this.addSql(`
      CREATE TABLE IF NOT EXISTS "bym"."radio_tower" (
        "userid"         integer     PRIMARY KEY REFERENCES "bym"."user" ("userid") ON DELETE CASCADE,
        "is_on"          boolean     NOT NULL DEFAULT false,
        "kinds"          text[]      NOT NULL,
        "daily"          smallint    NOT NULL DEFAULT 10,
        "quiet_on"       boolean     NOT NULL DEFAULT false,
        "quiet_from"     smallint    NOT NULL DEFAULT 1380 CHECK ("quiet_from" BETWEEN 0 AND 1439),
        "quiet_to"       smallint    NOT NULL DEFAULT 480 CHECK ("quiet_to" BETWEEN 0 AND 1439),
        "tz"             text        NOT NULL DEFAULT 'UTC',
        "discord_id"     text        NULL,
        "channel_id"     text        NULL,
        "tested"         boolean     NOT NULL DEFAULT false,
        "test_failed"    boolean     NOT NULL DEFAULT false,
        "paused"         text        NULL CHECK ("paused" IN ('blocked', 'left')),
        "day"            text        NULL,
        "day_count"      smallint    NOT NULL DEFAULT 0,
        "attack_sent_at" bigint      NULL,
        "told_to"        bigint      NOT NULL DEFAULT 0,
        "look_at"        bigint      NULL
      );
    `);
    this.addSql(`CREATE INDEX IF NOT EXISTS "radio_tower_look_at" ON "bym"."radio_tower" ("look_at") WHERE "look_at" IS NOT NULL;`);
    this.addSql(`
      CREATE TABLE IF NOT EXISTS "bym"."radio_alert" (
        "id"     bigserial PRIMARY KEY,
        "userid" integer   NOT NULL,
        "kind"   text      NOT NULL,
        "at"     bigint    NOT NULL,
        "due_at" bigint    NOT NULL,
        "detail" jsonb     NOT NULL
      );
    `);
    this.addSql(`CREATE INDEX IF NOT EXISTS "radio_alert_userid" ON "bym"."radio_alert" ("userid");`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "radio_alert_due_at" ON "bym"."radio_alert" ("due_at");`);
    this.addSql(`
      CREATE TABLE IF NOT EXISTS "bym"."radio_message" (
        "id"          bigserial PRIMARY KEY,
        "userid"      integer   NOT NULL,
        "test"        boolean   NOT NULL DEFAULT false,
        "urgent"      boolean   NOT NULL DEFAULT false,
        "content"     text      NOT NULL,
        "expires_at"  bigint    NOT NULL,
        "next_try_at" bigint    NOT NULL,
        "tries"       smallint  NOT NULL DEFAULT 0,
        "unsure_at"   bigint    NULL
      );
    `);
    this.addSql(`CREATE INDEX IF NOT EXISTS "radio_message_next_try_at" ON "bym"."radio_message" ("next_try_at");`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "radio_message_userid" ON "bym"."radio_message" ("userid");`);
  }
}
