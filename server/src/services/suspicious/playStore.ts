import type { EntityManager } from "@mikro-orm/postgresql";

import { logger } from "../../utils/logger.js";
import { FLUSH_INTERVAL_MS, LOGIN_SECS_KEPT, PlayRecorder, setPlayRecorder, type FlushBatch, type PlaySink } from "./recorder.js";

/**
 * Writes the Suspicious play counters (`recorder.ts`) to `play_day`,
 * `play_link` and `play_signedout` (migration `20261216_CreateSuspiciousPlay`).
 *
 * Each table takes one statement per {@link CHUNK} rows, the rows passed as
 * one JSON parameter (`jsonb_to_recordset`). A row adds to the day's row or
 * starts it: counts add, hour masks OR, the busiest hour and the longest
 * even-timing run keep the larger, sign-in times append (the newest
 * {@link LOGIN_SECS_KEPT} kept). Accounts are joined to `bym.user`, so an
 * account deleted since its request is skipped rather than failing the
 * statement.
 */

const CHUNK = 2_000;

const chunks = <T>(rows: readonly T[]): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < rows.length; i += CHUNK) out.push(rows.slice(i, i + CHUNK));
  return out;
};

export const UPSERT_DAY_SQL = `
  INSERT INTO bym.play_day (day, userid, requests, actions, work, housekeeping, scripted, busy_ms,
                            req_hours, act_hours, even_runs, even_best)
  SELECT v.day, v.userid, v.requests, v.actions, v.work, v.housekeeping, v.scripted, v.busy_ms,
         v.req_hours, v.act_hours, v.even_runs, NULLIF(v.even_best, 'null'::jsonb)
    FROM jsonb_to_recordset(?::jsonb) AS v(day date, userid int, requests int, actions int, work int, housekeeping int,
                                           scripted int, busy_ms bigint, req_hours int, act_hours int, even_runs int,
                                           even_best jsonb)
    JOIN bym."user" u ON u.userid = v.userid
  ON CONFLICT (day, userid) DO UPDATE SET
    requests = play_day.requests + EXCLUDED.requests,
    actions = play_day.actions + EXCLUDED.actions,
    work = play_day.work + EXCLUDED.work,
    housekeeping = play_day.housekeeping + EXCLUDED.housekeeping,
    scripted = play_day.scripted + EXCLUDED.scripted,
    busy_ms = play_day.busy_ms + EXCLUDED.busy_ms,
    req_hours = play_day.req_hours | EXCLUDED.req_hours,
    act_hours = play_day.act_hours | EXCLUDED.act_hours,
    even_runs = play_day.even_runs + EXCLUDED.even_runs,
    even_best = CASE
      WHEN EXCLUDED.even_best IS NULL OR jsonb_typeof(EXCLUDED.even_best) <> 'object' THEN play_day.even_best
      WHEN play_day.even_best IS NULL THEN EXCLUDED.even_best
      WHEN (EXCLUDED.even_best->>'gaps')::int >= (play_day.even_best->>'gaps')::int THEN EXCLUDED.even_best
      ELSE play_day.even_best
    END`;

export const UPSERT_LINK_SQL = `
  INSERT INTO bym.play_link (day, userid, net, dev, device, logins, login_secs)
  SELECT v.day, v.userid, v.net, v.dev, v.device, v.logins,
         ARRAY(SELECT jsonb_array_elements_text(v.secs)::int)
    FROM jsonb_to_recordset(?::jsonb) AS v(day date, userid int, net text, dev text, device text, logins int, secs jsonb)
    JOIN bym."user" u ON u.userid = v.userid
  ON CONFLICT (day, userid, net, dev) DO UPDATE SET
    logins = play_link.logins + EXCLUDED.logins,
    login_secs = (play_link.login_secs || EXCLUDED.login_secs)[
      greatest(1, cardinality(play_link.login_secs || EXCLUDED.login_secs) - ${LOGIN_SECS_KEPT - 1}):]`;

