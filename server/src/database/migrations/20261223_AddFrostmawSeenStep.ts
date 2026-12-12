import { Migration } from "@mikro-orm/migrations";

/**
 * Frostmaw's scenes seen per account (live patch 11.1, owner 12 Dec 2026):
 * `bym.frostmaw_chain.seen_step` is the scene step (1 or 2) whose watchers the
 * player has seen, on any device (`POST /bm/raid/frostchain/seen`). Null
 * until then; every step written done sets it back to null
 * (`frostChainStore.ts` `markFrostStep`), so it only ever speaks of the step
 * done now. Until this patch the seen mark lived in one browser's storage, so
 * a scene played again on every other browser.
 *
 * Additive: a nullable column with no default, which Postgres adds without
 * rewriting the table (a moment's lock, no scan). Existing rows read "not
 * seen"; the client tells the server what its browser already saw.
 */
export class Migration20261223_AddFrostmawSeenStep extends Migration {
  async up(): Promise<void> {
    this.addSql(`ALTER TABLE "bym"."frostmaw_chain" ADD COLUMN IF NOT EXISTS "seen_step" smallint NULL;`);
  }
}
