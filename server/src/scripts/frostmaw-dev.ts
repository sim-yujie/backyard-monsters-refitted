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
 * `start`/`reset` add a run starting now, with the event's usual numbers,
 * and take off any earlier fast run. Its length is REAL time: 3 real days by
 * default (owner, 10 Dec 2026: the chain's steps and the rings on the fast
 * clock, the event itself long enough to test at their own pace), or
 * `--hours N` real hours, `--real-days N` real days, or `--days N` fast
 * Frostmaw days (the old way: 14 of them are 3.5 hours on a 900 s day); at
 * most {@link MAX_DEV_RUN_HOURS} real hours. The run's length changes no
 * timer: the steps, the rings and the paid helps' "day" all count fast days
 * from its start, however long it lasts. Another Frostmaw run on at the same time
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

/** The event's usual length in Frostmaw days: the dashboard's 14. */
export const DEV_RUN_DAYS = Math.round(catalogueEntry("frostmaw").usualHours / 24);
/** A fast run's length when none is asked for: 3 real days (owner, 10 Dec 2026). */
export const DEFAULT_DEV_RUN_HOURS = 72;
/** The longest fast run, real hours: the event's usual 14 days, as real days. */
export const MAX_DEV_RUN_HOURS = DEV_RUN_DAYS * 24;
/** The dev runs' series ids start with this, so `off` and `reset` find them. */
export const DEV_SERIES_PREFIX = "frostmaw-devfast-";

const USAGE = [
  `Usage: bun run frostmaw:dev <start|reset|off|status> [--hours N | --real-days N | --days N]`,
  `  start/reset run for 3 real days unless given one of:`,
  `  --hours N      N real hours (1 to ${MAX_DEV_RUN_HOURS})`,
  `  --real-days N  N real days (1 to ${MAX_DEV_RUN_HOURS / 24})`,
  `  --days N       N fast Frostmaw days (on a 900 s day, 4 of them are an hour)`,
].join("\n");

/** How long a fast run lasts: real hours, or fast Frostmaw days (real seconds once the day is known). */
export type DevRunLength = { readonly realHours: number } | { readonly fastDays: number };

/** The length when none is asked for: {@link DEFAULT_DEV_RUN_HOURS} real hours. */
export const DEFAULT_DEV_RUN_LENGTH: DevRunLength = { realHours: DEFAULT_DEV_RUN_HOURS };

/** `length` in real seconds on a Frostmaw day of `daySeconds`; throws past {@link MAX_DEV_RUN_HOURS} real hours. */
export const devRunSeconds = (length: DevRunLength, daySeconds: number): number => {
  const seconds = "realHours" in length ? length.realHours * 3600 : Math.round(length.fastDays * daySeconds);
  if (seconds > MAX_DEV_RUN_HOURS * 3600) {
    const most = Math.floor((MAX_DEV_RUN_HOURS * 3600) / daySeconds);
    throw new Error(`A fast run lasts at most ${MAX_DEV_RUN_HOURS} real hours (${most} fast days of ${daySeconds} s). ${USAGE}`);
  }
  return seconds;
};

/** `length` in words: "3 real days", "5 real hours", "14 fast days". */
export const lengthWords = (length: DevRunLength): string => {
  if ("fastDays" in length) return `${length.fastDays} fast day${length.fastDays === 1 ? "" : "s"}`;
  const hours = length.realHours;
  if (hours % 24 === 0) return `${hours / 24} real day${hours === 24 ? "" : "s"}`;
  return `${hours} real hour${hours === 1 ? "" : "s"}`;
};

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
 * The doc with a fast run from `now` lasting `seconds` real seconds, the
 * earlier fast runs taken off and any other Frostmaw run on then cancelled
 * (bypassing the RUNNING lock: dev only). Pure.
 */
