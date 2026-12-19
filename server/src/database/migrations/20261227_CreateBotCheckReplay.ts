import { Migration } from "@mikro-orm/migrations";

/**
 * Cursor replays of the picture checks (owner's grilling, 14 Dec 2026,
 * beta 12; `services/user/checkReplay*.ts`). Written by raw SQL; no entity.
 *
 * `bot_check_replay`: one row per answer to a picture check, right or wrong,
 * from every player: the check (its monster, how many, the picture's seed and
 * the targets' spots, so the dashboard draws the same picture again), the
 * taps, the result, the solve time, and what the game recorded while the
 * player solved it (`replay`, a few KB: the mouse path on a PC, the taps and
 * their times everywhere; null when the page sent none). `score` and
 * `reasons` are the robot-like cursor score (`cursorScore.ts`), null when the
 * answer was not scored. Nothing acts on them: the Suspicious play report
 * lists the high ones.
 *
 * Kept 30 days, then deleted by the Suspicious play scan's daily clean-up
 * (`scan.ts` `pruneSuspiciousPlay`). Rows of a deleted account go with it
 * (ON DELETE CASCADE). Additive only.
 */
export class Migration20261227_CreateBotCheckReplay extends Migration {
  async up(): Promise<void> {
    this.addSql(`
      CREATE TABLE IF NOT EXISTS "bym"."bot_check_replay" (
        "id"           bigserial    PRIMARY KEY,
        "userid"       integer      NOT NULL REFERENCES "bym"."user" ("userid") ON DELETE CASCADE,
        "challenge_id" varchar(32)  NOT NULL,
        "answered_at"  timestamptz  NOT NULL DEFAULT now(),
        "made_at_ms"   bigint       NULL,
        "solve_ms"     integer      NULL,
        "passed"       boolean      NOT NULL,
        "target"       varchar(8)   NOT NULL,
        "count"        smallint     NOT NULL,
        "seed"         varchar(64)  NOT NULL,
        "spots"        jsonb        NOT NULL,
        "taps"         jsonb        NOT NULL,
        "input"        varchar(8)   NOT NULL DEFAULT '',
        "device"       varchar(8)   NOT NULL DEFAULT '',
        "replay"       jsonb        NULL,
        "score"        smallint     NULL,
        "reasons"      varchar(600) NOT NULL DEFAULT ''
      );
    `);
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "bot_check_replay_user_at" ON "bym"."bot_check_replay" ("userid", "answered_at");`,
    );
    this.addSql(`CREATE INDEX IF NOT EXISTS "bot_check_replay_at" ON "bym"."bot_check_replay" ("answered_at");`);
  }
}
