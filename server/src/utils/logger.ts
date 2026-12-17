import { AsyncLocalStorage } from "node:async_hooks";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  configure,
  getConsoleSink,
  getJsonLinesFormatter,
  getLogger,
  type Sink,
} from "@logtape/logtape";
import { getPrettyFormatter } from "@logtape/pretty";
import { Env } from "../enums/Env.js";
import { retentionConfig } from "../config/RetentionConfig.js";
import { getDailyRotatingFileSink, levelSink, logFileSets, pruneLogFileSets, scrubbedLine } from "./logFiles.js";
import { errorCaptureSink } from "./errorCapture.js";
import { loggerRoutes } from "./loggerRoutes.js";

/**
 * Directory for the JSON log files in production: server/logs, resolved from this
 * file rather than the working directory, so it doesn't depend on where pm2 was
 * started. The file sink does not create it.
 */
export const LOG_DIR = fileURLToPath(new URL("../../logs", import.meta.url));

const isLocal = process.env.ENV === Env.LOCAL;

if (!isLocal) mkdirSync(LOG_DIR, { recursive: true });

/** The log files' name stem: `logs/bymr-2026-10-10.jsonl`. */
export const LOG_BASE = "bymr";

/**
 * Deletes each log file set's old files, then its oldest until the rest fit
 * its size cap (`logFileSets` in `utils/logFiles.ts`: every line 7 days,
 * warnings 30, errors 90). The limits are read on each run. What it did is
 * logged on the next tick, not from inside the file sink that calls it.
 */
const pruneOldLogs = () => {
  const { deleted, failed } = pruneLogFileSets(LOG_DIR, logFileSets(LOG_BASE, retentionConfig()), Date.now());
  if (!deleted.length && !failed.length) return;

  setTimeout(() => {
    if (deleted.length) logger.info("Deleted old log files: {files}", { files: deleted.join(", ") });
    for (const { name, error } of failed) logger.warn("Could not delete old log file {name}: {error}", { name, error });
  }, 0);
};

/**
 * The JSON log files (production only), one daily sink per level set
 * (`logFileSets`). Only the every-line set prunes when its day starts: it
 * gets a line every few seconds, while a day can pass without a warning.
 */
const fileSinks = (): Record<string, Sink> => {
  const jsonLines = getJsonLinesFormatter({ message: "template" });
  return Object.fromEntries(
    logFileSets(LOG_BASE, retentionConfig()).map((set) => [
      set.id,
      levelSink(
        getDailyRotatingFileSink(
          LOG_DIR,
          set.base,
          {
            formatter: set.scrubbed ? scrubbedLine(jsonLines) : jsonLines,
            maxSize: 100 * 1024 * 1024,
            maxFiles: 9,
            nonBlocking: true,
          },
          set.id === "file" ? pruneOldLogs : () => {}
        ),
        set.accepts
      ),
    ])
  );
};

/**
 * Sinks for the current environment.
 *
 * - console: @logtape/pretty everywhere. Locally it also prints each record's
 *   properties. In production it prints one line per record with no word wrap
 *   (pm2 is not a terminal), which is what `pm2 logs` shows; request logs
 *   skip it there ({@link loggerRoutes}). It stays blocking
 *   so a record logged just before process.exit() is never lost.
 * - file, fileWarnings, fileErrors (production only): records as JSON Lines,
 *   message kept as its template, for querying with jq ({@link fileSinks}).
 *   `file` takes every record (`bymr-2026-10-10.jsonl`), `fileWarnings`
 *   warnings (`warnings-...`), `fileErrors` errors and fatal errors
 *   without IP addresses (`errors-...`). A new file starts every UTC day
 *   and rotates at 100 MB, keeping 9 rotated copies (.1 to .9). When a day
 *   starts, and on the first line after boot, `file` runs {@link pruneOldLogs}:
 *   every line is kept 7 days (`LOG_RETENTION_DAYS`), warnings 30, errors 90.
 *   They are non-blocking, so writes are buffered and flushed off the request
 *   path.
 */
const sinks: Record<string, Sink> = isLocal
  ? {
      console: getConsoleSink({ formatter: getPrettyFormatter({ properties: true }) }),
    }
  : {
      console: getConsoleSink({
        formatter: getPrettyFormatter({
          timestamp: "date-time",
          categorySeparator: ".",
          categoryWidth: 10,
          properties: false,
          wordWrap: false,
        }),
      }),
      ...fileSinks(),
    };

/**
 * errorCapture (everywhere): keeps error and fatal records in memory for the
 * owner's dashboard (`utils/errorCapture.ts`); the server moves them into the
 * database every half minute (`services/errors/errorStore.ts`).
 */
sinks.errorCapture = errorCaptureSink;

/**
 * Configure LogTape logging for the application.
 *
 * Enables implicit contexts through AsyncLocalStorage, which the request
 * logging middleware uses to attach requestId, remoteAddr and userAgent to
 * every record emitted while a request is handled.
 *
 * This configuration is executed eagerly at startup and must
 * complete before any logger is used.
 */
await configure({
  contextLocalStorage: new AsyncLocalStorage(),
  sinks,
  loggers: loggerRoutes(isLocal, Object.keys(sinks)),
});

/**
 * Root application logger.
 */
export const logger = getLogger(["bymr"]);
