import type { EntityManager } from "@mikro-orm/postgresql";

import { REPORTERS_KEPT, takeCapturedErrors, type ErrorReporter } from "../../utils/errorCapture.js";
import { logger } from "../../utils/logger.js";
import { noteServerErrors } from "../alerts/errorRate.js";
import { noteErrors, type ErrorSource } from "../stats/activity.js";
import { errorShape, isThirdPartyError } from "./errorText.js";
import { foldKey, foldTitle, sortError, type ErrorBucket, type ErrorLevel } from "./errorSort.js";

/**
 * Errors for the owner's dashboard (`bym.app_error`, migration
 * `20261023_CreateDashboardTables.ts`): browser errors the web client sends
 * on its own (`controllers/errors/clientErrors.ts`) and the server's own
 * error log lines (`utils/errorCapture.ts`, moved in by
 * {@link startServerErrorFlush}).
 *
 * One row per kind of error (`errorText.ts`: same source, message and place,
 * numbers and build hashes aside) with how many times it happened and when
 * it was first and last seen. The words are scrubbed of emails, addresses
 * and tokens before they get here. What is kept about players: a few recent
 * account numbers ({@link USERIDS_KEPT}), and in `bym.app_error_reporter`
 * (migration `20261103_CreateAppErrorReporterTable.ts`) the last few senders
 * of each kind ({@link REPORTERS_KEPT}): account number and name when signed
 * in, and address, as the server read them from the request, never from what
 * the request says. They are shown only on the owner's dashboard; a sender
 * goes {@link ERROR_RETENTION_DAYS} days after it last hit the error, and with
 * its account when the account is deleted.
 *
 * At most {@link ERROR_GROUPS_MAX} kinds are kept: when full, new kinds are
 * dropped and only the ones already there keep counting. The daily clean-up
 * (`services/privacy/retention.ts`) deletes kinds not seen for
 * {@link ERROR_RETENTION_DAYS} days.
 */

export const ERROR_GROUPS_MAX = 5000;
export const ERROR_RETENTION_DAYS = 30;
export const USERIDS_KEPT = 5;
const COUNT_MAX = 2_147_483_647;

/** One kind of error to add, already cleaned (`errorText.ts`). */
export interface ErrorEntry {
  readonly source: ErrorSource;
  readonly fingerprint: string;
  readonly message: string;
  readonly place: string;
  readonly stack: string;
  readonly count: number;
  readonly at: Date;
  readonly gameVersion?: string;
  readonly screen?: string;
  readonly userid?: number | null;
  /** `info` for a graphics fallback the game handled (`errorSort.ts`); `error` when left out. */
  readonly level?: ErrorLevel;
  /** Who hit it (`utils/errorCapture.ts`), most recent first. */
  readonly reporters?: readonly ErrorReporter[];
}

/** Adds the kind's senders, keeping only its {@link REPORTERS_KEPT} most recent. */
const recordReporters = async (em: EntityManager, errorId: number | string, reporters: readonly ErrorReporter[]): Promise<void> => {
  if (reporters.length === 0) return;
  for (const reporter of reporters.slice(0, REPORTERS_KEPT)) {
    await em.execute(
      `INSERT INTO bym.app_error_reporter AS r (error_id, userid, username, ip, last_seen)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (error_id, userid, ip) DO UPDATE SET
         username  = EXCLUDED.username,
         last_seen = GREATEST(r.last_seen, EXCLUDED.last_seen)`,
      [errorId, reporter.userid ?? 0, reporter.username.slice(0, 64), reporter.ip.slice(0, 64), reporter.at]
    );
  }
  await em.execute(
    `DELETE FROM bym.app_error_reporter WHERE error_id = ? AND id NOT IN (
       SELECT id FROM bym.app_error_reporter WHERE error_id = ? ORDER BY last_seen DESC, id DESC LIMIT ${REPORTERS_KEPT})`,
    [errorId, errorId]
  );
};

/**
 * Adds each entry to its kind's row, making the row when there is room.
 * Returns how many entries were kept (counted or added).
 */
