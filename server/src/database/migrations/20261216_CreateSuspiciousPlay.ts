import { Migration } from "@mikro-orm/migrations";

/**
 * The dashboard's Suspicious play tab (sus-tab, owner 1 Dec 2026;
 * `services/suspicious/`): the counters it reads, the daily empire snapshot
 * and the stored scans. Every table is written by raw SQL that sets each
 * column itself; none has an entity.
 *
 * - `play_day`: one row per account per UTC day, the sums the game server
 *   keeps in memory and adds here every minute (`recorder.ts`): requests,
 *   real actions, the script test's work calls and housekeeping polls,
 *   requests from a non-browser agent, server time, the hours with a request
 *   and the hours with a real action (24-bit masks, OR-ed), and the day's
 *   longest even-timing run. Kept 14 days.
 * - `play_link`: one row per account, network and device per UTC day, from
 *   the sign-ins (`login.ts`), with the sign-in times (seconds into the day,
 *   newest 50). `net` and `dev` are keyed hashes that change every day; no
 *   address or agent is kept. Kept 7 days.
 * - `play_signedout`: one row per signed-out client (network + agent hash)
 *   per day, only for clients past a request floor, plus one `(all)` row with
 *   the day's totals. Kept 7 days.
 * - `empire_snapshot`: each ranked player's board score, rank and outposts
 *   at the end of a UTC day, for gains and climbs. Kept 15 days.
 * - `suspicious_scan`: each scan's result as one JSON document. Kept 30 days.
 *
 * Rows of a deleted account go with it (ON DELETE CASCADE), as the account
 * deletion also deletes them by name. Additive only.
 */
export class Migration20261216_CreateSuspiciousPlay extends Migration {
  async up(): Promise<void> {
    this.addSql(`
      CREATE TABLE IF NOT EXISTS "bym"."play_day" (
        "day"          date        NOT NULL,
        "userid"       integer     NOT NULL REFERENCES "bym"."user" ("userid") ON DELETE CASCADE,
        "requests"     integer     NOT NULL DEFAULT 0,
        "actions"      integer     NOT NULL DEFAULT 0,
        "work"         integer     NOT NULL DEFAULT 0,
        "housekeeping" integer     NOT NULL DEFAULT 0,
        "scripted"     integer     NOT NULL DEFAULT 0,
        "busy_ms"      bigint      NOT NULL DEFAULT 0,
        "req_hours"    integer     NOT NULL DEFAULT 0,
        "act_hours"    integer     NOT NULL DEFAULT 0,
        "even_runs"    integer     NOT NULL DEFAULT 0,
        "even_best"    jsonb       NULL,
        PRIMARY KEY ("day", "userid")
      );
    `);
    this.addSql(`CREATE INDEX IF NOT EXISTS "play_day_userid" ON "bym"."play_day" ("userid");`);
    this.addSql(`
      CREATE TABLE IF NOT EXISTS "bym"."play_link" (
        "day"        date        NOT NULL,
        "userid"     integer     NOT NULL REFERENCES "bym"."user" ("userid") ON DELETE CASCADE,
        "net"        varchar(16) NOT NULL,
        "dev"        varchar(16) NOT NULL,
        "device"     varchar(8)  NOT NULL,
        "logins"     integer     NOT NULL DEFAULT 0,
        "login_secs" integer[]   NOT NULL DEFAULT '{}',
        PRIMARY KEY ("day", "userid", "net", "dev")
      );
    `);
    this.addSql(`CREATE INDEX IF NOT EXISTS "play_link_day_net" ON "bym"."play_link" ("day", "net");`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "play_link_userid" ON "bym"."play_link" ("userid");`);
    this.addSql(`
      CREATE TABLE IF NOT EXISTS "bym"."play_signedout" (
        "day"       date        NOT NULL,
        "client"    varchar(16) NOT NULL,
        "net"       varchar(16) NOT NULL,
        "device"    varchar(8)  NOT NULL,
        "requests"  integer     NOT NULL DEFAULT 0,
        "unauth"    integer     NOT NULL DEFAULT 0,
        "hours"     integer     NOT NULL DEFAULT 0,
        "peak_hour" integer     NOT NULL DEFAULT 0,
        "top_path"  varchar(80) NOT NULL DEFAULT '',
        PRIMARY KEY ("day", "client")
      );
    `);
    this.addSql(`
      CREATE TABLE IF NOT EXISTS "bym"."empire_snapshot" (
        "day"      date    NOT NULL,
        "userid"   integer NOT NULL REFERENCES "bym"."user" ("userid") ON DELETE CASCADE,
        "points"   bigint  NOT NULL,
        "rank"     integer NOT NULL,
        "outposts" integer NOT NULL DEFAULT 0,
        PRIMARY KEY ("day", "userid")
      );
    `);
    this.addSql(`CREATE INDEX IF NOT EXISTS "empire_snapshot_userid" ON "bym"."empire_snapshot" ("userid");`);
    this.addSql(`
      CREATE TABLE IF NOT EXISTS "bym"."suspicious_scan" (
        "id"      bigserial   PRIMARY KEY,
        "day"     date        NOT NULL,
        "partial" boolean     NOT NULL,
        "kind"    varchar(8)  NOT NULL,
        "ran_at"  timestamptz NOT NULL,
        "by_user" integer     NULL,
        "took_ms" integer     NOT NULL,
        "result"  jsonb       NOT NULL
      );
    `);
    this.addSql(`CREATE INDEX IF NOT EXISTS "suspicious_scan_ran_at" ON "bym"."suspicious_scan" ("ran_at");`);
  }

  async down(): Promise<void> {
    this.addSql(`DROP TABLE IF EXISTS "bym"."suspicious_scan";`);
    this.addSql(`DROP TABLE IF EXISTS "bym"."empire_snapshot";`);
    this.addSql(`DROP TABLE IF EXISTS "bym"."play_signedout";`);
    this.addSql(`DROP TABLE IF EXISTS "bym"."play_link";`);
    this.addSql(`DROP TABLE IF EXISTS "bym"."play_day";`);
  }
}
