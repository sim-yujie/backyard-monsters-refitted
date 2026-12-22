import { Migration } from "@mikro-orm/migrations";

/**
 * Winner titles (`game-data/winnerTitles.ts`, `services/titles/winners/`).
 *
 * - `bym.event_settled`: one row per event run whose places are settled, also
 *   when nobody won. Its key is what makes settling happen once: the winners
 *   are written in the transaction that inserts it.
 * - `bym.event_winner`: the winners, never changed afterwards. `proven` is
 *   false when a tie decided the place and the data could not show who got
 *   there first (`standings.ts`). A deleted account's row goes with it
 *   (`services/privacy/deleteAccount.ts`); nobody moves up.
 * - `bym.event_progress.counter_at`: when the counter last went up.
 *   `updated_at` also moves on a claim or a lost wave, so it cannot say who
 *   reached a score first. Null until the counter next goes up.
 *
 * Additive only: two new tables and a nullable column with no default, which
 * Postgres adds without rewriting the table. Events that ended before this
 * are settled by the server itself, not here.
 */
export class Migration20270116_CreateEventWinners extends Migration {
  async up(): Promise<void> {
    this.addSql(`
      CREATE TABLE IF NOT EXISTS "bym"."event_settled" (
        "run_id"     text        NOT NULL PRIMARY KEY CHECK (length("run_id") BETWEEN 1 AND 64),
        "title_id"   text        NOT NULL CHECK (length("title_id") BETWEEN 1 AND 32),
        "ended_at"   timestamptz NOT NULL,
        "settled_at" timestamptz NOT NULL DEFAULT now()
      );
    `);
    this.addSql(`
      CREATE TABLE IF NOT EXISTS "bym"."event_winner" (
        "run_id"     text        NOT NULL REFERENCES "bym"."event_settled" ("run_id"),
        "place"      smallint    NOT NULL CHECK ("place" >= 1),
        "userid"     integer     NOT NULL,
        "title_id"   text        NOT NULL CHECK (length("title_id") BETWEEN 1 AND 32),
        "label"      text        NOT NULL CHECK (length("label") BETWEEN 1 AND 48),
        "score"      bigint      NOT NULL,
        "reached_at" timestamptz NULL,
        "proven"     boolean     NOT NULL,
        "ended_at"   timestamptz NOT NULL,
        PRIMARY KEY ("run_id", "place"),
        UNIQUE ("run_id", "userid")
      );
    `);
    this.addSql(`CREATE INDEX IF NOT EXISTS "event_winner_player" ON "bym"."event_winner" ("userid", "title_id");`);
    this.addSql(`ALTER TABLE "bym"."event_progress" ADD COLUMN IF NOT EXISTS "counter_at" timestamptz NULL;`);
  }

  async down(): Promise<void> {
    this.addSql(`ALTER TABLE "bym"."event_progress" DROP COLUMN IF EXISTS "counter_at";`);
    this.addSql(`DROP TABLE IF EXISTS "bym"."event_winner";`);
    this.addSql(`DROP TABLE IF EXISTS "bym"."event_settled";`);
  }
}
