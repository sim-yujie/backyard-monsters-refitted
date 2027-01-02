import type { EntityManager } from "@mikro-orm/core";
import { Notification, type NotificationKind } from "../../database/models/notification.model.js";
import { Save } from "../../database/models/save.model.js";
import { BaseType } from "../../enums/Base.js";
import { logger } from "../../utils/logger.js";
import { signalFinished } from "../radio/signal.js";
import { noteRadioSeen } from "../radio/state.js";
import { mutedSetOf, NOTIFICATION_CATEGORIES, visibleEntries, type MutableCategory } from "./notificationCategories.js";

/**
 * The yard's notification list behind the bell (issue #257; owner decisions
 * 2026-10-04 on the issue).
 *
 * The yard used to announce what the catch-up finished with toasts: one per
 * kind of job in each yard answer, and one "While you were away" toast for
 * everything the owner's yard load finished (`web/src/ui/yard/JobNotices.ts`).
 * The same events are now written here instead, by the server, the moment the
 * catch-up finishes them, so they wait for the player on any device:
 *
 * - a yard answer (`yardRoute`) writes one `jobs` row per kind of job its
 *   catch-up finished, in the order each kind first finished, hatches left out
 *   (a busy yard hatches every few seconds; the toasts left them out too);
 * - the owner's build-mode `/base/load` writes one `away` row with everything
 *   its catch-up finished, hatches and the outpost and yard-attack notices
 *   included (`baseLoad.ts`).
 *
 * Each row keeps the catch-up's `completed` entries as they were, and the
 * client words them as the toasts did. `baseid` is the outpost or the Inferno
 * yard they finished on, null for the main yard, so a click selects a
 * building only in its own yard; the list marks the Inferno's `inferno: true`
 * ({@link withInfernoYard}), so the Notice Board names it.
 *
 * The list keeps the newest {@link NOTIFICATION_LIMIT} per player and nothing
 * older than {@link NOTIFICATION_MAX_AGE_MS}: every write prunes, and every
 * read leaves out what is too old. Every query names the player, so no one
 * reads or marks another player's rows.
 *
 * **Categories turned off** (owner 11 Nov 2026, `notificationCategories.ts`,
 * `user.notifications_off`): a muted entry is still written but never shown.
 * The list and the bell's count leave out the muted entries of each row, and
 * a row with nothing left; a row written with nothing the player wants is
 * written already read, so it never lights the bell. Turning a category back
 * on brings its last week back into the list, quietly. The prune keeps the
 * newest 20 rows the player can see and, apart, the newest 20 they cannot,
 * so a noisy muted category never pushes the rows they want out of the list.
 * A player with nothing muted (the default) takes the plain queries below.
 *
 * **Joined rows** (owner, desk 18 Dec 2026, Alerts "C Digest", server=yes):
 * a busy yard finishes a repair or an upgrade every few minutes, and each
 * yard answer wrote its own row, so the 20 rows filled with near-identical
 * "Repair finished" ones. A live answer's batch now joins the player's newest
 * unread `jobs` row of the same kind of job on the same yard written in the
 * last hour ({@link JOIN_WINDOW_MS}): its entries are added to that row's and
 * the row moves to now. A read row, another yard, another kind of job, an
 * attack, or a row older than an hour gets a new row, as before.
 *
 * **Running rows** ({@link recordRunning}): Monster Dominion's attacks on
 * outposts come by the dozen, so one entry counts them until it is read.
 */

/** The most rows a player keeps. */
export const NOTIFICATION_LIMIT = 20;

/** The oldest a row may be: 7 days. */
export const NOTIFICATION_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/** How recent the newest row of a kind must be for a live batch to join it: an hour. */
export const JOIN_WINDOW_MS = 60 * 60 * 1000;

/** The kinds of job a live batch may join on: everything but the attacks, each of which is told on its own. */
const JOINABLE_JOBS: ReadonlySet<string> = new Set(
  NOTIFICATION_CATEGORIES.filter((category) => category.id !== "attacks").flatMap((category) => [...category.jobKinds]),
);

