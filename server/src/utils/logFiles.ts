import { readdirSync, statSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import type { LogLevel, LogRecord, Sink, TextFormatter } from "@logtape/logtape";
import { getRotatingFileSink, type RotatingFileSinkOptions } from "@logtape/file";
import type { RetentionConfig } from "../config/RetentionConfig.js";
import { scrubText } from "../services/errors/errorText.js";

const DAY_MS = 24 * 60 * 60 * 1000;

/** The UTC date of a moment, `YYYY-MM-DD`. */
export const utcDay = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

/** The live log file for one UTC day, e.g. `bymr-2026-10-10.jsonl`. */
export const dayFileName = (base: string, day: string): string => `${base}-${day}.jsonl`;

/** One file in the log directory that belongs to these logs. */
interface LogFile {
  name: string;
  /** The UTC day in its name; null for a file from before day files (`bymr.jsonl`, `bymr.jsonl.3`). */
  day: string | null;
  /** 0 for the live file, n for its nth rotated copy (`.n`), which is older. */
  copy: number;
  size: number;
  mtimeMs: number;
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The log files in `dir` named for `base`; anything else there is left alone. */
const listLogFiles = (dir: string, base: string): LogFile[] => {
  const dayFile = new RegExp(`^${escape(base)}-(\\d{4}-\\d{2}-\\d{2})\\.jsonl(?:\\.(\\d+))?$`);
  const legacyFile = new RegExp(`^${escape(base)}\\.jsonl(?:\\.(\\d+))?$`);
  const files: LogFile[] = [];

  for (const name of readdirSync(dir)) {
    const dayMatch = dayFile.exec(name);
    const legacyMatch = dayMatch ? null : legacyFile.exec(name);
    if (!dayMatch && !legacyMatch) continue;

    const { size, mtimeMs } = statSync(join(dir, name));
    files.push(
      dayMatch
        ? { name, day: dayMatch[1]!, copy: Number(dayMatch[2] ?? 0), size, mtimeMs }
        : { name, day: null, copy: Number(legacyMatch![1] ?? 0), size, mtimeMs }
    );
  }
  return files;
};

export interface PruneOptions {
  /** The file name's stem, `bymr` for `bymr-2026-10-10.jsonl`. */
  base: string;
  /** Files whose lines may be older than this many days are deleted. */
  maxAgeDays: number;
  /** After the age limit, the oldest files go until the rest fit in this many bytes. */
  maxTotalBytes: number;
  now: number;
}

export interface PruneResult {
  deleted: string[];
  /** Files that could not be deleted, with why. */
  failed: { name: string; error: unknown }[];
}

/**
 * Deletes old log files of one set ({@link logFileSets}; the Privacy Policy
 * keeps logs with IP addresses for up to 30 days, `config/RetentionConfig.ts`).
 *
 * - Age: a day file goes once its day began `maxAgeDays` ago, so no line in
 *   it is older than the limit. A file from before day files goes once it was
 *   last written that long ago.
 * - Size: then, oldest first, files go until the rest fit in `maxTotalBytes`.
 *
 * Today's live file is never deleted: the sink holds it open.
 *
 * @returns {PruneResult} What was deleted and what could not be.
 */
export const pruneLogFiles = (dir: string, { base, maxAgeDays, maxTotalBytes, now }: PruneOptions): PruneResult => {
  const result: PruneResult = { deleted: [], failed: [] };
  const oldestKept = now - maxAgeDays * DAY_MS;
  const liveName = dayFileName(base, utcDay(now));

  const remove = (file: LogFile): boolean => {
    try {
      unlinkSync(join(dir, file.name));
      result.deleted.push(file.name);
      return true;
    } catch (error) {
      result.failed.push({ name: file.name, error });
      return false;
    }
  };

  const tooOld = (file: LogFile) =>
    file.day === null ? file.mtimeMs <= oldestKept : Date.parse(`${file.day}T00:00:00Z`) <= oldestKept;

  // Oldest first: legacy files, then by day, and within a day the highest copy first.
  const files = listLogFiles(dir, base)
    .filter((file) => file.name !== liveName)
    .sort((a, b) => {
      if (a.day !== b.day) return a.day === null ? -1 : b.day === null ? 1 : a.day < b.day ? -1 : 1;
      return b.copy - a.copy;
    });

  const kept = files.filter((file) => !(tooOld(file) && remove(file)));

  let total = kept.reduce((sum, file) => sum + file.size, 0);
  try {
    total += statSync(join(dir, liveName)).size;
  } catch {
    // No line logged today yet.
  }

  for (const file of kept) {
    if (total <= maxTotalBytes) break;
    if (remove(file)) total -= file.size;
  }

  return result;
};

/**
 * A file sink that starts a new file every UTC day (`bymr-2026-10-10.jsonl`),
 * each rotating by size like `getRotatingFileSink` (`.1` to `.n`), so a day's
 * lines can be deleted as a whole once they are old enough. `onNewDay` runs
 * when the first record of a new day arrives, once the day's file is open and
 * before that record is written; the logger prunes old files there.
 *
 * @param {string} dir - The log directory. It must exist.
 * @param {string} base - The file name's stem.
 * @param {RotatingFileSinkOptions} options - Each day's size rotation and formatting.
 * @param {(day: string) => void} onNewDay - Called with the new day, `YYYY-MM-DD`.
 * @returns {Sink & AsyncDisposable} The sink; disposing it flushes and closes the day's file.
 */
export const getDailyRotatingFileSink = (
  dir: string,
  base: string,
  options: RotatingFileSinkOptions & { nonBlocking: true },
  onNewDay: (day: string) => void
): Sink & AsyncDisposable => {
  let day: string | null = null;
  let current: (Sink & AsyncDisposable) | null = null;
  const closing = new Set<Promise<void>>();

  const close = (sink: Sink & AsyncDisposable) => {
    const done = Promise.resolve(sink[Symbol.asyncDispose]()).catch(() => {});
    closing.add(done);
    void done.finally(() => closing.delete(done));
  };

  const sink = (record: LogRecord) => {
    const recordDay = utcDay(record.timestamp);

    // Only forwards: a record stamped just before midnight but written just
    // after stays in the new day's file rather than reopening yesterday's.
    if (!current || day === null || recordDay > day) {
      const previous = current;
      day = recordDay;
      // The non-blocking overload, which TypeScript does not pick for a typed options object.
      current = getRotatingFileSink(join(dir, dayFileName(base, day)), options) as unknown as Sink & AsyncDisposable;
      if (previous) close(previous);
      // After the switch, so anything `onNewDay` logs goes to the new file.
      onNewDay(day);
    }

    current!(record);
  };

  return Object.assign(sink, {
    [Symbol.asyncDispose]: async () => {
      if (current) close(current);
      current = null;
      await Promise.all(closing);
    },
  });
};

const MB = 1024 * 1024;

/**
 * One set of day files ({@link getDailyRotatingFileSink}): which levels go in
 * it, how long its files stay and how much room they may take.
 */
export interface LogFileSet {
  /** The sink's name in the logger setup (`utils/logger.ts`). */
  readonly id: string;
  /** The file name's stem: `errors` for `errors-2026-12-17.jsonl`. */
  readonly base: string;
  readonly accepts: (level: LogLevel) => boolean;
  readonly keepDays: number;
  readonly maxTotalBytes: number;
  /** Lines lose IP addresses and browser details before they are written ({@link scrubbedLine}). */
  readonly scrubbed: boolean;
}

/**
 * The server's log files by level (owner, 17 Dec 2026, desk card server-tidy1):
 *
 * - `bymr-YYYY-MM-DD.jsonl`: every line, as before, so everything that reads
 *   the logs (the dashboard's backfill, the grep recipes in the code) works
 *   unchanged. `LOG_RETENTION_DAYS`, 7 days; up to 6 GB (a busy day is about
 *   450 MB).
 * - `warnings-YYYY-MM-DD.jsonl`: warnings only, `WARN_LOG_RETENTION_DAYS`,
 *   30 days. They keep IP addresses, which the Privacy Policy allows for 30 days.
 * - `errors-YYYY-MM-DD.jsonl`: errors and fatal errors,
 *   `ERROR_LOG_RETENTION_DAYS`, 90 days, scrubbed of IP addresses, browser
 *   details, email addresses and tokens, so they may outlive the 30 days.
 *
 * Warnings and errors are also in the first set while it keeps them, so a
 * recent error can still be read next to the requests around it. The two
 * smaller sets' names do not start with `bymr-`, so `grep ... logs/bymr-*.jsonl*`
 * reads every line once.
 */
export const logFileSets = (
  base: string,
  retention: Pick<RetentionConfig, "logDays" | "warnLogDays" | "errorLogDays">
): LogFileSet[] => [
  { id: "file", base, accepts: () => true, keepDays: retention.logDays, maxTotalBytes: 6 * 1024 * MB, scrubbed: false },
  {
    id: "fileWarnings",
    base: "warnings",
    accepts: (level) => level === "warning",
    keepDays: retention.warnLogDays,
    maxTotalBytes: 512 * MB,
    scrubbed: false,
  },
  {
    id: "fileErrors",
    base: "errors",
    accepts: (level) => level === "error" || level === "fatal",
    keepDays: retention.errorLogDays,
    maxTotalBytes: 512 * MB,
    scrubbed: true,
  },
];

/** Record properties that name a player's connection, left out of scrubbed lines. */
const CONNECTION_PROPERTIES = new Set(["remoteAddr", "userAgent", "ip"]);

/**
 * A formatter for lines kept past the Privacy Policy's 30 days for IP
 * addresses: the record's connection details (`remoteAddr`, `userAgent`) are
 * left out, and the written line is scrubbed of anything else that looks like
 * an IP address, email address or token (`services/errors/errorText.ts`).
 */
export const scrubbedLine =
  (format: TextFormatter): TextFormatter =>
  (record: LogRecord) => {
    const properties = Object.fromEntries(
      Object.entries(record.properties).filter(([key]) => !CONNECTION_PROPERTIES.has(key))
    );
    // The formatter ends each line with a line break, which scrubText keeps.
    return scrubText(format({ ...record, properties }));
  };

/** A sink that passes on only the records of the levels `accepts` takes, and disposes the sink it wraps. */
export const levelSink = (sink: Sink & AsyncDisposable, accepts: (level: LogLevel) => boolean): Sink & AsyncDisposable =>
  Object.assign(
    (record: LogRecord) => {
      if (accepts(record.level)) sink(record);
    },
    { [Symbol.asyncDispose]: () => sink[Symbol.asyncDispose]() }
  );

/** Prunes every set ({@link pruneLogFiles}) with its own age and size limits. */
export const pruneLogFileSets = (dir: string, sets: readonly LogFileSet[], now: number): PruneResult => {
  const result: PruneResult = { deleted: [], failed: [] };
  for (const set of sets) {
    const one = pruneLogFiles(dir, { base: set.base, maxAgeDays: set.keepDays, maxTotalBytes: set.maxTotalBytes, now });
    result.deleted.push(...one.deleted);
    result.failed.push(...one.failed);
  }
  return result;
};
