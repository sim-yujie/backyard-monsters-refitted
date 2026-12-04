import { Migration } from "@mikro-orm/migrations";

/**
 * The stored events schedule (events-sched, 30 Nov 2026;
 * `services/events/eventSchedule/`): every event's dates and main numbers,
 * changed from the owner's Events page without code.
 *
 * - `event_schedule`: ONE row (`id = 1`), the whole schedule as a JSON doc
 *   (`scheduleDoc.ts`), and `version`, raised by every save, so two dashboard
 *   tabs never overwrite each other (a save names the version it started
 *   from and is refused if it moved). The doc is small (a few kB: one entry
 *   per event series), read by each server once a minute and held in memory.
 * - `event_schedule_log`: one row per save (who, when, what in plain words,
 *   the doc after it), for the owner's history and for undoing a mistake by
 *   hand.
 *
 * The row is not filled here: the server fills it on its first start
 * (`scheduleCache.ts` `seedScheduleIfMissing`) from the code's events and the
 * old dashboard rows in `bym.game_setting` (`weekend_events`,
 * `monster_madness`, `wave_events`) of the database it runs on, which stay
 * untouched for a rollback.
 *
 * Additive only.
 */
export class Migration20261215_CreateEventSchedule extends Migration {
  async up(): Promise<void> {
    this.addSql(`
      CREATE TABLE IF NOT EXISTS "bym"."event_schedule" (
        "id"         smallint    PRIMARY KEY CHECK ("id" = 1),
        "doc"        jsonb       NOT NULL,
        "version"    integer     NOT NULL,
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        "updated_by" integer     NULL
      );
    `);
    this.addSql(`
      CREATE TABLE IF NOT EXISTS "bym"."event_schedule_log" (
        "id"      bigserial   PRIMARY KEY,
        "at"      timestamptz NOT NULL DEFAULT now(),
        "by_user" integer     NULL,
        "action"  text        NOT NULL,
        "summary" text        NOT NULL,
        "doc"     jsonb       NOT NULL
      );
    `);
  }
}
