import type { EntityManager } from "@mikro-orm/postgresql";

import { logger } from "../../utils/logger.js";
import type { PressInput } from "./mouseCheck.js";

/**
 * The mouse signal's counts for the Suspicious play report (owner 12 Dec
 * 2026, decision 8: record-only for about a week): per account and UTC day,
 * the real actions pressed with a mouse (`clicks`), those with no mouse
 * movement just before (`still`), and those pressed by touch (`taps`, never
 * judged). Summed in this process's memory and added to `bym.play_mouse`
 * every {@link MOUSE_FLUSH_MS}, like the other Suspicious play counters
 * (`suspicious/recorder.ts`); a day row adds, so several servers sharing a
 * database stay right.
 */

export const MOUSE_FLUSH_MS = 60_000;
/** Rows per upsert statement. */
const CHUNK = 2_000;

export interface MouseSums {
  readonly day: string;
  readonly userid: number;
  clicks: number;
  still: number;
  taps: number;
}

export class MouseCounter {
  private sums = new Map<string, MouseSums>();

  /** One real action and how it was pressed; "" (nothing said) is not counted. */
  note(userid: number, atMs: number, input: PressInput): void {
    if (input === "") return;
    const day = new Date(atMs).toISOString().slice(0, 10);
    const key = `${day}|${userid}`;
    let row = this.sums.get(key);
    if (!row) {
      row = { day, userid, clicks: 0, still: 0, taps: 0 };
      this.sums.set(key, row);
    }
    if (input === "t") row.taps++;
    else {
      row.clicks++;
      if (input === "m0") row.still++;
    }
  }

  /** Takes everything counted since the last take. */
  take(): MouseSums[] {
    const rows = [...this.sums.values()];
    this.sums = new Map();
    return rows;
  }

  get size(): number {
    return this.sums.size;
  }
}

export const UPSERT_MOUSE_SQL = `
  INSERT INTO bym.play_mouse (day, userid, clicks, still, taps)
  SELECT v.day, v.userid, v.clicks, v.still, v.taps
    FROM jsonb_to_recordset(?::jsonb) AS v(day date, userid int, clicks int, still int, taps int)
    JOIN bym."user" u ON u.userid = v.userid
  ON CONFLICT (day, userid) DO UPDATE SET
    clicks = play_mouse.clicks + EXCLUDED.clicks,
    still = play_mouse.still + EXCLUDED.still,
    taps = play_mouse.taps + EXCLUDED.taps`;

export const writeMouseSums = async (em: EntityManager, rows: readonly MouseSums[]): Promise<void> => {
  for (let i = 0; i < rows.length; i += CHUNK) {
    await em.getConnection().execute(UPSERT_MOUSE_SQL, [JSON.stringify(rows.slice(i, i + CHUNK))]);
  }
};

// ---- The process's counter ---------------------------------------------------------

let counter: MouseCounter | null = null;
let flushNow: (() => Promise<void>) | null = null;

/** Notes one real action's press; does nothing without a counter (tests, scripts). */
export const noteMousePress = (userid: number, atMs: number, input: PressInput): void => {
  counter?.note(userid, atMs, input);
};

/** Adds this server's counts so far to the database now (the scan calls it first). */
export const flushMouseCounts = async (): Promise<void> => {
  await flushNow?.();
};

/**
 * Starts the counter (`server.ts`): flushes every {@link MOUSE_FLUSH_MS} and
 * returns the stop, which flushes once more. A failed flush is logged and
 * its minute of counts dropped.
 */
export const startMouseCounts = (em: () => EntityManager): (() => Promise<void>) => {
  const mine = new MouseCounter();
  counter = mine;
  let running: Promise<void> | null = null;
  const flush = (): Promise<void> => {
    if (running) return running;
    const run = (async () => {
      try {
        const rows = mine.take();
        if (rows.length) await writeMouseSums(em(), rows);
      } catch (err) {
        logger.warn(`Mouse counts not written: ${err}`);
      }
    })();
    // Cleared once this run ends (an empty one ends at once, before `running` would be set inside it).
    running = run;
    void run.finally(() => {
      if (running === run) running = null;
    });
    return run;
  };
  flushNow = flush;
  const timer = setInterval(() => void flush(), MOUSE_FLUSH_MS);
  return async () => {
    clearInterval(timer);
    await flush();
    if (counter === mine) counter = null;
    flushNow = null;
  };
};

// ---- The report ------------------------------------------------------------------------

/** A player shows in the report's mouse section from this many PC clicks in the day. */
export const MOUSE_REPORT_MIN_CLICKS = 20;

export interface MouseDay {
  readonly userid: number;
  readonly clicks: number;
  readonly still: number;
  readonly taps: number;
}

/** The day's players with at least {@link MOUSE_REPORT_MIN_CLICKS} PC clicks, the stillest first. */
export const readMouseDay = async (em: EntityManager, day: string, limit: number): Promise<{ rows: MouseDay[]; total: number }> => {
  const rows = await em.execute<{ userid: number | string; clicks: number | string; still: number | string; taps: number | string; total: number | string }[]>(
    `SELECT userid, clicks, still, taps, count(*) OVER () AS total FROM bym.play_mouse
      WHERE day = ? AND clicks >= ?
      ORDER BY still::float / clicks DESC, clicks DESC, userid LIMIT ?`,
    [day, MOUSE_REPORT_MIN_CLICKS, limit],
  );
  return {
    rows: rows.map((r) => ({ userid: Number(r.userid), clicks: Number(r.clicks), still: Number(r.still), taps: Number(r.taps) })),
    total: rows.length ? Number(rows[0]!.total) : 0,
  };
};

/** The report's words for one player's day. */
export const mouseWhy = (row: MouseDay): string =>
  `${row.clicks.toLocaleString("en-US")} PC clicks, ${Math.round((row.still / row.clicks) * 100)}% with no mouse movement just before` +
  (row.taps ? ` (and ${row.taps.toLocaleString("en-US")} touch taps, not judged)` : "");