export const recordErrors = async (em: EntityManager, entries: readonly ErrorEntry[]): Promise<number> => {
  let kept = 0;
  for (const entry of entries) {
    const count = Math.min(COUNT_MAX, Math.max(1, Math.floor(entry.count) || 1));
    const userids = entry.userid ? `{${entry.userid}}` : "{}";
    const rows = await em.execute<{ id: number | string }[]>(
      `INSERT INTO bym.app_error AS e
         (source, fingerprint, message, place, stack, count, first_seen, last_seen, game_version, screen, userids, level)
       SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?::int[], ?
        WHERE EXISTS (SELECT 1 FROM bym.app_error WHERE fingerprint = ?)
           OR (SELECT count(*) FROM bym.app_error) < ?
       ON CONFLICT (fingerprint) DO UPDATE SET
         count        = LEAST(e.count::bigint + EXCLUDED.count, ${COUNT_MAX})::integer,
         last_seen    = GREATEST(e.last_seen, EXCLUDED.last_seen),
         message      = EXCLUDED.message,
         level        = EXCLUDED.level,
         stack        = CASE WHEN e.stack = '' THEN EXCLUDED.stack ELSE e.stack END,
         game_version = CASE WHEN EXCLUDED.game_version <> '' THEN EXCLUDED.game_version ELSE e.game_version END,
         screen       = CASE WHEN EXCLUDED.screen <> '' THEN EXCLUDED.screen ELSE e.screen END,
         userids      = CASE WHEN EXCLUDED.userids <@ e.userids THEN e.userids
                             ELSE (EXCLUDED.userids || array_remove(e.userids, EXCLUDED.userids[1]))[1:${USERIDS_KEPT}] END
       RETURNING id`,
      [
        entry.source,
        entry.fingerprint,
        entry.message,
        entry.place,
        entry.stack,
        count,
        entry.at,
        entry.at,
        entry.gameVersion ?? "",
        entry.screen ?? "",
        userids,
        entry.level ?? "error",
        entry.fingerprint,
        ERROR_GROUPS_MAX,
      ]
    );
    if (rows.length === 0) continue;
    kept += 1;
    await recordReporters(em, rows[0]!.id, entry.reporters ?? []);
  }
  return kept;
};

/** One version of a folded group: a message (and place) that folded in, with its own total. */
export interface ErrorVersion {
  readonly message: string;
  readonly place: string;
  readonly count: number;
  readonly lastSeen: string;
}

/**
 * One group on the dashboard: one kind of error, or several near-copies of
 * one message folded together (`errorSort.ts`), with their total.
 */
export interface ErrorGroup {
  /** The stored kind it is shown by: its most frequent. */
  readonly id: number;
  readonly source: ErrorSource;
  /** Which list it is in (`errorSort.ts`): Needs action, Watch or Noise. */
  readonly bucket: ErrorBucket;
  /** Why it is in that list, in plain words. */
  readonly why: string;
  /** `info` when every kind in it is a graphics fallback the game handled. */
  readonly level: ErrorLevel;
  /** The group's title: what its near-copies share. */
  readonly message: string;
  readonly place: string;
  readonly stack: string;
  /** All the near-copies together. */
  readonly count: number;
  readonly firstSeen: string;
  readonly lastSeen: string;
  readonly gameVersion: string;
  readonly screen: string;
  readonly userids: readonly number[];
  /** The last few senders, newest first: owner's dashboard only (their addresses go nowhere else). */
  readonly reporters: readonly ErrorGroupReporter[];
  /** A browser error whose stack names none of the game's own code (an extension, an injected script). */
  readonly thirdParty: boolean;
  /** How many stored kinds folded in (1: not folded). */
  readonly kinds: number;
  /** The different messages that folded in, most frequent first (at most {@link VERSIONS_SHOWN}). */
  readonly versions: readonly ErrorVersion[];
  /** How many different versions there are in all. */
  readonly versionCount: number;
}

export interface ErrorGroupReporter {
  readonly userid: number | null;
  readonly username: string;
  readonly ip: string;
  readonly lastSeen: string;
}

