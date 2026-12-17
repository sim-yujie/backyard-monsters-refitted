import { Migration } from "@mikro-orm/migrations";

/**
 * Every friend's help, paid or not (patch 11.10, owner 16 Dec 2026): a friend
 * who did a big share of a called yard is named to the caller whether or not
 * the help paid Shiny (a friend past the day's paid helps did the work all the
 * same), and is thanked once.
 *
 * `bym.frostmaw_wasteland_help` keeps one row per helper, caller, run and
 * yard, as before. From this patch it also holds the helps that paid nothing
 * (`shiny` 0), and `damage` is the sum of the points the helper's attacks on
 * that yard added. Paid stays `shiny > 0`, and `at` stays when it was paid,
 * so the Shiny's own counts read only paid rows (`helperPaidFacts`).
 *
 * - `last_at`: when the helper's latest attack on the yard landed (its total
 *   last grew); null on rows from before this patch (read as `at`). The
 *   notes' "seen up to" cut-off and their order.
 * - `helper_seen_at`: when the helper had the thank-you note for it, on any
 *   device (`POST /bm/wasteland/thanks/seen`); null while new. Rows from
 *   before this patch (null `last_at`) are never thanked.
 *
 * Additive: two nullable columns with no default, which Postgres adds without
 * rewriting the table; existing rows keep working unchanged.
 */
export class Migration20270101_AddWastelandHelpTotals extends Migration {
  async up(): Promise<void> {
    this.addSql(`ALTER TABLE "bym"."frostmaw_wasteland_help" ADD COLUMN IF NOT EXISTS "last_at" timestamptz NULL;`);
    this.addSql(`ALTER TABLE "bym"."frostmaw_wasteland_help" ADD COLUMN IF NOT EXISTS "helper_seen_at" timestamptz NULL;`);
  }
}