export const UPSERT_SIGNED_OUT_SQL = `
  INSERT INTO bym.play_signedout (day, client, net, device, requests, unauth, hours, peak_hour, top_path)
  SELECT v.day, v.client, v.net, v.device, v.requests, v.unauth, v.hours, v.peak_hour, left(v.top_path, 80)
    FROM jsonb_to_recordset(?::jsonb) AS v(day date, client text, net text, device text, requests int, unauth int,
                                           hours int, peak_hour int, top_path text)
  ON CONFLICT (day, client) DO UPDATE SET
    requests = play_signedout.requests + EXCLUDED.requests,
    unauth = play_signedout.unauth + EXCLUDED.unauth,
    hours = play_signedout.hours | EXCLUDED.hours,
    peak_hour = greatest(play_signedout.peak_hour, EXCLUDED.peak_hour),
    top_path = CASE WHEN EXCLUDED.top_path = '' THEN play_signedout.top_path ELSE EXCLUDED.top_path END`;

/** Writes one flush's rows. */
export const writePlayBatch = async (em: EntityManager, batch: FlushBatch): Promise<void> => {
  const conn = em.getConnection();
  for (const rows of chunks(batch.accounts)) {
    await conn.execute(UPSERT_DAY_SQL, [
      JSON.stringify(
        rows.map((r) => ({
          day: r.day,
          userid: r.userid,
          requests: r.requests,
          actions: r.actions,
          work: r.work,
          housekeeping: r.housekeeping,
          scripted: r.scripted,
          busy_ms: r.busyMs,
          req_hours: r.reqHours,
          act_hours: r.actHours,
          even_runs: r.evenRuns,
          even_best: r.evenBest,
        })),
      ),
    ]);
  }
  for (const rows of chunks(batch.links)) {
    await conn.execute(UPSERT_LINK_SQL, [
      JSON.stringify(
        rows.map((r) => ({ day: r.day, userid: r.userid, net: r.net, dev: r.dev, device: r.device, logins: r.logins, secs: r.loginSecs })),
      ),
    ]);
  }
  for (const rows of chunks(batch.signedOut)) {
    await conn.execute(UPSERT_SIGNED_OUT_SQL, [
      JSON.stringify(
        rows.map((r) => ({
          day: r.day,
          client: r.client,
          net: r.net,
          device: r.device,
          requests: r.requests,
          unauth: r.unauth,
          hours: r.hours,
          peak_hour: r.peakHour,
          top_path: r.topPath,
        })),
      ),
    ]);
  }
};

export const databaseSink = (em: () => EntityManager): PlaySink => ({
  write: (batch) => writePlayBatch(em(), batch),
});

let flushNow: (() => Promise<void>) | null = null;

/**
 * Adds this server's counts so far to the database now: the daily scan and
 * Scan now call it first, so they read everything up to the moment. A server
 * without the recorder does nothing.
 */
export const flushPlayCounters = async (): Promise<void> => {
  await flushNow?.();
};

/**
 * Starts the counters (`server.ts`): installs the process's recorder, flushes
 * every {@link FLUSH_INTERVAL_MS}, and returns the stop, which flushes once
 * more. Flushes never overlap; a failed one is logged and its minute of
 * counts dropped.
 */
export const startPlayRecorder = (em: () => EntityManager, secret: string): (() => Promise<void>) => {
  const recorder = new PlayRecorder(secret);
  const sink = databaseSink(em);
  setPlayRecorder(recorder);
  let running: Promise<void> | null = null;
  const flush = (): Promise<void> => {
    if (running) return running;
    running = (async () => {
      try {
        await recorder.flush(sink);
        recorder.sweep(Date.now());
      } catch (err) {
        logger.warn(`Suspicious play counters not written: ${err}`);
      } finally {
        running = null;
      }
    })();
    return running;
  };
  flushNow = flush;
  const timer = setInterval(() => void flush(), FLUSH_INTERVAL_MS);
  return async () => {
    clearInterval(timer);
    await flush();
    setPlayRecorder(null);
    flushNow = null;
  };
};