export interface ErrorListQuery {
  readonly source?: ErrorSource;
  /** Only this list; all three when left out. */
  readonly bucket?: ErrorBucket;
  /** `last` (newest first, the default) or `count` (most frequent first). */
  readonly sort?: "last" | "count";
  /** Only kinds seen since this time. */
  readonly since?: Date;
  readonly limit?: number;
}

/** Groups and reports in one list. */
export interface BucketCount {
  groups: number;
  reports: number;
}

/** Each source's three lists, counted after folding. */
export type BucketTotals = Record<ErrorSource, Record<ErrorBucket, BucketCount>>;

/** Versions listed per group. */
export const VERSIONS_SHOWN = 20;
/** Account numbers listed per folded group. */
const GROUP_USERIDS_MAX = 20;
/** What of a stack the sorting reads (the game's file names and a page report's detail come first). */
const SORT_STACK_CHARS = 600;

interface ErrorRow {
  id: number | string;
  source: ErrorSource;
  level: ErrorLevel | null;
  message: string;
  place: string;
  stack: string;
  count: number | string;
  first_seen: Date | string;
  last_seen: Date | string;
  game_version: string;
  screen: string;
  userids: number[] | string | null;
}

interface ReporterRow {
  error_id: number | string;
  userid: number | string;
  username: string;
  ip: string;
  last_seen: Date | string;
}

/** Postgres arrays may come back as `{1,2}` text, depending on the driver's mood. */
const idsOf = (raw: ErrorRow["userids"]): number[] => {
  if (Array.isArray(raw)) return raw.map(Number);
  if (typeof raw === "string") return raw.replace(/[{}]/g, "").split(",").filter(Boolean).map(Number);
  return [];
};

const iso = (raw: Date | string): string => new Date(raw).toISOString();

/**
 * A version's words: a graphics entry without its bracketed details, cut to
 * the graphics card (`Graphics: picture did not load: monsters/fly_4.png |
 * gpu Mali-G52`); anything else as stored. The place loses its query
 * (Facebook's `?fbclid=...`).
 */
