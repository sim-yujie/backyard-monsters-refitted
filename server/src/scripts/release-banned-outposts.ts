import mikroOrmConfig from "../mikro-orm.config.js";

import { RedisClient } from "bun";
import { MikroORM } from "@mikro-orm/postgresql";

import {
  applyRelease,
  planRelease,
  ReleaseRefused,
  saveCellForeignKey,
  type ReleasePlan,
} from "../services/admin/releaseOutposts.js";

/**
 * Gives banned players' Map Room 2 outposts back to the wild monsters
 * (owner, 29 Nov 2026). Run from the server directory; it uses the database
 * and Redis the environment names (`server/.env`, or the container's).
 *
 *   bun run outposts:release-banned <user id> [<user id> ...]
 *       The dry run (the default): what would change, per player. Touches nothing.
 *   bun run outposts:release-banned <user id> [<user id> ...] --apply
 *       Releases them, one transaction per player. There is no undo, except
 *       restoring a backup.
 *
 * Refuses a player who is not banned now. Their main yard, home cell, account
 * and alliance stay. What a released outpost becomes and everything that
 * changes with it is in `services/admin/releaseOutposts.ts`. It opens its own
 * ORM and never imports `server.ts`, so it boots no server; it is safe to run
 * while the game is up. Running it again releases nothing twice.
 */

const USAGE = `Usage: bun run outposts:release-banned <user id> [<user id> ...] [--dry-run | --apply]`;

const SAMPLE = 8;

const where = (ref: { x: number | null; y: number | null; baseid: string }) =>
  ref.x === null || ref.y === null ? `base ${ref.baseid} (no cell)` : `${ref.x},${ref.y}`;

const printPlan = (plan: ReleasePlan, done: boolean) => {
  const { account } = plan;
  const ban = account.banUntil ? `banned until ${account.banUntil.toISOString()}` : "banned for good";
  console.log(`\nUser #${account.userid} "${account.username}", ${ban}, alliance ${account.allianceId ?? "none"}`);
  if (plan.main) {
    console.log(`  Main yard: save ${plan.main.basesaveid}, world ${plan.main.worldid ?? "none"}, ${plan.main.listed} outposts listed`);
  } else {
    console.log(`  Main yard: none`);
  }
  console.log(done ? "  Done:" : "  Would change:");
  for (const [label, rows] of Object.entries(plan.rows)) console.log(`    ${String(rows).padStart(5)}  ${label}`);
  if (plan.released.length) {
    const sample = plan.released.slice(0, SAMPLE).map(where).join("  ");
    const more = plan.released.length > SAMPLE ? `  ... and ${plan.released.length - SAMPLE} more` : "";
    console.log(`  Cells back to wild camps: ${sample}${more}`);
  }
  for (const rename of plan.worldRenames) console.log(`  World ${rename.world}: "${rename.from}" -> "New World"`);
  if (plan.skipped.length) {
    console.log(`  Skipped this time (run again later): ${plan.skipped.length}`);
    for (const ref of plan.skipped) console.log(`    ${where(ref)} (save ${ref.basesaveid ?? "-"}): ${ref.reason}`);
  }
  if (plan.notes.length) {
    console.log(`  Notes:`);
    for (const note of plan.notes) console.log(`    - ${note}`);
  }
  console.log(`  Redis: ${plan.redisKeys.length} keys ${done ? "deleted" : "to delete"}${plan.redisKeys.length ? `: ${plan.redisKeys.join(", ")}` : ""}`);
  console.log(`  Live map: ${plan.liveZones} zones ${done ? "told to redraw" : "to tell to redraw"}`);
};

(async () => {
  const args = process.argv.slice(2);
  const apply = args.includes("--apply");
  const dryRun = args.includes("--dry-run");
  const unknown = args.filter((arg) => arg.startsWith("--") && arg !== "--apply" && arg !== "--dry-run");
  const ids = args.filter((arg) => !arg.startsWith("--"));

  if (!ids.length || unknown.length || (apply && dryRun) || ids.some((id) => !/^\d+$/.test(id))) {
    console.error(USAGE);
    process.exit(1);
  }

  const orm = await MikroORM.init({ ...mikroOrmConfig, debug: false });
  const redis = new RedisClient(process.env.REDIS_URL);

  try {
    await redis.connect();
    const config = orm.config;
    console.log(`Database "${config.get("dbName")}" on ${config.get("host") ?? "localhost"}:${config.get("port") ?? 5432}, Redis ${process.env.REDIS_URL ?? "(default)"}`);
    console.log(`save -> cell foreign key: ${(await saveCellForeignKey(orm.em)) ?? "none"}`);
    console.log(apply ? "APPLYING: changes are written." : "DRY RUN: nothing is written.");

    for (const id of [...new Set(ids.map(Number))]) {
      try {
        const now = new Date();
        const plan = apply
          ? await applyRelease(orm.em, redis, id, now, (message) => console.warn(`  Live map: ${message}`))
          : await planRelease(orm.em, redis, id, now);
        printPlan(plan, apply);
      } catch (error) {
        if (!(error instanceof ReleaseRefused)) throw error;
        console.error(`\nUser #${id}: refused. ${error.message}`);
        process.exitCode = 1;
      }
    }
    if (!apply) console.log(`\nNothing was changed. Add --apply to release these outposts.`);
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  } finally {
    redis.close();
    await orm.close();
  }
  process.exit();
})();
