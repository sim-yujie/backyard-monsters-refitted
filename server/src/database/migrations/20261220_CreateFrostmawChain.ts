import { Migration } from "@mikro-orm/migrations";

/**
 * Frostmaw's Christmas chain (owner's grilling, 8 Dec 2026,
 * `services/raids/frostChain.ts`):
 *
 * 1. `bym.frostmaw_chain`: one row per player, made the first time a step
 *    plays. `run_start` is the Frostmaw run the chain belongs to (a new run
 *    starts it again), `step` the last step done (0-5), `last_at` when (a
 *    raid step: its landing), `rift_open_at` step 5 landed (win or lose: the
 *    Frozen Rift, built later, opens on it), `prize_at` step 5 beaten at 90%+
 *    (the winter decoration paid). No timers: every step is played by the
 *    yard's load.
 *
 * 2. The Frostmaw event is off until the owner schedules it (owner, 8 Dec
 *    2026: ships hidden in beta 11). Beta 10 seeded the stored schedule with
 *    a yearly frost-raid series from 19 Dec 2026 (`frostRaids.ts`
 *    `FROST_RAIDS_START`); that series is taken out again, but only while it
 *    is exactly as seeded (same id and dates, no run changed or started). A
 *    series the owner has changed is left alone. The schedule's log says so.
 *
 * Additive for the table; the schedule edit touches one series only.
 */

/** The beta 10 seed: `FROST_RAIDS_START` and `FROST_RAIDS_END`, unix seconds. */
const SEEDED_START = 1797609600;
const SEEDED_END = 1798819200;

const SEEDED = `(s->>'event' = 'frostmaw' AND s->>'id' = 'frostmaw'
  AND (s->>'startsAt')::numeric = ${SEEDED_START} AND (s->>'endsAt')::numeric = ${SEEDED_END}
  AND COALESCE(s->'runs', '{}'::jsonb) = '{}'::jsonb)`;

export class Migration20261220_CreateFrostmawChain extends Migration {
  async up(): Promise<void> {
    this.addSql(`
      CREATE TABLE IF NOT EXISTS "bym"."frostmaw_chain" (
        "userid"       integer     PRIMARY KEY,
        "run_start"    timestamptz NULL,
        "step"         smallint    NOT NULL DEFAULT 0 CHECK ("step" BETWEEN 0 AND 5),
        "last_at"      timestamptz NULL,
        "rift_open_at" timestamptz NULL,
        "prize_at"     timestamptz NULL,
        "updated_at"   timestamptz NOT NULL DEFAULT now()
      );
    `);
    this.addSql(`
      UPDATE "bym"."event_schedule"
         SET "doc" = jsonb_set("doc", '{series}', COALESCE((
               SELECT jsonb_agg(s ORDER BY n)
                 FROM jsonb_array_elements("doc"->'series') WITH ORDINALITY AS e(s, n)
                WHERE NOT ${SEEDED}), '[]'::jsonb)),
             "version" = "version" + 1,
             "updated_at" = now()
       WHERE "id" = 1
         AND EXISTS (SELECT 1 FROM jsonb_array_elements("doc"->'series') AS e(s) WHERE ${SEEDED});
    `);
    this.addSql(`
      INSERT INTO "bym"."event_schedule_log" ("at", "by_user", "action", "summary", "doc")
      SELECT now(), NULL, 'code',
             'Frostmaw: the frost raids'' built-in dates (19 Dec - 2 Jan) taken out. Frostmaw is now the Christmas chain and is off until you schedule it.',
             "doc"
        FROM "bym"."event_schedule"
       WHERE "id" = 1
         AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements("doc"->'series') AS e(s) WHERE s->>'event' = 'frostmaw')
         AND NOT EXISTS (SELECT 1 FROM "bym"."event_schedule_log" WHERE "action" = 'code' AND "summary" LIKE 'Frostmaw:%');
    `);
  }
}