/** The one kind of job every entry of a batch or row is, or null for none, mixed or unknown entries. */
export const soleJobKind = (jobs: readonly unknown[]): string | null => {
  const kinds = new Set(jobs.map((job) => (job as Partial<JobLike> | null)?.kind));
  const [kind] = kinds;
  return kinds.size === 1 && typeof kind === "string" ? kind : null;
};

/** The kind of a hatch entry (`catchUpMonsters.ts`), which a yard answer's toasts never showed. */
const HATCH = "hatch";

/** A `completed` entry, as far as the list reads one. */
export interface JobLike {
  kind: string;
}

/** One notification as the client gets it. */
export interface NotificationView {
  id: number;
  kind: NotificationKind;
  /** The outpost or the Inferno yard it is about; null for the main yard. */
  baseid: string | null;
  /** Set when `baseid` is the player's Inferno yard ({@link withInfernoYard}). */
  inferno?: true;
  /** Unix seconds it was written. */
  at: number;
  read: boolean;
  jobs: unknown[];
}

/**
 * A yard answer's `completed` as rows: one list per kind, in the order each
 * kind first appears, hatches left out. Empty when nothing is left.
 */
export const liveBatches = (completed: readonly JobLike[]): JobLike[][] => {
  const byKind = new Map<string, JobLike[]>();
  for (const job of completed) {
    if (job.kind === HATCH) continue;
    const list = byKind.get(job.kind) ?? [];
    list.push(job);
    byKind.set(job.kind, list);
  }
  return [...byKind.values()];
};

/** A load's `completed` as rows: all of it in one, or none when it is empty. */
export const awayBatches = (completed: readonly JobLike[]): JobLike[][] =>
  completed.length === 0 ? [] : [[...completed]];

/**
 * One statement on the caller's own transaction, if it is in one. An
 * achievement paid under the main row's lock writes its bell row there: a
 * plain `getConnection().execute` took a second connection while holding the
 * first, so as many paying loads at once as the pool has connections all
 * waited for each other.
 */
const run = (em: EntityManager, sql: string, params: unknown[], method: "all" | "run" = "all"): Promise<unknown> =>
  em.getConnection().execute(sql, params, method, em.getTransactionContext?.());

const cutoffOf = (now: Date): Date => new Date(now.getTime() - NOTIFICATION_MAX_AGE_MS);

/**
 * The categories the player turned off (`user.notifications_off`): none for
 * a player who never changed it, or a row that is not there.
 */
export const mutedCategories = async (em: EntityManager, userid: number): Promise<ReadonlySet<MutableCategory>> => {
  const rows: unknown = await run(em, `SELECT "notifications_off" FROM "bym"."user" WHERE "userid" = ?`, [userid]);
  const first = Array.isArray(rows) ? (rows[0] as { notifications_off?: unknown } | undefined) : undefined;
  return mutedSetOf(first?.notifications_off);
};

/** Whether a row shows anything once the muted entries are left out; a row with no entries always shows. */
const showsAnything = (kind: string, jobs: unknown, muted: ReadonlySet<string>): boolean => {
  const entries = Array.isArray(jobs) ? jobs : [];
  return entries.length === 0 || visibleEntries(kind, entries, muted).length > 0;
};

/**
 * Drops the player's rows older than 7 days and all but their newest 20; with
 * categories turned off, all but the newest 20 they can see and the newest 20
 * they cannot.
 *
 * @param em - Any entity manager; the deletes run as they are called.
 * @param muted - The player's muted categories, when the caller has read them.
 */