const versionOf = (message: string, place: string): { message: string; place: string } => {
  const parts = message.split(" | ");
  const text = message.startsWith("Graphics: ")
    ? [parts[0]!.replace(/\s*\([^()]*\)/g, "").replace(/\s*\([^()]*\)/g, "").trim(), parts.find((p) => p.startsWith("gpu "))]
        .filter(Boolean)
        .join(" | ")
    : message;
  return { message: text, place: place.replace(/[?#].*$/, "") };
};

/** One stored kind, sorted (`errorSort.ts`). */
interface Sorted {
  readonly row: ErrorRow;
  readonly count: number;
  readonly lastSeen: number;
  readonly bucket: ErrorBucket;
  readonly why: string;
  readonly key: string;
}

const emptyTotals = (): BucketTotals => {
  const zero = (): Record<ErrorBucket, BucketCount> => ({
    action: { groups: 0, reports: 0 },
    watch: { groups: 0, reports: 0 },
    noise: { groups: 0, reports: 0 },
  });
  return { browser: zero(), server: zero() };
};

/**
 * The dashboard's error list: every kept kind sorted into Needs action, Watch
 * or Noise and folded with its near-copies (`errorSort.ts`), then the groups
 * of the asked list, newest or most frequent first (at most 200), and each
 * source's lists counted. Nothing is left out for being noise: Noise is a list
 * like the others.
 */
export const readErrorList = async (
  em: EntityManager,
  query: ErrorListQuery = {}
): Promise<{ groups: ErrorGroup[]; buckets: BucketTotals }> => {
  const limit = Math.min(200, Math.max(1, Math.floor(query.limit ?? 100) || 100));
  const rows = await em.execute<ErrorRow[]>(
    `SELECT id, source, level, message, place, left(stack, ${SORT_STACK_CHARS}) AS stack, count, first_seen, last_seen,
            game_version, screen, userids
       FROM bym.app_error ${query.since ? "WHERE last_seen >= ?" : ""}`,
    query.since ? [query.since] : []
  );

  const folds = new Map<string, Sorted[]>();
  for (const row of rows) {
    const { bucket, why } = sortError({
      source: row.source,
      level: row.level === "info" ? "info" : "error",
      message: row.message,
      place: row.place,
      stack: row.stack ?? "",
    });
    const sorted: Sorted = {
      row,
      count: Number(row.count),
      lastSeen: new Date(row.last_seen).getTime(),
      bucket,
      why,
      key: foldKey(row.source, bucket, row.message),
    };
    const fold = folds.get(sorted.key);
    if (fold) fold.push(sorted);
    else folds.set(sorted.key, [sorted]);
  }

  const buckets = emptyTotals();
  for (const fold of folds.values()) {
    const { row, bucket } = fold[0]!;
    const total = buckets[row.source][bucket];
    total.groups += 1;
    total.reports += fold.reduce((sum, s) => sum + s.count, 0);
  }

  const total = (fold: Sorted[]): number => fold.reduce((sum, s) => sum + s.count, 0);
  const newest = (fold: Sorted[]): number => Math.max(...fold.map((s) => s.lastSeen));
  const picked = [...folds.values()]
    .filter((fold) => (!query.source || fold[0]!.row.source === query.source) && (!query.bucket || fold[0]!.bucket === query.bucket))
    .map((fold) => ({ fold, total: total(fold), newest: newest(fold) }))
    .sort((a, b) =>
      query.sort === "count"
        ? b.total - a.total || b.newest - a.newest
        : b.newest - a.newest || b.total - a.total
    )
    .slice(0, limit);
  if (picked.length === 0) return { groups: [], buckets };

  // Each group is shown by its most frequent kind (the newest on a tie): its whole stack, and the
  // senders of every kind in it.
  const heads = picked.map(({ fold }) =>
    fold.reduce((best, s) => (s.count > best.count || (s.count === best.count && s.lastSeen > best.lastSeen) ? s : best))
  );
  const allIds = picked.flatMap(({ fold }) => fold.map((s) => Number(s.row.id)));
  const marks = (ids: readonly unknown[]) => ids.map(() => "?").join(", ");
  const headIds = heads.map((s) => Number(s.row.id));
  const stacks = new Map(
    (await em.execute<{ id: number | string; stack: string }[]>(`SELECT id, stack FROM bym.app_error WHERE id IN (${marks(headIds)})`, headIds)).map(
      (r) => [Number(r.id), r.stack ?? ""]
    )
  );
  const reporterRows = await em.execute<ReporterRow[]>(
    `SELECT error_id, userid, username, ip, last_seen FROM bym.app_error_reporter
      WHERE error_id IN (${marks(allIds)}) ORDER BY last_seen DESC, id DESC`,
    allIds
  );
  const reportersById = new Map<number, ReporterRow[]>();
  for (const r of reporterRows) {
    const id = Number(r.error_id);
    const list = reportersById.get(id);
    if (list) list.push(r);
    else reportersById.set(id, [r]);
  }

  const groups = picked.map(({ fold, total: count, newest: lastSeen }, i): ErrorGroup => {
    const head = heads[i]!;
    const byTime = [...fold].sort((a, b) => b.lastSeen - a.lastSeen);
    const latest = byTime[0]!.row;

    const userids: number[] = [];
    for (const s of byTime) for (const id of idsOf(s.row.userids)) if (!userids.includes(id)) userids.push(id);

    const seen = new Set<string>();
    const reporters = fold
      .flatMap((s) => reportersById.get(Number(s.row.id)) ?? [])
      .sort((a, b) => new Date(b.last_seen).getTime() - new Date(a.last_seen).getTime())
      .filter((r) => {
        const who = `${Number(r.userid)}\n${r.ip}`;
        if (seen.has(who)) return false;
        seen.add(who);
        return true;
      })
      .slice(0, REPORTERS_KEPT)
      .map((r) => ({ userid: Number(r.userid) || null, username: r.username ?? "", ip: r.ip ?? "", lastSeen: iso(r.last_seen) }));

    const versions = new Map<string, { message: string; place: string; count: number; lastSeen: number }>();
    for (const s of fold) {
      const version = versionOf(s.row.message, s.row.place);
      const key = `${errorShape(version.message)}\n${errorShape(version.place)}`;
      const known = versions.get(key);
      if (known) {
        known.count += s.count;
        known.lastSeen = Math.max(known.lastSeen, s.lastSeen);
      } else versions.set(key, { ...version, count: s.count, lastSeen: s.lastSeen });
    }

    const stack = stacks.get(Number(head.row.id)) ?? head.row.stack ?? "";
    return {
      id: Number(head.row.id),
      source: head.row.source,
      bucket: head.bucket,
      why: head.why,
      level: fold.every((s) => s.row.level === "info") ? "info" : "error",
      message: fold.length > 1 ? foldTitle(head.row.message) : head.row.message,
      place: head.row.place,
      stack,
      count,
      firstSeen: iso(new Date(Math.min(...fold.map((s) => new Date(s.row.first_seen).getTime())))),
      lastSeen: iso(new Date(lastSeen)),
      gameVersion: latest.game_version || (byTime.find((s) => s.row.game_version)?.row.game_version ?? ""),
      screen: latest.screen || (byTime.find((s) => s.row.screen)?.row.screen ?? ""),
      userids: userids.slice(0, fold.length > 1 ? GROUP_USERIDS_MAX : USERIDS_KEPT),
      reporters,
      thirdParty: head.row.source === "browser" && isThirdPartyError(head.row.place, stack, head.row.message),
      kinds: fold.length,
      versions:
        versions.size > 1
          ? [...versions.values()]
              .sort((a, b) => b.count - a.count || b.lastSeen - a.lastSeen)
              .slice(0, VERSIONS_SHOWN)
              .map((v) => ({ message: v.message, place: v.place, count: v.count, lastSeen: iso(new Date(v.lastSeen)) }))
          : [],
      versionCount: versions.size,
    };
  });
  return { groups, buckets };
};

/** The groups alone ({@link readErrorList}). */
export const listErrors = async (em: EntityManager, query: ErrorListQuery = {}): Promise<ErrorGroup[]> =>
  (await readErrorList(em, query)).groups;

/** How many kinds are kept, per source, and the total count of each. */
export const errorTotals = async (
  em: EntityManager
): Promise<Record<ErrorSource, { kinds: number; occurrences: number }>> => {
  const rows = await em.execute<{ source: ErrorSource; kinds: number | string; occurrences: number | string }[]>(
    `SELECT source, count(*) AS kinds, coalesce(sum(count), 0) AS occurrences FROM bym.app_error GROUP BY source`
  );
  const totals = { browser: { kinds: 0, occurrences: 0 }, server: { kinds: 0, occurrences: 0 } };
  for (const row of rows) totals[row.source] = { kinds: Number(row.kinds), occurrences: Number(row.occurrences) };
  return totals;
};

/** How often caught server errors are moved into the table. */
export const SERVER_ERROR_FLUSH_MS = 30_000;

/**
 * Moves the server errors the logger caught (`utils/errorCapture.ts`) into
 * the table once. A failure is a warning (never caught again as an error)
 * and loses only that half minute's errors.
 */
export const flushServerErrors = async (em: EntityManager): Promise<number> => {
  const { entries, dropped } = takeCapturedErrors();
  const occurrences = entries.reduce((sum, entry) => sum + entry.count, 0) + dropped;
  // The "sudden jump in errors" alert (`services/alerts/errorRate.ts`) counts
  // every flush, an empty one too, so its check runs from the first flush.
  noteServerErrors(occurrences);
  if (entries.length === 0 && dropped === 0) return 0;
  noteErrors("server", occurrences);
  try {
    return await recordErrors(
      em,
      entries.map((entry) => ({
        ...entry,
        source: "server" as const,
        at: new Date(entry.at),
        userid: entry.reporters.find((r) => r.userid !== null)?.userid ?? null,
      }))
    );
  } catch (err) {
    logger.warn(`Dashboard: ${entries.length} kind(s) of server error could not be saved: ${err}`);
    return 0;
  }
};

/** Starts the half-minute flush (`server.ts`). Returns the stop function. */
export const startServerErrorFlush = (em: EntityManager): (() => void) => {
  let running = false;
  const timer = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      await flushServerErrors(em.fork());
    } finally {
      running = false;
    }
  }, SERVER_ERROR_FLUSH_MS);
  return () => clearInterval(timer);
};
