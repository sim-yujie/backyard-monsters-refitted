import mikroOrmConfig from "../mikro-orm.config.js";

import type { EntityManager } from "@mikro-orm/core";
import { MikroORM, type EntityManager as SqlEntityManager } from "@mikro-orm/postgresql";

import { FROSTMAW_DEV_DAY_SETTING, looksProduction, readFrostmawDevClock } from "../config/FrostmawDevClock.js";
import { Env } from "../enums/Env.js";
import { catalogueEntry } from "../game-data/events/eventCatalogue.js";
import { SCHEDULE_TABLE } from "../services/events/eventSchedule/scheduleCache.js";
import {
  hasRun,
  numbersWithDefaults,
  readScheduleDoc,
  runOf,
  type ScheduleDoc,
  type Series,
} from "../services/events/eventSchedule/scheduleDoc.js";

/**
 * DEV only: Frostmaw on the owner's own dev server, on the fast clock
 * (owner, Review Desk 9 Dec 2026: "1 event day = 15 minutes", replayable).
 * Run from the server directory; it works on the database `server/.env`
 * names, and the running dev server picks the calendar change up within
 * seconds (with the fast clock on, `scheduleCache.ts` re-reads it every 5 s).
 *
 *   bun run frostmaw:dev start    a fast Frostmaw run from now, with every
 *                                 player's Frostmaw progress cleared
 *   bun run frostmaw:dev reset    the same: wipe and start again from now
 *   bun run frostmaw:dev off      the fast run taken off the calendar now
 *   bun run frostmaw:dev status   what is on, and the clock
 *
 * `start`/`reset` add a run of {@link DEV_RUN_DAYS} fast days (`--days N`
 * for another length) starting now, with the event's usual numbers, and
 * take off any earlier fast run. Another Frostmaw run on at the same time
 * (one scheduled on the dashboard) is cancelled for this time, even if it
 * is running: the RUNNING-event lock is bypassed here, and only here, with
 * the dev clock on. The progress wiped is every account's Frostmaw rows
 * (`bym.frostmaw_chain`, `bym.frostmaw_wasteland`,
 * `bym.frostmaw_wasteland_help`): the chain, the rift, the Wasteland map,
 * calls for help, the prize and Krampus claim marks. What the yard was given
 * (the winter decoration, an owned Krampus) stays in the yard.
 *
 * REFUSED unless `ENV=local`, `NODE_ENV` is not `production`, and
 * `FROSTMAW_DEV_DAY_SECONDS` is set and taken (`config/FrostmawDevClock.ts`),
 * so it can never touch the live calendar. It opens its own ORM and never
 * imports `server.ts`.
 */

/** A fast run's length in Frostmaw days: the dashboard's usual 14. */
export const DEV_RUN_DAYS = Math.round(catalogueEntry("frostmaw").usualHours / 24);
/** The dev runs' series ids start with this, so `off` and `reset` find them. */
export const DEV_SERIES_PREFIX = "frostmaw-devfast-";

const USAGE = `Usage: bun run frostmaw:dev <start|reset|off|status> [--days N]`;

type EnvLike = Record<string, string | undefined>;

/** Why this script may not run with `env`; null when it may. */
export const devRefusal = (env: EnvLike): string | null => {
  if (looksProduction(env)) return "frostmaw:dev never runs on production (ENV or NODE_ENV is production).";
  if (env.ENV !== Env.LOCAL) return "frostmaw:dev runs only with ENV=local.";
  const clock = readFrostmawDevClock(env);
  if (!clock.fast) {
    return clock.ignored
      ? `frostmaw:dev needs the fast clock: ${clock.ignored}.`
      : `frostmaw:dev needs the fast clock: add ${FROSTMAW_DEV_DAY_SETTING}=900 to server/.env and restart the dev server.`;
  }
  return null;
};

const isDevSeries = (series: Series): boolean => series.id.startsWith(DEV_SERIES_PREFIX);

/** The doc without its fast runs. */
export const withoutDevRuns = (doc: ScheduleDoc): ScheduleDoc => ({ ...doc, series: doc.series.filter((one) => !isDevSeries(one)) });

/** Every not-cancelled Frostmaw run (not a fast one) on during [from, to): its series and run index. */
const frostRunsOverlapping = (doc: ScheduleDoc, from: number, to: number): { series: Series; k: number }[] => {
  const found: { series: Series; k: number }[] = [];
  for (const series of doc.series) {
    if (series.event !== "frostmaw" || isDevSeries(series)) continue;
    for (let k = 0; hasRun(series, k) && k < 500; k++) {
      const run = runOf(series, k);
      if (run.startsAt >= to) break;
      if (!run.cancelled && run.endsAt > from) found.push({ series, k });
    }
  }
  return found;
};

/**
 * The doc with a fast run from `now` for `days` days of `daySeconds`, the
 * earlier fast runs taken off and any other Frostmaw run on then cancelled
 * (bypassing the RUNNING lock: dev only). Pure.
 */
export const withDevRun = (
  doc: ScheduleDoc,
  now: number,
  daySeconds: number,
  days: number = DEV_RUN_DAYS
): { doc: ScheduleDoc; series: Series; cancelled: string[] } => {
  const base = withoutDevRuns(doc);
  const endsAt = now + Math.round(days * daySeconds);
  const clashes = frostRunsOverlapping(base, now, endsAt);
  const cancelled = clashes.map(({ series, k }) => `${series.id}.${k}`);
  const series: Series = {
    id: `${DEV_SERIES_PREFIX}${now}`,
    event: "frostmaw",
    repeat: "once",
    startsAt: now,
    endsAt,
    until: null,
    numbers: numbersWithDefaults("frostmaw"),
    runs: {},
  };
  const kept = base.series.map((one) => {
    const mine = clashes.filter((clash) => clash.series.id === one.id);
    if (!mine.length) return one;
    const runs = { ...one.runs };
    for (const { k } of mine) runs[String(k)] = { ...runs[String(k)], cancelled: true };
    return { ...one, runs };
  });
  return { doc: { ...base, series: [...kept, series] }, series, cancelled };
};