export const pruneNotifications = async (
  em: EntityManager,
  userid: number,
  now: Date = new Date(),
  muted?: ReadonlySet<string>,
): Promise<void> => {
  await em.nativeDelete(Notification, { userid, created_at: { $lt: cutoffOf(now) } });
  const off = muted ?? (await mutedCategories(em, userid));
  if (off.size > 0) {
    const found: unknown = await run(
      em,
      `SELECT "id", "kind", "jobs" FROM "bym"."notification" WHERE "userid" = ? ORDER BY "created_at" DESC, "id" DESC`,
      [userid],
    );
    const rows = (Array.isArray(found) ? found : []) as { id: number | string; kind: string; jobs: unknown }[];
    let shown = 0;
    let hidden = 0;
    const drop: number[] = [];
    for (const row of rows) {
      const kept = showsAnything(row.kind, row.jobs, off) ? ++shown : ++hidden;
      if (kept > NOTIFICATION_LIMIT) drop.push(Number(row.id));
    }
    if (drop.length > 0) await em.nativeDelete(Notification, { userid, id: { $in: drop } });
    return;
  }
  await run(
    em,
    `DELETE FROM "bym"."notification"
      WHERE "userid" = ?
        AND "id" NOT IN (
          SELECT "id" FROM "bym"."notification"
           WHERE "userid" = ?
           ORDER BY "created_at" DESC, "id" DESC
           LIMIT ?
        )`,
    [userid, userid, NOTIFICATION_LIMIT],
  );
};

/**
 * The rows a live batch may join (see "Joined rows" above): the player's
 * unread `jobs` rows on that yard from the last hour, newest first.
 */
const joinableRows = async (em: EntityManager, userid: number, baseid: string | null, now: Date): Promise<Notification[]> =>
  em.find(
    Notification,
    { userid, kind: "jobs", baseid, read_at: null, created_at: { $gte: new Date(now.getTime() - JOIN_WINDOW_MS) } },
    { orderBy: { created_at: "DESC", id: "DESC" } },
  );

/**
 * Adds a batch's entries to a row and moves it to `now`, in one statement,
 * only while the row is still unread. Whether it did.
 */
const joinRow = async (em: EntityManager, userid: number, id: number, jobs: readonly unknown[], now: Date): Promise<boolean> => {
  const result: unknown = await run(
    em,
    `UPDATE "bym"."notification" SET "jobs" = "jobs" || ?::jsonb, "created_at" = ?
      WHERE "id" = ? AND "userid" = ? AND "read_at" IS NULL`,
    [JSON.stringify(jobs), now, id, userid],
    "run",
  );
  return Number((result as { affectedRows?: unknown } | undefined)?.affectedRows ?? 0) > 0;
};

/**
 * Writes one row per batch, then prunes. Nothing for no batches. A batch with
 * nothing the player wants (every entry in a category they turned off) is
 * written already read, so it never lights the bell. A live (`jobs`) batch
 * joins the newest unread row of its kind on its yard from the last hour
 * instead of writing a new one ("Joined rows" above).
 *
 * @param baseid - The outpost or the Inferno yard the jobs finished on; null for the main yard.
 * @param muted - The player's muted categories, when the caller has read them.
 * @returns The ids of the rows written or joined.
 */
export const recordNotifications = async (
  em: EntityManager,
  userid: number,
  baseid: string | null,
  kind: NotificationKind,
  batches: readonly (readonly unknown[])[],
  now: Date = new Date(),
  muted?: ReadonlySet<string>,
): Promise<number[]> => {
  if (batches.length === 0) return [];
  const ids: number[] = [];
  const off = muted ?? (await mutedCategories(em, userid));
  const fresh: (readonly unknown[])[] = [];
  const candidates = kind === "jobs" ? await joinableRows(em, userid, baseid, now) : [];
  for (const jobs of batches) {
    const jobKind = soleJobKind(jobs);
    const shows = showsAnything(kind, jobs, off);
    const row =
      shows && jobKind !== null && JOINABLE_JOBS.has(jobKind)
        ? candidates.find((one) => soleJobKind(Array.isArray(one.jobs) ? one.jobs : []) === jobKind)
        : undefined;
    if (row && (await joinRow(em, userid, Number(row.id), jobs, now))) ids.push(Number(row.id));
    else fresh.push(jobs);
  }
  if (fresh.length > 0) {
    const written = await em.insertMany(
      Notification,
      fresh.map((jobs) => ({
        userid,
        baseid,
        kind,
        jobs: [...jobs],
        read_at: showsAnything(kind, jobs, off) ? null : now,
        created_at: now,
      })),
    );
    ids.push(...written.map(Number));
  }
  await pruneNotifications(em, userid, now, off);
  return ids;
};