export const withDevRun = (
  doc: ScheduleDoc,
  now: number,
  seconds: number = DEFAULT_DEV_RUN_HOURS * 3600
): { doc: ScheduleDoc; series: Series; cancelled: string[] } => {
  const base = withoutDevRuns(doc);
  const endsAt = now + seconds;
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
/** How long `seconds` is, for a person: "2 days 3 h 5 min", "45 min". */
export const spanWords = (seconds: number): string => {
  const total = Math.max(0, Math.round(seconds / 60));
  const [days, hours, mins] = [Math.floor(total / 1440), Math.floor((total % 1440) / 60), total % 60];
  const parts = [days ? `${days} day${days === 1 ? "" : "s"}` : "", hours ? `${hours} h` : "", mins || total === 0 ? `${mins} min` : ""];
  return parts.filter(Boolean).join(" ");
};
/** A time with its date, Singapore time: "Sat 13 Dec 2026, 21:04". */
export const clockTime = (seconds: number): string =>
  new Date(seconds * 1000).toLocaleString("en-GB", {
    timeZone: "Asia/Singapore",
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });

const run = async (command: string, length: DevRunLength, env: EnvLike): Promise<void> => {
  const daySeconds = readFrostmawDevClock(env).daySeconds;
  const seconds = devRunSeconds(length, daySeconds);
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
        const state = now < one.endsAt ? `on, ends ${clockTime(one.endsAt)} (in ${spanWords(one.endsAt - now)})` : `ended ${clockTime(one.endsAt)}`;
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
      const made = withDevRun(doc, now, seconds);
      await writeDoc(tx, made.doc, version + 1, `Dev: fast Frostmaw run from now, ${lengthWords(length)} (fast day ${daySeconds} s)`);
      for (const ref of made.cancelled) console.log(`Cancelled Frostmaw run ${ref} (it overlapped the fast run).`);
      const gap = Math.round((23 * daySeconds) / 24);
      const ringDays = made.series.numbers.ringDays;
      const [firstRing, lastRing] = Array.isArray(ringDays) && ringDays.length ? [Math.min(...ringDays), Math.max(...ringDays)] : [5, 9];
      console.log(
        [
          `Fast Frostmaw run ${made.series.id}, ${lengthWords(length)} (${spanWords(seconds)} real time, ${(seconds / daySeconds).toFixed(1)} fast days).`,
          `  Starts: ${clockTime(made.series.startsAt)} (Singapore time)`,
          `  ENDS:   ${clockTime(made.series.endsAt)} (Singapore time)`,
          `The dev server picks it up within 5 seconds. Then load your yard: step 1 plays, each next step ${minutes(gap)} later;`,
          `the Wasteland's rings open on fast days ${firstRing} to ${lastRing} (${minutes((firstRing - 1) * daySeconds)} to ${minutes((lastRing - 1) * daySeconds)} in).`,
        ].join("\n")
      );
    });
  } finally {
    await orm.close(true);
  }
};

const LENGTH_FLAGS = ["--hours", "--real-days", "--days"] as const;

/** A flag's value: a whole number from `min` to `max`. */
const wholeArg = (flag: string, raw: string | undefined, max: number): number => {
  const n = Number(raw);
  if (raw === undefined || raw.trim() === "" || !Number.isInteger(n) || n < 1 || n > max) {
    throw new Error(`${flag} is a whole number from 1 to ${max}. ${USAGE}`);
  }
  return n;
};

export const parseArgs = (argv: string[]): { command: string; length: DevRunLength } => {
  const values = new Set<number>();
  const given = LENGTH_FLAGS.filter((flag) => argv.includes(flag));
  for (const flag of given) values.add(argv.indexOf(flag) + 1);
  const unknown = argv.find((arg) => arg.startsWith("--") && !(LENGTH_FLAGS as readonly string[]).includes(arg));
  if (unknown) throw new Error(`Unknown option ${unknown}. ${USAGE}`);
  const command = argv.find((arg, at) => !arg.startsWith("--") && !values.has(at)) ?? "";
  if (!["start", "reset", "off", "status"].includes(command)) throw new Error(USAGE);
  if (given.length > 1) throw new Error(`Give only one of ${LENGTH_FLAGS.join(", ")}. ${USAGE}`);
  const flag = given[0];
  const raw = flag === undefined ? undefined : argv[argv.indexOf(flag) + 1];
  switch (flag) {
    case "--hours":
      return { command, length: { realHours: wholeArg(flag, raw, MAX_DEV_RUN_HOURS) } };
    case "--real-days":
      return { command, length: { realHours: 24 * wholeArg(flag, raw, MAX_DEV_RUN_HOURS / 24) } };
    case "--days":
      // The real-time cap (MAX_DEV_RUN_HOURS) is checked once the fast day is known: devRunSeconds.
      return { command, length: { fastDays: wholeArg(flag, raw, MAX_DEV_RUN_HOURS * 60) } };
    default:
      return { command, length: DEFAULT_DEV_RUN_LENGTH };
  }
};

if (import.meta.main) {
  try {
    const args = parseArgs(process.argv.slice(2));
    const refusal = devRefusal(process.env);
    if (refusal) throw new Error(refusal);
    await run(args.command, args.length, process.env);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
  process.exit();
}
