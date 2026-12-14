import type { JsonObject } from "../../types/JsonObject.js";

/**
 * The Notice Board's record (beta 12, owner 14 Dec 2026), in the main save's
 * `noticeboard` column. Pure functions; the routes are
 * `controllers/yard/noticeBoardActions.ts`.
 *
 * - **Opens by itself** once per UTC day, on the first visit of the day
 *   ({@link autoOpenDue}): never while the guided start runs, and never on
 *   the UTC day it ended, so a brand-new player's board first opens by itself
 *   on their next day (the button glows until then). `autoDay` remembers the
 *   day it last did.
 * - **Seen keys**: the posters' NEW keys the player has seen (the web
 *   client's `PosterSpec.newKey`), each with when, at most
 *   {@link SEEN_LIMIT}, none older than {@link SEEN_MAX_AGE_S}.
 * - **Visits**: a board read more than {@link VISIT_GAP_S} after the last
 *   one starts a new visit, and "while you were away" then runs from the
 *   last read of the visit before ({@link visitOf}).
 */

/** A read this long after the last one is a new visit. */
export const VISIT_GAP_S = 30 * 60;

/** The most seen keys kept. */
export const SEEN_LIMIT = 300;

/** Seen keys older than this are dropped: 45 days. */
export const SEEN_MAX_AGE_S = 45 * 24 * 60 * 60;

/** The longest key taken, and the most keys one `seen` call may send. */
export const KEY_MAX_LENGTH = 80;
export const KEYS_PER_CALL = 50;

export interface NoticeBoardRecord {
  v: 1;
  /** The UTC day (`YYYY-MM-DD`) the board last opened by itself. */
  autoDay: string | null;
  /** Unix seconds it was last opened, by itself or by hand. */
  openedAt: number | null;
  /** Seen poster keys, each with the unix second it was seen. */
  seen: Record<string, number>;
  /** Unix seconds of the last board read (this visit's latest). */
  visitAt: number | null;
  /** Unix seconds this visit's "while you were away" runs from: the last read of the visit before. */
  awayFrom: number | null;
}

export const NEW_NOTICE_BOARD: NoticeBoardRecord = {
  v: 1,
  autoDay: null,
  openedAt: null,
  seen: {},
  visitAt: null,
  awayFrom: null,
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const seconds = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.floor(value) : null;

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** The UTC day of a unix second, `YYYY-MM-DD`. */
export const utcDay = (now: number): string => new Date(now * 1000).toISOString().slice(0, 10);

/** The save's column read leniently: anything unreadable counts as a new record. */
export const readNoticeBoard = (raw: unknown): NoticeBoardRecord => {
  if (!isRecord(raw)) return { ...NEW_NOTICE_BOARD, seen: {} };
  const seen: Record<string, number> = {};
  if (isRecord(raw.seen)) {
    for (const [key, at] of Object.entries(raw.seen)) {
      const when = seconds(at);
      if (when !== null && key.length > 0 && key.length <= KEY_MAX_LENGTH) seen[key] = when;
    }
  }
  return {
    v: 1,
    autoDay: typeof raw.autoDay === "string" && DAY_PATTERN.test(raw.autoDay) ? raw.autoDay : null,
    openedAt: seconds(raw.openedAt),
    seen,
    visitAt: seconds(raw.visitAt),
    awayFrom: seconds(raw.awayFrom),
  };
};

/** The record as the column stores it. */
export const noticeBoardJson = (record: NoticeBoardRecord): JsonObject => ({ ...record, seen: { ...record.seen } });

/** The guided start's part of the save's `onboarding` the board reads. */
export interface GuideSummary {
  state?: string;
  /** Unix seconds it went `done` or `skipped`. */
  endedAt?: number;
}

/** The guide out of a save's raw `onboarding` column (null: an account from before the tutorial). */
export const guideOf = (onboarding: unknown): GuideSummary => {
  if (!isRecord(onboarding) || !isRecord(onboarding.guide)) return { state: "legacy" };
  const guide = onboarding.guide;
  return {
    ...(typeof guide.state === "string" && { state: guide.state }),
    ...(typeof guide.endedAt === "number" && { endedAt: guide.endedAt }),
  };
};

/**
 * Whether the guided start is over and was over before today's UTC day: the
 * board may open by itself. Still running (`pending`, `active`) or ended
 * today: no. An account from before the tutorial (`legacy`), or one that
 * ended without a time, is over.
 */
export const guideOverBeforeToday = (guide: GuideSummary, now: number): boolean => {
  const state = guide.state ?? "legacy";
  if (state === "pending" || state === "active") return false;
  if (typeof guide.endedAt === "number" && utcDay(guide.endedAt) === utcDay(now)) return false;
  return true;
};

/** Whether the board opens by itself now: not yet today, and the guide over before today. */
export const autoOpenDue = (record: NoticeBoardRecord, guide: GuideSummary, now: number): boolean =>
  record.autoDay !== utcDay(now) && guideOverBeforeToday(guide, now);

/**
 * A board read at `now`: a new visit when the last read is more than
 * {@link VISIT_GAP_S} ago (its "while you were away" then starts at that
 * read), else the same visit (it keeps its start).
 */
export const visitOf = (record: NoticeBoardRecord, now: number): NoticeBoardRecord => {
  const last = record.visitAt;
  if (last === null) return { ...record, visitAt: now, awayFrom: null };
  if (now - last >= VISIT_GAP_S) return { ...record, visitAt: now, awayFrom: last };
  return { ...record, visitAt: Math.max(now, last) };
};

/** The board opened; `auto`: by itself, so not again today. */
export const markOpened = (record: NoticeBoardRecord, auto: boolean, now: number): NoticeBoardRecord => ({
  ...record,
  openedAt: now,
  ...(auto && { autoDay: utcDay(now) }),
});

/** Keeps the newest {@link SEEN_LIMIT} keys, none older than {@link SEEN_MAX_AGE_S}. */
export const pruneSeen = (seen: Record<string, number>, now: number): Record<string, number> =>
  Object.fromEntries(
    Object.entries(seen)
      .filter(([, at]) => now - at <= SEEN_MAX_AGE_S)
      .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
      .slice(0, SEEN_LIMIT),
  );

/** Marks keys seen at `now` (a key already seen keeps its first time), then prunes. */
export const markSeen = (record: NoticeBoardRecord, keys: readonly string[], now: number): NoticeBoardRecord => {
  const seen = { ...record.seen };
  for (const key of keys) {
    if (key.length === 0 || key.length > KEY_MAX_LENGTH) continue;
    seen[key] ??= now;
  }
  return { ...record, seen: pruneSeen(seen, now) };
};

/** What every board route answers about the record. */
export interface NoticeBoardMarks {
  day: string;
  autoOpen: boolean;
  openedAt: number | null;
  seen: string[];
}

export const marksOf = (record: NoticeBoardRecord, guide: GuideSummary, now: number): NoticeBoardMarks => ({
  day: utcDay(now),
  autoOpen: autoOpenDue(record, guide, now),
  openedAt: record.openedAt,
  seen: Object.keys(record.seen),
});
