import { Migration } from "@mikro-orm/migrations";

/**
 * Beta 13's achievements count what players did before them (owner, 22 Dec
 * 2026). `bym.achievement_past` holds, one row per player who has any, the
 * five counts no save keeps, taken once here:
 *
 * - `playerattacks`: players attacked, each once a UTC day (`attack_logs`,
 *   a row per attack started; kept a year);
 * - `helps`: helps to friends, at most 10 a friend a UTC day (`friend_help`,
 *   kept 90 days);
 * - `gifts`: gifts sent (`friend_gift`, kept 90 days);
 * - `eventsjoined`: events taken part in (`event_progress`, less the daily
 *   passes and the starter checklist, and rows that hold only a Krallen
 *   penalty; and the Frozen Wasteland, whose row is the latest run's);
 * - `coinsspent`: Glimmers spent (`event_coins.spent`).
 *
 * The server reads a player's row once, at their first evaluation
 * (`services/achievements/past.ts`).
 *
 * Live-safe: a new table and one INSERT that only reads the others, each
 * scanned once. No save is read or written, so no yard waits for it.
 */
export class Migration20270120_CreateAchievementPast extends Migration {
  async up(): Promise<void> {
    this.addSql(`
      CREATE TABLE IF NOT EXISTS "bym"."achievement_past" (
        "userid"        integer     PRIMARY KEY REFERENCES "bym"."user" ("userid") ON DELETE CASCADE,
        "playerattacks" integer     NOT NULL DEFAULT 0,
        "helps"         integer     NOT NULL DEFAULT 0,
        "gifts"         integer     NOT NULL DEFAULT 0,
        "eventsjoined"  integer     NOT NULL DEFAULT 0,
        "coinsspent"    integer     NOT NULL DEFAULT 0,
        "counted_at"    timestamptz NOT NULL DEFAULT now()
      );
    `);
    this.addSql(`
      INSERT INTO "bym"."achievement_past" ("userid", "playerattacks", "helps", "gifts", "eventsjoined", "coinsspent")
      SELECT t.userid, sum(t.playerattacks), sum(t.helps), sum(t.gifts), sum(t.eventsjoined), sum(t.coinsspent)
        FROM (
          SELECT a.attacker_userid AS userid,
                 count(DISTINCT (a.defender_userid, (a.attacktime AT TIME ZONE 'UTC')::date)) AS playerattacks,
                 0 AS helps, 0 AS gifts, 0 AS eventsjoined, 0 AS coinsspent
            FROM "bym"."attack_logs" a
           WHERE a.attacker_userid <> a.defender_userid
           GROUP BY a.attacker_userid
          UNION ALL
          SELECT d.helper_userid, 0, sum(LEAST(d.n, 10)), 0, 0, 0
            FROM (SELECT helper_userid, owner_userid, help_day, count(*) AS n
                    FROM "bym"."friend_help" GROUP BY helper_userid, owner_userid, help_day) d
           GROUP BY d.helper_userid
          UNION ALL
          SELECT g.from_userid, 0, 0, count(*), 0, 0 FROM "bym"."friend_gift" g GROUP BY g.from_userid
          UNION ALL
          SELECT p.userid, 0, 0, 0, count(*), 0
            FROM "bym"."event_progress" p
           WHERE p.event_id NOT IN ('starter-checklist', 'rookie-pass', 'mr2-welcome')
             AND (p.counter > 0 OR p.calendar_days > 0 OR (p.data - 'krallenPenalty') <> '{}'::jsonb)
           GROUP BY p.userid
          UNION ALL
          SELECT w.userid, 0, 0, 0, 1, 0
            FROM "bym"."frostmaw_wasteland" w WHERE w.cleared <> '{}'::jsonb OR w.yards <> '{}'::jsonb
          UNION ALL
          SELECT c.userid, 0, 0, 0, 0, c.spent FROM "bym"."event_coins" c WHERE c.spent > 0
        ) t
        JOIN "bym"."user" u ON u.userid = t.userid
       GROUP BY t.userid
      ON CONFLICT ("userid") DO NOTHING;
    `);
  }

  async down(): Promise<void> {
    this.addSql(`DROP TABLE IF EXISTS "bym"."achievement_past";`);
  }
}
