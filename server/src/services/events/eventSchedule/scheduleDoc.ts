import {
  EVENT_CATALOGUE,
  catalogueEntry,
  isEventKey,
  isRepeatKind,
  type EventKey,
  type EventNumbers,
  type RepeatKind,
} from "../../../game-data/events/eventCatalogue.js";
import { isWeekendEventId, WEEKEND_EVENT_IDS, type WeekendEventId } from "../../../game-data/events/weekendEvents.js";

/**
 * ═══════════════════════════════════════════════════════════════════════
 * THE STORED EVENTS SCHEDULE: its shape, and the runs it gives.
 * Pure: no database, no clock (events-sched, 30 Nov 2026).
 *
 * One document (`bym.event_schedule`, one row) holds every event's SERIES:
 * an event, a repeat (once, weekly, monthly, yearly), its FIRST run's start
 * and end, its main numbers, and per-run changes. A series gives run k
 * (k = 0, 1, …) at its first run's start and end moved by k repeats,
 * calendar-wise: a monthly series from 15 Nov 00:00 to 1 Dec 00:00 gives
 * every month's 15th to the next month's 1st, as the Krallen Hunt runs.
 *
 * Per-run changes (`runs[k]`) cancel one run, or move it, or give it its
 * own numbers ("only this run"), or swap a weekend's boost. Changing "this
 * and all later runs" ends the series at that run (`until`) and starts a
 * new series there, so a run that has started never changes.
 *
 * COPIED AT START: once a run has started, its window, numbers, game id and
 * boost are written into its `runs[k]` with `frozen` (`freezeStarted`, done
 * in every save and at the first seeding), and read from there for good.
 *
 * All times are unix seconds, UTC. The owner's page shows Singapore time.
 * ═══════════════════════════════════════════════════════════════════════
 */

export const DAY = 86_400;
export const HOUR = 3_600;
export const SCHEDULE_FORMAT = 1;

/** A weekend series' rules: which boost runs each weekend and what it pays. */
export interface WeekendRules {
  /** The boosts in turn order. */
  readonly rotation: readonly WeekendEventId[];
  /** Run k's boost is `rotation[(k + turnOffset) mod length]`: kept across a split so the turns carry on. */
  readonly turnOffset: number;
  /** Each boost's percentage. */
  readonly percent: Readonly<Record<WeekendEventId, number>>;
  /** Hours before the start the pop-up announces it. */
  readonly announceHours: number;
  /** Glimmers a daily check-in pays. */
  readonly checkinGlimmers: number;
  /** Minutes added to a run's start to name its day (its key, `YYYY-MM-DD`); the old settings' time zone. */
  readonly keyOffsetMinutes: number;
  /** A "Run now" run moved over from the old weekend settings: keyed `forced-<start>`. */
  readonly byHand?: true;
}

/** One run's own changes. */
export interface RunChange {
  readonly cancelled?: true;
  readonly startsAt?: number;
  readonly endsAt?: number;
  readonly numbers?: EventNumbers;
  /** A weekend swapped to another boost. */
  readonly boost?: WeekendEventId;
  /** Copied at start: `startsAt`, `endsAt`, `numbers`, `gameId` (and a weekend's `boost`) are this run's for good. */
  readonly frozen?: true;
  readonly gameId?: string;
}

export interface Series {
  readonly id: string;
  readonly event: EventKey;
  readonly repeat: RepeatKind;
  /** The first run's start and end. */
  readonly startsAt: number;
  readonly endsAt: number;
  /** No run whose pattern start is at or after this (the series was split or ended there); null: no end. */
  readonly until: number | null;
  readonly numbers: EventNumbers;
  /** Weekend series only. */
  readonly weekend?: WeekendRules;
  /** Per-run changes, by run index k. */
  readonly runs: Readonly<Record<string, RunChange>>;
}

export interface ScheduleDoc {
  readonly format: number;
  readonly series: readonly Series[];
  /**
   * Every event the schedule has met (`eventCatalogue.ts`). An event added
   * to the catalogue later is added to the stored schedule on the next start
   * (`scheduleSeed.ts` `addMissingEvents`); one the owner has cancelled
   * outright stays cancelled, because it is known.
   */
  readonly known?: readonly EventKey[];
}