/**
 * Keeps one running entry of a kind: it replaces the player's unread row of
 * that kind, which moves to now, and is a new row once that one was read.
 * `next` gets the entry it replaces, or null. Only a row that holds such a
 * running entry (`detail.attacks`) and nothing else is replaced.
 */
export const recordRunning = async (
  em: EntityManager, userid: number, jobKind: string, next: (previous: unknown) => unknown, now: Date = new Date(),
): Promise<void> => {
  await em.transactional(async (tx) => {
    const found = await run(tx, `
      SELECT "id", "jobs" FROM "bym"."notification"
       WHERE "userid" = ? AND "kind" = 'jobs' AND "read_at" IS NULL AND jsonb_array_length("jobs") = 1
         AND "jobs" -> 0 ->> 'kind' = ? AND "jobs" -> 0 -> 'detail' -> 'attacks' IS NOT NULL
       ORDER BY "created_at" DESC, "id" DESC LIMIT 1 FOR UPDATE`, [userid, jobKind]);
    const [row] = (Array.isArray(found) ? found : []) as { id: number | string; jobs: unknown[] }[];
    if (!row) await recordNotifications(tx, userid, null, "jobs", [[next(null)]], now);
    else {
      await run(tx, `UPDATE "bym"."notification" SET "jobs" = ?::jsonb, "created_at" = ? WHERE "id" = ?`,
        [JSON.stringify([next(row.jobs[0])]), now, row.id], "run");
    }
  });
};

/** A row as the player sees it: the muted entries left out, or null when nothing is left. */
export const shownView = (view: NotificationView, muted: ReadonlySet<string>): NotificationView | null => {
  if (muted.size === 0 || view.jobs.length === 0) return view;
  const jobs = visibleEntries(view.kind, view.jobs, muted);
  return jobs.length === 0 ? null : { ...view, jobs };
};

/**
 * The player's notifications, newest first: at most 20, none older than 7
 * days, the categories they turned off left out.
 *
 * @param muted - The player's muted categories, when the caller has read them.
 */
export const listNotifications = async (
  em: EntityManager,
  userid: number,
  now: Date = new Date(),
  muted?: ReadonlySet<string>,
): Promise<NotificationView[]> => {
  const off = muted ?? (await mutedCategories(em, userid));
  const rows = await em.find(
    Notification,
    { userid, created_at: { $gte: cutoffOf(now) } },
    // With nothing muted the newest 20 are the list; otherwise every row is
    // read (the prune keeps at most 40) and the shown 20 picked from them.
    { orderBy: { created_at: "DESC", id: "DESC" }, ...(off.size === 0 && { limit: NOTIFICATION_LIMIT }) },
  );
  const views = rows.map(notificationView);
  if (off.size === 0) return views;
  return views
    .map((view) => shownView(view, off))
    .filter((view): view is NotificationView => view !== null)
    .slice(0, NOTIFICATION_LIMIT);
};

/**
 * Marks the rows about the player's Inferno yard with `inferno: true` (its
 * `baseid` is the main yard's `baseid_inferno`), so the client says
 * "Inferno" rather than "Outpost" for them. Reads the main row only when a
 * row names a yard other than the main one.
 */
export const withInfernoYard = async (
  em: EntityManager,
  userid: number,
  views: readonly NotificationView[],
): Promise<NotificationView[]> => {
  if (!views.some((view) => view.baseid !== null)) return [...views];
  const main = await em.findOne(Save, { userid, type: BaseType.MAIN }, { fields: ["baseid_inferno"] });
  const inferno = main && Number(main.baseid_inferno) > 0 ? String(main.baseid_inferno) : null;
  if (inferno === null) return [...views];
  return views.map((view) => (view.baseid === inferno ? { ...view, inferno: true } : view));
};

