import { Migration } from "@mikro-orm/migrations";

/**
 * The Radio Tower's alerts on Discord (`services/radio/`,
 * docs/design/radio-tower.md).
 *
 * `radio_tower`: one row per player who set one up. Their choices (`is_on`,
 * `kinds`, `daily`, `quiet_*` in minutes of their own day, `tz`), the Discord
 * account and private chat its test message reached (`discord_id`,
 * `channel_id`, `tested`), the last hour's test messages (`test_times`), why it
 * is paused (`paused`), the messages of the day that ends at `day_ends_at`
 * (`day_count`) and when the last one with an attack left (`attack_sent_at`).
 * `seen_at`: the last sign of their game that was stored; news from before it is
 * none. `told_to`: what ended up to this second was told or seen. `look_at`:
 * when their yards are looked at next, null for never, and never before
 * `scan_at`.
 *
 * `due_at`: when something is to be done for them next, null for nothing;
 * `rank` says what comes first: 0 an attack waits, 1 a chat must be opened
 * first (a test message), 2 the rest. A message on its way to Discord is made of what waits, and is only
 * these: `try_id`, its nonce, larger than the id of every alert in it; `tries`;
 * `unsure_at`, the first try that may have arrived. `test_until`: a test
 * message is asked for, worth sending until then.
 *
 * `radio_alert`: what waits to be told; gone at `expires_at`, which never moves.
 * `radio_noted`: the attack notices (`message.id`) already turned into alerts,
 * for a few hours, so a restart can look for missed ones.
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
        "test_times"     bigint[]    NOT NULL DEFAULT '{}',
        "day_ends_at"    bigint      NOT NULL DEFAULT 0,
        "day_count"      smallint    NOT NULL DEFAULT 0,
        "attack_sent_at" bigint      NULL,
        "told_to"        bigint      NOT NULL DEFAULT 0,
        "seen_at"        bigint      NOT NULL DEFAULT 0,
        "look_at"        bigint      NULL,
        "scan_at"        bigint      NOT NULL DEFAULT 0,
        "due_at"         bigint      NULL,
        "rank"           smallint    NOT NULL DEFAULT 2,
        "try_id"         bigint      NULL,
        "tries"          smallint    NOT NULL DEFAULT 0,
        "unsure_at"      bigint      NULL,
        "test_until"     bigint      NULL
      );
    `);
    this.addSql(`CREATE INDEX IF NOT EXISTS "radio_tower_look_at" ON "bym"."radio_tower" ("look_at") WHERE "look_at" IS NOT NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "radio_tower_due_at" ON "bym"."radio_tower" ("rank", "due_at") WHERE "due_at" IS NOT NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "radio_tower_test_until" ON "bym"."radio_tower" ("test_until") WHERE "test_until" IS NOT NULL;`);
    this.addSql(`
      CREATE TABLE IF NOT EXISTS "bym"."radio_alert" (
        "id"         bigserial PRIMARY KEY,
        "userid"     integer   NOT NULL,
        "kind"       text      NOT NULL,
        "at"         bigint    NOT NULL,
        "due_at"     bigint    NOT NULL,
        "expires_at" bigint    NOT NULL,
        "detail"     jsonb     NOT NULL
      );
    `);
    this.addSql(`CREATE INDEX IF NOT EXISTS "radio_alert_userid" ON "bym"."radio_alert" ("userid", "kind");`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "radio_alert_expires_at" ON "bym"."radio_alert" ("expires_at");`);
    this.addSql(`CREATE TABLE IF NOT EXISTS "bym"."radio_noted" ("id" text PRIMARY KEY, "at" bigint NOT NULL);`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "radio_noted_at" ON "bym"."radio_noted" ("at");`);
  }
}