/** A run as the game and the page see it. */
export interface Run {
  /** `<series id>.<k>`: the page's handle for it. */
  readonly ref: string;
  readonly seriesId: string;
  readonly k: number;
  readonly event: EventKey;
  readonly repeat: RepeatKind;
  /** The game's id for it: the players' progress rows. Fixed once it starts. */
  readonly gameId: string;
  readonly startsAt: number;
  readonly endsAt: number;
  /** Where the series' pattern puts it (its start before any "only this run" move). */
  readonly patternStartsAt: number;
  readonly numbers: EventNumbers;
  readonly cancelled: boolean;
  readonly frozen: boolean;
  /** Has "only this run" changes (a move, its own numbers, a swapped boost). */
  readonly changedAlone: boolean;
  readonly weekend?: WeekendRunInfo;
}

export interface WeekendRunInfo {
  readonly boost: WeekendEventId;
  readonly how: "rotation" | "swapped" | "skipped" | "byHand";
  /** What the rotation alone gives (null for a run by hand). */
  readonly rotationBoost: WeekendEventId | null;
  readonly percent: number;
  readonly announceHours: number;
  readonly checkinGlimmers: number;
}

/* ── Calendar arithmetic ────────────────────────────────────────────── */

const daysInMonth = (year: number, month0: number): number => new Date(Date.UTC(year, month0 + 1, 0)).getUTCDate();

/** `t` moved `months` calendar months, keeping the day and time (clamped to the month's last day). */
export const addMonths = (t: number, months: number): number => {
  const d = new Date(t * 1000);
  const total = d.getUTCMonth() + months;
  const year = d.getUTCFullYear() + Math.floor(total / 12);
  const month0 = ((total % 12) + 12) % 12;
  const day = Math.min(d.getUTCDate(), daysInMonth(year, month0));
  return Date.UTC(year, month0, day, d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()) / 1000;
};

/** `t` moved `k` repeats of `repeat`. */
export const shift = (t: number, repeat: RepeatKind, k: number): number => {
  switch (repeat) {
    case "once":
      return t;
    case "weekly":
      return t + k * 7 * DAY;
    case "monthly":
      return addMonths(t, k);
    case "yearly":
      return addMonths(t, 12 * k);
  }
};

const twoDigits = (value: number): string => String(value).padStart(2, "0");
/** `YYYY-MM-DD` (UTC) of `t`. */
export const utcDate = (t: number): string => new Date(Math.floor(t) * 1000).toISOString().slice(0, 10);

/* ── Runs ───────────────────────────────────────────────────────────── */

/** Run k's place in the pattern. */
export const patternOf = (series: Series, k: number): { startsAt: number; endsAt: number } => ({
  startsAt: shift(series.startsAt, series.repeat, k),
  endsAt: shift(series.endsAt, series.repeat, k),
});

/** Whether the series has a run k at all (once: only 0; `until` cuts it). */
export const hasRun = (series: Series, k: number): boolean => {
  if (k < 0 || !Number.isInteger(k)) return false;
  if (series.repeat === "once" && k > 0) return false;
  return series.until === null || patternOf(series, k).startsAt < series.until;
};

/**
 * The game's id of a run (`services/events/progressStore.ts` rows, the
 * activity sets): the holidays one per year, `christmas-2026`; the Krallen
 * Hunt one per month, `krallen-2026-12` (both by the pattern's start, so a
 * run moved "only this run" keeps it); Monster Madness and the wave events by
 * their actual start, `monster-madness-1764230400`, `wmi1-1764230400`, as
 * the old dashboard's runs were; a weekend by its day, `2026-12-05`.
 */