/** How many of the player's listed notifications are unread. */
export const unreadNotificationCount = async (
  em: EntityManager,
  userid: number,
  now: Date = new Date(),
  muted?: ReadonlySet<string>,
): Promise<number> => {
  const off = muted ?? (await mutedCategories(em, userid));
  if (off.size > 0) return (await listNotifications(em, userid, now, off)).filter((view) => !view.read).length;
  const unread = await em.count(Notification, { userid, read_at: null, created_at: { $gte: cutoffOf(now) } });
  return Math.min(unread, NOTIFICATION_LIMIT);
};

/**
 * Marks one of the player's notifications read; another player's id, or one
 * already read, changes nothing.
 */
export const markNotificationRead = async (
  em: EntityManager,
  userid: number,
  id: number,
  now: Date = new Date(),
): Promise<void> => {
  await em.nativeUpdate(Notification, { id, userid, read_at: null }, { read_at: now });
};

/** Marks every one of the player's notifications read. */
export const markAllNotificationsRead = async (
  em: EntityManager,
  userid: number,
  now: Date = new Date(),
): Promise<void> => {
  await em.nativeUpdate(Notification, { userid, read_at: null }, { read_at: now });
};

/** A row as the client gets it. */
export const notificationView = (row: Notification): NotificationView => ({
  id: Number(row.id),
  kind: row.kind,
  baseid: row.baseid ?? null,
  at: Math.floor(new Date(row.created_at).getTime() / 1000),
  read: row.read_at != null,
  jobs: Array.isArray(row.jobs) ? row.jobs : [],
});

/**
 * Writes what finished in the transaction that pays for it, so a server that
 * stops in between leaves neither or both: for jobs finished by something
 * other than their owner's own request (an attack's start, a takeover, a yard
 * given away), which no later load could tell again. A notice that cannot be
 * written fails the caller's transaction with it: the jobs are then still
 * unpaid, and whoever settles them next pays and tells them, once.
 *
 * The Radio Tower gets the notices' ids, in memory only: it reads them once
 * they are committed (`services/radio/signal.ts`).
 *
 * @param tx - The caller's transaction, everything else already flushed.
 */
export const tellFinished = async (
  tx: EntityManager,
  userid: number,
  baseid: string | null,
  completed: readonly JobLike[],
): Promise<void> => {
  const batches = liveBatches(completed);
  if (batches.length === 0) return;
  const now = new Date();
  for (const id of await recordNotifications(tx, userid, baseid, "jobs", batches, now)) signalFinished(id, Math.floor(now.getTime() / 1000));
};

/**
 * Writes what a catch-up finished and returns the player's unread count, for
 * the answer to carry to the bell. Never throws: the yard's answer matters
 * more than its notifications, so a failure is logged and the count left out.
 * Run it after the yard's transaction has committed, never inside it (a failed
 * statement would abort the yard's transaction with it).
 *
 * @returns The unread count, or undefined when the list could not be read.
 */
export const notifyAndCount = async (
  em: EntityManager,
  userid: number,
  baseid: string | null,
  kind: NotificationKind,
  completed: readonly JobLike[],
): Promise<number | undefined> => {
  try {
    const now = new Date();
    // This answer shows it to them, so the Radio Tower need not.
    noteRadioSeen(userid, Math.floor(now.getTime() / 1000));
    const batches = kind === "away" ? awayBatches(completed) : liveBatches(completed);
    const muted = await mutedCategories(em, userid);
    await recordNotifications(em, userid, baseid, kind, batches, now, muted);
    return await unreadNotificationCount(em, userid, now, muted);
  } catch (err) {
    logger.warn("Notifications for user {userid} failed: {error}", {
      userid,
      error: err instanceof Error ? err.message : String(err),
    });
    return undefined;
  }
};