/** The Frostmaw tables every account's progress lives in. */
export const PROGRESS_TABLES = ["bym.frostmaw_wasteland_help", "bym.frostmaw_wasteland", "bym.frostmaw_chain"] as const;

const sql = (em: EntityManager): SqlEntityManager => em as SqlEntityManager;

/** Writes `doc` over the stored schedule (one version on), with a log row. */
const writeDoc = async (tx: EntityManager, doc: ScheduleDoc, version: number, summary: string): Promise<void> => {
  await sql(tx).execute(`UPDATE ${SCHEDULE_TABLE} SET doc = ?::jsonb, version = ?, updated_at = now(), updated_by = NULL WHERE id = 1`, [
    JSON.stringify(doc),
    version,
  ]);
  await sql(tx).execute(`INSERT INTO bym.event_schedule_log (at, by_user, action, summary, doc) VALUES (now(), NULL, 'devFrostmaw', ?, ?::jsonb)`, [
    summary,
    JSON.stringify(doc),
  ]);
};

const lockedDoc = async (tx: EntityManager): Promise<{ doc: ScheduleDoc; version: number }> => {
  const [row] = await sql(tx).execute<{ doc: unknown; version: number | string }[]>(`SELECT doc, version FROM ${SCHEDULE_TABLE} WHERE id = 1 FOR UPDATE`);
  if (!row) throw new Error("No events schedule in this database yet: start the dev server once, then try again.");
  return { doc: readScheduleDoc(row.doc), version: Number(row.version) };
};

const minutes = (seconds: number): string => `${(seconds / 60).toFixed(1)} min`;
const clockTime = (seconds: number): string => new Date(seconds * 1000).toLocaleTimeString("en-GB", { timeZone: "Asia/Singapore" });

const run = async (command: string, days: number, env: EnvLike): Promise<void> => {
  const daySeconds = readFrostmawDevClock(env).daySeconds;
  const now = Math.floor(Date.now() / 1000);
  const orm = await MikroORM.init({ ...mikroOrmConfig, debug: false, pool: { min: 0, max: 2 } });
  try {
    const em = orm.em.fork();
    console.log(`Database: ${String(mikroOrmConfig.dbName)}. Fast clock: 1 Frostmaw day = ${daySeconds} s (${minutes(daySeconds)}).`);
    if (command === "status") {
      const [row] = await sql(em).execute<{ doc: unknown }[]>(`SELECT doc FROM ${SCHEDULE_TABLE} WHERE id = 1`);
      const doc = row ? readScheduleDoc(row.doc) : null;
      const fast = doc?.series.filter(isDevSeries) ?? [];
      if (!fast.length) console.log("No fast Frostmaw run on the calendar.");
      for (const one of fast) {
        const state = now < one.endsAt ? `on, ends ${clockTime(one.endsAt)} (in ${minutes(one.endsAt - now)})` : "ended";
        console.log(`Fast run ${one.id}: started ${clockTime(one.startsAt)}, ${state}.`);
      }
      return;
    }
    await em.transactional(async (tx) => {
      const { doc, version } = await lockedDoc(tx);
      if (command === "off") {
        const removed = doc.series.filter(isDevSeries).length;
        await writeDoc(tx, withoutDevRuns(doc), version + 1, `Dev: fast Frostmaw run taken off (${removed})`);
        console.log(removed ? "The fast Frostmaw run is off the calendar." : "There was no fast Frostmaw run; nothing to take off.");
        return;
      }
      for (const table of PROGRESS_TABLES) {
        const rows = await sql(tx).execute<{ n: number | string }[]>(`WITH gone AS (DELETE FROM ${table} RETURNING 1) SELECT COUNT(*) AS n FROM gone`);
        console.log(`Cleared ${table}: ${Number(rows[0]?.n ?? 0)} rows.`);
      }
      const made = withDevRun(doc, now, daySeconds, days);
      await writeDoc(tx, made.doc, version + 1, `Dev: fast Frostmaw run from now, ${days} days of ${daySeconds} s`);
      for (const ref of made.cancelled) console.log(`Cancelled Frostmaw run ${ref} (it overlapped the fast run).`);
      const gap = Math.round((23 * daySeconds) / 24);
      console.log(
        [
          `Fast Frostmaw run ${made.series.id}: ${clockTime(made.series.startsAt)} to ${clockTime(made.series.endsAt)} (Singapore time), ${days} days.`,
          `The dev server picks it up within 5 seconds. Then load your yard: step 1 plays, each next step ${minutes(gap)} later.`,
        ].join("\n")
      );
    });
  } finally {
    await orm.close(true);
  }
};

export const parseArgs = (argv: string[]): { command: string; days: number } => {
  const command = argv.find((arg) => !arg.startsWith("--")) ?? "";
  if (!["start", "reset", "off", "status"].includes(command)) throw new Error(USAGE);
  const at = argv.indexOf("--days");
  const days = at >= 0 ? Number(argv[at + 1]) : DEV_RUN_DAYS;
  if (!Number.isInteger(days) || days < 1 || days > 60) throw new Error(`--days is a whole number from 1 to 60. ${USAGE}`);
  return { command, days };
};

if (import.meta.main) {
  try {
    const args = parseArgs(process.argv.slice(2));
    const refusal = devRefusal(process.env);
    if (refusal) throw new Error(refusal);
    await run(args.command, args.days, process.env);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
  process.exit();
}