export const gameIdOf = (series: Series, patternStartsAt: number, startsAt: number): string => {
  const d = new Date(patternStartsAt * 1000);
  switch (series.event) {
    case "halloween":
    case "thanksgiving":
    case "christmas":
      return `${series.event}-${d.getUTCFullYear()}`;
    case "krallen":
      return `krallen-${d.getUTCFullYear()}-${twoDigits(d.getUTCMonth() + 1)}`;
    case "madness":
      return `monster-madness-${Math.floor(startsAt)}`;
    case "weekend":
      return series.weekend?.byHand
        ? `forced-${Math.floor(startsAt)}`
        : utcDate(patternStartsAt + (series.weekend?.keyOffsetMinutes ?? 0) * 60);
    case "frostmaw":
      return `frostmaw-${Math.floor(startsAt)}`;
    default:
      return `${series.event}-${Math.floor(startsAt)}`;
  }
};

/** A weekend run's boost by the rotation alone. */
export const rotationBoostOf = (rules: WeekendRules, k: number): WeekendEventId | null => {
  const length = rules.rotation.length;
  if (length === 0) return null;
  return rules.rotation[(((k + rules.turnOffset) % length) + length) % length] ?? null;
};

const weekendInfo = (series: Series, k: number, change: RunChange | undefined): WeekendRunInfo | undefined => {
  const rules = series.weekend;
  if (!rules) return undefined;
  const rotationBoost = rules.byHand ? null : rotationBoostOf(rules, k);
  const boost = change?.boost ?? rotationBoost ?? rules.rotation[0] ?? WEEKEND_EVENT_IDS[0];
  const frozenNumbers = change?.frozen ? change.numbers : undefined;
  const number = (key: string, fallback: number): number => {
    const value = frozenNumbers?.[key];
    return typeof value === "number" ? value : fallback;
  };
  const how = rules.byHand ? "byHand" : change?.cancelled ? "skipped" : change?.boost && change.boost !== rotationBoost ? "swapped" : "rotation";
  return {
    boost,
    how,
    rotationBoost,
    percent: number("percent", rules.percent[boost]),
    announceHours: number("announceHours", rules.announceHours),
    checkinGlimmers: number("checkinGlimmers", rules.checkinGlimmers),
  };
};

/** Run k of the series (whether or not it exists: see {@link hasRun}). */
export const runOf = (series: Series, k: number): Run => {
  const pattern = patternOf(series, k);
  const change = series.runs[String(k)];
  const startsAt = change?.startsAt ?? pattern.startsAt;
  const endsAt = change?.endsAt ?? pattern.endsAt;
  const weekend = weekendInfo(series, k, change);
  const numbers: EventNumbers = weekend
    ? { percent: weekend.percent, announceHours: weekend.announceHours, checkinGlimmers: weekend.checkinGlimmers }
    : { ...series.numbers, ...(change?.numbers ?? {}) };
  const changedAlone =
    !!change &&
    (change.frozen
      ? change.startsAt !== pattern.startsAt || change.endsAt !== pattern.endsAt || weekend?.how === "swapped"
      : change.startsAt !== undefined || change.endsAt !== undefined || change.numbers !== undefined || weekend?.how === "swapped");
  return {
    ref: `${series.id}.${k}`,
    seriesId: series.id,
    k,
    event: series.event,
    repeat: series.repeat,
    gameId: change?.frozen && change.gameId ? change.gameId : gameIdOf(series, pattern.startsAt, startsAt),
    startsAt,
    endsAt,
    patternStartsAt: pattern.startsAt,
    numbers,
    cancelled: change?.cancelled === true,
    frozen: change?.frozen === true,
    changedAlone,
    ...(weekend ? { weekend } : {}),
  };
};

/** How far past a window's edge a run's pattern start is looked for (a run moved "only this run" may sit up to this far off). */
const MOVE_SLACK = 62 * DAY;

/** The series' runs (cancelled ones too) that overlap `[from, to)`, by k. */
export const seriesRuns = (series: Series, from: number, to: number): Run[] => {
  const out: Run[] = [];
  // Skip ahead on a weekly series: its runs are evenly spaced.
  let k = series.repeat === "weekly" ? Math.max(0, Math.floor((from - MOVE_SLACK - (series.endsAt - series.startsAt) - series.startsAt) / (7 * DAY))) : 0;
  for (; hasRun(series, k); k++) {
    const pattern = patternOf(series, k);
    if (pattern.startsAt >= to + MOVE_SLACK) break;
    const run = runOf(series, k);
    if (run.endsAt > from && run.startsAt < to) out.push(run);
    if (series.repeat === "once") break;
  }
  return out;
};

