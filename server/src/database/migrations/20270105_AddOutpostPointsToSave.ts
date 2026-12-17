import { Migration } from "@mikro-orm/migrations";

/**
 * Stored outpost points (patch 11.10, owner 17 Dec 2026, option A): the empire
 * board read every outpost's whole `buildingdata` (17,386 rows, about 120 MB
 * of JSON on live) and parsed it on the server's one thread on each rebuild,
 * freezing the game for 4-9 s every ten minutes. Now each outpost row keeps
 * its gross points, `outpostPoints(buildingdata)`, in `outpostpoints`, and
 * the fingerprint of the rules they were worked out under in
 * `outpostpointsrules` (`services/maproom/v2/outpostPoints.ts`). The `Save`
 * hook `syncOutpostPoints` keeps both in step on every write of
 * `buildingdata`; the board, the profile and the daily scan add them up in
 * SQL (`services/maproom/v2/outpostPointsStore.ts`). The points rules do not
 * change.
 *
 * Additive: two nullable columns with no default, which Postgres adds without
 * rewriting the table (a moment's lock on `save`, no scan). No backfill here:
 * a NULL row (every outpost, right after the release) is worked out the next
 * time the board, a profile or the scan reads it, in batches of a few hundred
 * rows, so the first board build after the release does the backfill without
 * one long block.
 */
export class Migration20270105_AddOutpostPointsToSave extends Migration {
  async up(): Promise<void> {
    this.addSql(`ALTER TABLE "bym"."save" ADD COLUMN IF NOT EXISTS "outpostpoints" bigint NULL;`);
    this.addSql(`ALTER TABLE "bym"."save" ADD COLUMN IF NOT EXISTS "outpostpointsrules" integer NULL;`);
  }

  async down(): Promise<void> {
    this.addSql(`ALTER TABLE "bym"."save" DROP COLUMN IF EXISTS "outpostpointsrules";`);
    this.addSql(`ALTER TABLE "bym"."save" DROP COLUMN IF EXISTS "outpostpoints";`);
  }
}
