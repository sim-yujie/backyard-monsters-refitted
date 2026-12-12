import { Migration } from "@mikro-orm/migrations";

/**
 * Player watch and the mouse signal (owner's bot-check grilling, 12 Dec
 * 2026, decisions 2, 8 and 12; `services/watch/`). Written by raw SQL; no
 * entity.
 *
 * - `player_watch`: one row per watch the owner started on a player from the
 *   dashboard, until Stop (`stopped_at`). At most one running per player.
 *   A stopped watch and its feed are kept 14 days, then deleted by the
 *   Suspicious play scan's daily clean-up (`watchStore.ts`, `WATCH_KEEP_DAYS`).
 * - `player_watch_event`: the watch's feed, one row per real action of the
 *   player (and each attack on their main yard): when, the route, the
 *   device kind, keyed hashes of the device and network (stable for the
 *   watch, never an address or agent), and on a PC whether the mouse moved
 *   before the click.
 * - `play_mouse`: per account and UTC day, the real actions that came from a
 *   mouse click, those of them with no mouse movement just before, and those
 *   from a touch. Added to every minute from the server's memory, like
 *   `play_day`; kept 14 days.
 *
 * Rows of a deleted account go with it (ON DELETE CASCADE). Additive only.
 */
export class Migration20261222_CreatePlayerWatch extends Migration {
  async up(): Promise<void> {
    this.addSql(`
      CREATE TABLE IF NOT EXISTS "bym"."player_watch" (
        "id"         serial      PRIMARY KEY,
        "userid"     integer     NOT NULL REFERENCES "bym"."user" ("userid") ON DELETE CASCADE,
        "started_by" integer     NOT NULL,
        "started_at" timestamptz NOT NULL DEFAULT now(),
        "stopped_at" timestamptz NULL,
        "stopped_by" integer     NULL
      );
    `);
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "player_watch_running" ON "bym"."player_watch" ("userid") WHERE "stopped_at" IS NULL;`,
    );
    this.addSql(`CREATE INDEX IF NOT EXISTS "player_watch_stopped_at" ON "bym"."player_watch" ("stopped_at");`);
    this.addSql(`
      CREATE TABLE IF NOT EXISTS "bym"."player_watch_event" (
        "id"       bigserial   PRIMARY KEY,
        "watch_id" integer     NOT NULL REFERENCES "bym"."player_watch" ("id") ON DELETE CASCADE,
        "at_ms"    bigint      NOT NULL,
        "kind"     varchar(12) NOT NULL,
        "route"    varchar(120) NOT NULL DEFAULT '',
        "detail"   varchar(120) NOT NULL DEFAULT '',
        "device"   varchar(8)  NOT NULL DEFAULT '',
        "dev"      varchar(16) NOT NULL DEFAULT '',
        "net"      varchar(16) NOT NULL DEFAULT '',
        "input"    varchar(2)  NOT NULL DEFAULT ''
      );
    `);
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "player_watch_event_watch_at" ON "bym"."player_watch_event" ("watch_id", "at_ms");`,
    );
    this.addSql(`
      CREATE TABLE IF NOT EXISTS "bym"."play_mouse" (
        "day"    date    NOT NULL,
        "userid" integer NOT NULL REFERENCES "bym"."user" ("userid") ON DELETE CASCADE,
        "clicks" integer NOT NULL DEFAULT 0,
        "still"  integer NOT NULL DEFAULT 0,
        "taps"   integer NOT NULL DEFAULT 0,
        PRIMARY KEY ("day", "userid")
      );
    `);
    this.addSql(`CREATE INDEX IF NOT EXISTS "play_mouse_userid" ON "bym"."play_mouse" ("userid");`);
  }
}