/** Every run (cancelled ones too) that overlaps `[from, to)`, by series then k. */
export const runsBetween = (doc: ScheduleDoc, from: number, to: number): Run[] =>
  doc.series.flatMap((series) => seriesRuns(series, from, to));

/** The run a ref names, or null. */
export const runByRef = (doc: ScheduleDoc, ref: string): { series: Series; run: Run } | null => {
  const dot = ref.lastIndexOf(".");
  if (dot <= 0) return null;
  const series = doc.series.find((one) => one.id === ref.slice(0, dot));
  const k = Number(ref.slice(dot + 1));
  if (!series || !hasRun(series, k)) return null;
  return { series, run: runOf(series, k) };
};

/* ── Copy at start ──────────────────────────────────────────────────── */

/**
 * The doc with every run that has started by `now` (and is not cancelled)
 * frozen: its window, numbers, game id and boost copied into its `runs[k]`.
 * Unchanged when there is nothing new to freeze.
 */
export const freezeStarted = (doc: ScheduleDoc, now: number): ScheduleDoc => {
  let changed = false;
  const series = doc.series.map((one) => {
    let runs: Record<string, RunChange> | null = null;
    for (let k = 0; hasRun(one, k); k++) {
      const pattern = patternOf(one, k);
      const change = one.runs[String(k)];
      const run = runOf(one, k);
      if (pattern.startsAt > now + MOVE_SLACK && run.startsAt > now) break;
      if (run.startsAt <= now && !run.cancelled && !run.frozen) {
        runs ??= { ...one.runs };
        runs[String(k)] = {
          ...(change ?? {}),
          frozen: true,
          startsAt: run.startsAt,
          endsAt: run.endsAt,
          numbers: run.numbers,
          gameId: run.gameId,
          ...(run.weekend ? { boost: run.weekend.boost } : {}),
        };
      }
      if (one.repeat === "once") break;
    }
    if (!runs) return one;
    changed = true;
    return { ...one, runs };
  });
  return changed ? { ...doc, series } : doc;
};

/* ── Reading a stored doc ───────────────────────────────────────────── */

export class ScheduleUnreadable extends Error {}

const plain = (raw: unknown): Record<string, unknown> | null =>
  raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;

const wholeTime = (raw: unknown): number | null => (Number.isSafeInteger(raw) && (raw as number) >= 0 ? (raw as number) : null);

const fail = (why: string): never => {
  throw new ScheduleUnreadable(why);
};

/** Numbers as stored: whole numbers, or rows of them. */
export const readNumbers = (raw: unknown, where: string): EventNumbers => {
  const row = plain(raw) ?? fail(`${where}: numbers are not an object`);
  const out: Record<string, number | readonly number[]> = {};
  for (const [key, value] of Object.entries(row)) {
    if (Number.isSafeInteger(value)) out[key] = value as number;
    else if (Array.isArray(value) && value.every((one) => Number.isSafeInteger(one))) out[key] = value as number[];
    else fail(`${where}: number ${key} is not a whole number or a row of them`);
  }
  return out;
};

const readWeekendRules = (raw: unknown, where: string): WeekendRules => {
  const row = plain(raw) ?? fail(`${where}: weekend rules missing`);
  const rotation = Array.isArray(row.rotation) && row.rotation.every(isWeekendEventId) ? row.rotation : fail(`${where}: bad rotation`);
  const percentRow = plain(row.percent) ?? fail(`${where}: bad percent`);
  const percent = Object.fromEntries(
    WEEKEND_EVENT_IDS.map((id) => [id, Number.isSafeInteger(percentRow[id]) ? (percentRow[id] as number) : fail(`${where}: bad percent for ${id}`)])
  ) as Record<WeekendEventId, number>;
  const int = (key: string): number => (Number.isSafeInteger(row[key]) ? (row[key] as number) : fail(`${where}: bad ${key}`));
  return {
    rotation,
    turnOffset: int("turnOffset"),
    percent,
    announceHours: int("announceHours"),
    checkinGlimmers: int("checkinGlimmers"),
    keyOffsetMinutes: int("keyOffsetMinutes"),
    ...(row.byHand === true ? { byHand: true as const } : {}),
  };
};

const readRunChange = (raw: unknown, where: string): RunChange => {
  const row = plain(raw) ?? fail(`${where}: not an object`);
  const out: { -readonly [K in keyof RunChange]: RunChange[K] } = {};
  if (row.cancelled === true) out.cancelled = true;
  if (row.startsAt !== undefined) out.startsAt = wholeTime(row.startsAt) ?? fail(`${where}: bad start`);
  if (row.endsAt !== undefined) out.endsAt = wholeTime(row.endsAt) ?? fail(`${where}: bad end`);
  if (row.numbers !== undefined) out.numbers = readNumbers(row.numbers, where);
  if (row.boost !== undefined) out.boost = isWeekendEventId(row.boost) ? row.boost : fail(`${where}: bad boost`);
  if (row.frozen === true) out.frozen = true;
  if (row.gameId !== undefined) out.gameId = typeof row.gameId === "string" && row.gameId ? row.gameId : fail(`${where}: bad game id`);
  return out;
};

/**
 * The stored doc, checked through. Anything wrong anywhere throws
 * {@link ScheduleUnreadable}: the game then falls back to the built-in
 * schedule rather than run on half a schedule (`scheduleCache.ts`).
 */
export const readScheduleDoc = (raw: unknown): ScheduleDoc => {
  const value = typeof raw === "string" ? (JSON.parse(raw) as unknown) : raw;
  const row = plain(value) ?? fail("not an object");
  if (row.format !== SCHEDULE_FORMAT) fail(`unknown format ${String(row.format)}`);
  if (!Array.isArray(row.series)) fail("no series list");
  const ids = new Set<string>();
  const series = (row.series as unknown[]).map((rawSeries, index): Series => {
    const one = plain(rawSeries) ?? fail(`series ${index}: not an object`);
    const where = `series ${String(one.id ?? index)}`;
    const id = typeof one.id === "string" && /^[a-z0-9-]+$/i.test(one.id) ? one.id : fail(`${where}: bad id`);
    if (ids.has(id)) fail(`${where}: id used twice`);
    ids.add(id);
    const event = isEventKey(one.event) ? one.event : fail(`${where}: unknown event`);
    const repeat = isRepeatKind(one.repeat) ? one.repeat : fail(`${where}: unknown repeat`);
    const startsAt = wholeTime(one.startsAt) ?? fail(`${where}: bad start`);
    const endsAt = wholeTime(one.endsAt) ?? fail(`${where}: bad end`);
    if (endsAt <= startsAt) fail(`${where}: ends before it starts`);
    const until = one.until === null || one.until === undefined ? null : (wholeTime(one.until) ?? fail(`${where}: bad until`));
    const runsRow = plain(one.runs ?? {}) ?? fail(`${where}: bad runs`);
    const runs: Record<string, RunChange> = {};
    for (const [k, change] of Object.entries(runsRow)) {
      if (!/^\d+$/.test(k)) fail(`${where}: bad run index ${k}`);
      runs[k] = readRunChange(change, `${where} run ${k}`);
    }
    return {
      id,
      event,
      repeat,
      startsAt,
      endsAt,
      until,
      numbers: readNumbers(one.numbers ?? {}, where),
      ...(event === "weekend" ? { weekend: readWeekendRules(one.weekend, where) } : {}),
      runs,
    };
  });
  const known = Array.isArray(row.known) ? (row.known as unknown[]).filter(isEventKey) : undefined;
  return { format: SCHEDULE_FORMAT, series, ...(known ? { known } : {}) };
};

/** Every event key, for completeness checks. */
export const ALL_EVENTS: readonly EventKey[] = EVENT_CATALOGUE.map((entry) => entry.event);

/** The catalogue's numbers for `event`, with `numbers` laid over them. */
export const numbersWithDefaults = (event: EventKey, numbers: EventNumbers = {}): EventNumbers => ({
  ...catalogueEntry(event).defaults,
  ...numbers,
});
