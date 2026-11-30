import {
  DEFAULT_CHECKIN_GLIMMERS,
  catalogueEntry,
  isEventKey,
  isRepeatKind,
  type EventKey,
  type EventNumbers,
  type RepeatKind,
} from "../../../game-data/events/eventCatalogue.js";
import {
  DEFAULT_WEEKEND_SETTINGS,
  WEEKEND_EVENT_INFO,
  WEEKEND_LIMITS,
  isWeekendEventId,
  type WeekendEventId,
} from "../../../game-data/events/weekendEvents.js";
import { isWaveKey } from "./scheduleGame.js";
import {
  DAY,
  HOUR,
  hasRun,
  patternOf,
  runByRef,
  runOf,
  runsBetween,
  seriesRuns,
  type Run,
  type RunChange,
  type ScheduleDoc,
  type Series,
  type WeekendRules,
} from "./scheduleDoc.js";
import { dayWords, lengthWords, numberWords, spanWords, whenWords } from "./scheduleWords.js";

/**
 * ═══════════════════════════════════════════════════════════════════════
 * THE EVENTS SCHEDULE'S RULES: every change the owner's Events page makes,
 * checked and applied here, and only here (events-sched, 30 Nov 2026).
 * Pure: the doc, the change and the clock are passed in; the save
 * (`scheduleSave.ts`) runs this on the row it has locked.
 *
 * The owner's rules, each refused with plain words the page shows:
 *
 * - LOCKED WHILE RUNNING (owner: "i dont wish to edit numbers when event
 *   runs. Once event runs, anything to be changed has to be done via
 *   code"): a run that has started can be neither changed, cancelled nor
 *   stopped. Enforced twice: the run named must not have started, and every
 *   run that has started must come out of the change exactly as it went in.
 * - ONE HOUR (owner): no save may leave a start less than an hour away.
 *   Inside a run's last hour only a cancel (or a weekend's skip) works.
 * - HOLIDAYS last at least 14 days; wave events and Monster Madness at least
 *   3 (`eventCatalogue.ts`).
 * - ONE WAVE EVENT AT A TIME, checked across every run of every repeating
 *   series for {@link CHECK_YEARS} years.
 * - A run never overlaps another run of its own event, and a holiday runs at
 *   most once a year, the Krallen Hunt once a month (their ids say which).
 *
 * Other events at the same time are allowed: they come back as a warning
 * list (`overlaps`).
 * ═══════════════════════════════════════════════════════════════════════
 */

/** How long before its start a run is out of reach of every change but a cancel. */
export const MIN_LEAD = HOUR;
/** How many years of repeats the clash checks look through. */
export const CHECK_YEARS = 5;
const CHECK_SECONDS = CHECK_YEARS * 366 * DAY;

export type Scope = "this" | "later";
export type WeekendChoice = WeekendEventId | "rotation" | "skip";

export type Change =
  | { readonly action: "create"; readonly event: EventKey; readonly startsAt: number; readonly hours: number; readonly repeat: RepeatKind; readonly numbers?: EventNumbers }
  | {
      readonly action: "edit";
      readonly ref: string;
      readonly scope: Scope;
      readonly startsAt?: number;
      readonly hours?: number;
      readonly repeat?: RepeatKind;
      readonly numbers?: EventNumbers;
    }
  | { readonly action: "cancel"; readonly ref: string; readonly scope: Scope }
  | { readonly action: "restore"; readonly ref: string }
  | { readonly action: "weekend"; readonly ref: string; readonly boost: WeekendChoice }
  | {
      readonly action: "weekendRules";
      readonly rotation?: readonly WeekendEventId[];
      readonly percent?: Partial<Record<WeekendEventId, number>>;
      readonly hours?: number;
      readonly announceHours?: number;
      readonly checkinGlimmers?: number;
      readonly startsAt?: number;
    };

export type RefusalReason =
  | "locked"
  | "ended"
  | "tooSoon"
  | "tooShort"
  | "tooLong"
  | "waveClash"
  | "sameEventClash"
  | "repeatTooOften"
  | "onceAYear"
  | "onceAMonth"
  | "badNumber"
  | "badChange"
  | "notFound";

export interface RunSummary {
  readonly ref: string;
  readonly event: EventKey;
  readonly name: string;
  readonly startsAt: number;
  readonly endsAt: number;
}

export interface Refusal {
  readonly reason: RefusalReason;
  readonly error: string;
  readonly field?: string;
  readonly earliestStart?: number;
  readonly clashWith?: RunSummary;
  readonly minHours?: number;
  readonly maxHours?: number;
}

export interface Overlap extends RunSummary {
  readonly kind: string;
  readonly gameId: string;
  /** Both wave events: this one is refused, not warned. */
  readonly blocks: boolean;
}

export interface Applied {
  readonly ok: true;
  readonly doc: ScheduleDoc;
  /** What the page shows on the confirm sheet (`scheduleViews.ts` fills the rest). */
  readonly first: Run | null;
  readonly was: Run | null;
  readonly cancelled: readonly Run[];
  readonly ref: string | null;
  readonly summary: string;
  readonly appliesFrom?: number;
}

export type Outcome = Applied | { readonly ok: false; readonly refusal: Refusal };

const refuse = (reason: RefusalReason, error: string, extra: Omit<Refusal, "reason" | "error"> = {}): Outcome => ({
  ok: false,
  refusal: { reason, error, ...extra },
});

/* ── Names and words ────────────────────────────────────────────────── */

/** A run's name: the event's, a weekend run's boost's. */
export const runName = (run: Pick<Run, "event" | "weekend">): string =>
  run.weekend ? WEEKEND_EVENT_INFO[run.weekend.boost].title : catalogueEntry(run.event).name;

export const summaryOf = (run: Run): RunSummary => ({
  ref: run.ref,
  event: run.event,
  name: runName(run),
  startsAt: run.startsAt,
  endsAt: run.endsAt,
});

/** The earliest start a save accepts at `now`: an hour on, rounded up to 5 minutes. */
export const earliestStart = (now: number): number => Math.ceil((now + MIN_LEAD) / 300) * 300;

/* ── Reading a change from the page ─────────────────────────────────── */

const plain = (raw: unknown): Record<string, unknown> | null =>
  raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;

/** A nested field as sent: `middleware/jsonBody.ts` turns top-level objects and arrays into JSON text. */
const sent = (raw: unknown): unknown => {
  if (typeof raw !== "string") return raw;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return raw;
  }
};

const whole = (raw: unknown): number | null => {
  const value = typeof raw === "string" && raw.trim() !== "" ? Number(raw) : raw;
  return Number.isSafeInteger(value) ? (value as number) : null;
};

export type Parsed = { readonly ok: true; readonly change: Change } | { readonly ok: false; readonly refusal: Refusal };
const bad = (error: string, field?: string): Parsed => ({ ok: false, refusal: { reason: "badChange", error, ...(field ? { field } : {}) } });

/** The numbers as sent, unchecked against the event (that is {@link checkNumbers}'s). */
const sentNumbers = (raw: unknown): EventNumbers | null | "bad" => {
  if (raw === undefined || raw === null) return null;
  const row = plain(sent(raw));
  if (!row) return "bad";
  const out: Record<string, number | readonly number[]> = {};
  for (const [key, value] of Object.entries(row)) {
    const one = whole(value);
    if (one !== null) out[key] = one;
    else if (Array.isArray(value) && value.every((v) => whole(v) !== null)) out[key] = value.map((v) => whole(v)!);
    else return "bad";
  }
  return out;
};

/** Reads a change from the page's request body. */
export const parseChange = (body: unknown): Parsed => {
  const row = plain(body);
  if (!row) return bad("Nothing to change.");
  const scopeOf = (raw: unknown): Scope | null => (raw === undefined || raw === "this" ? "this" : raw === "later" ? "later" : null);
  const numbers = sentNumbers(row.numbers);
  if (numbers === "bad") return bad("The numbers must be whole numbers.", "numbers");
  switch (row.action) {
    case "create": {
      if (!isEventKey(row.event)) return bad("Pick an event to schedule.", "event");
      const startsAt = whole(row.startsAt);
      const hours = whole(row.hours);
      const repeat = row.repeat === undefined ? catalogueEntry(row.event).defaultRepeat : row.repeat;
      if (startsAt === null) return bad("Pick a start.", "startsAt");
      if (hours === null || hours <= 0) return bad("Pick how long it runs.", "hours");
      if (!isRepeatKind(repeat)) return bad("Pick how often it repeats.", "repeat");
      return { ok: true, change: { action: "create", event: row.event, startsAt, hours, repeat, ...(numbers ? { numbers } : {}) } };
    }
    case "edit": {
      if (typeof row.ref !== "string") return bad("Pick a run to change.", "ref");
      const scope = scopeOf(row.scope);
      if (!scope) return bad('Say "only this run" or "this and all later runs".', "scope");
      const startsAt = row.startsAt === undefined ? undefined : whole(row.startsAt);
      const hours = row.hours === undefined ? undefined : whole(row.hours);
      if (startsAt === null) return bad("Pick a start.", "startsAt");
      if (hours === null || (hours !== undefined && hours <= 0)) return bad("Pick how long it runs.", "hours");
      if (row.repeat !== undefined && !isRepeatKind(row.repeat)) return bad("Pick how often it repeats.", "repeat");
      return {
        ok: true,
        change: {
          action: "edit",
          ref: row.ref,
          scope,
          ...(startsAt !== undefined ? { startsAt } : {}),
          ...(hours !== undefined ? { hours } : {}),
          ...(row.repeat !== undefined ? { repeat: row.repeat as RepeatKind } : {}),
          ...(numbers ? { numbers } : {}),
        },
      };
    }
    case "cancel": {
      if (typeof row.ref !== "string") return bad("Pick a run to cancel.", "ref");
      const scope = scopeOf(row.scope);
      if (!scope) return bad('Say "only this run" or "this and all later runs".', "scope");
      return { ok: true, change: { action: "cancel", ref: row.ref, scope } };
    }
    case "restore":
      if (typeof row.ref !== "string") return bad("Pick a run to bring back.", "ref");
      return { ok: true, change: { action: "restore", ref: row.ref } };
    case "weekend": {
      if (typeof row.ref !== "string") return bad("Pick a weekend.", "ref");
      const boost = row.boost;
      if (boost !== "rotation" && boost !== "skip" && !isWeekendEventId(boost)) return bad("Pick keep, skip or a boost.", "boost");
      return { ok: true, change: { action: "weekend", ref: row.ref, boost } };
    }
    case "weekendRules": {
      const out: { -readonly [K in keyof Extract<Change, { action: "weekendRules" }>]: Extract<Change, { action: "weekendRules" }>[K] } = {
        action: "weekendRules",
      };
      if (row.rotation !== undefined) {
        const rotation = sent(row.rotation);
        if (!Array.isArray(rotation) || !rotation.every(isWeekendEventId)) return bad("The turn order lists unknown boosts.", "rotation");
        if (rotation.length === 0) return bad("The turn order needs at least one boost.", "rotation");
        if (rotation.length > 12) return bad("The turn order can hold at most 12 weekends.", "rotation");
        out.rotation = rotation;
      }
      if (row.percent !== undefined) {
        const percent = plain(sent(row.percent));
        if (!percent) return bad("The boost sizes are missing.", "percent");
        const parsed: Partial<Record<WeekendEventId, number>> = {};
        for (const [id, value] of Object.entries(percent)) {
          const n = whole(value);
          if (!isWeekendEventId(id)) return bad(`Unknown boost "${id}".`, "percent");
          if (n === null || n < WEEKEND_LIMITS.minPercent || n > WEEKEND_LIMITS.maxPercent) {
            return {
              ok: false,
              refusal: {
                reason: "badNumber",
                error: `Boost sizes must be whole numbers from ${WEEKEND_LIMITS.minPercent} to ${WEEKEND_LIMITS.maxPercent}%.`,
                field: `percent.${id}`,
              },
            };
          }
          parsed[id] = n;
        }
        out.percent = parsed;
      }
      const numberField = (key: "hours" | "announceHours" | "checkinGlimmers" | "startsAt", min: number, max: number, words: string) => {
        if (row[key] === undefined) return null;
        const n = whole(row[key]);
        if (n === null || n < min || n > max) return { ok: false, refusal: { reason: "badNumber", error: words, field: key } } as Parsed;
        out[key] = n;
        return null;
      };
      return (
        numberField("hours", WEEKEND_LIMITS.minLengthHours, WEEKEND_LIMITS.maxLengthHours, `A weekend boost lasts ${WEEKEND_LIMITS.minLengthHours} to ${WEEKEND_LIMITS.maxLengthHours} hours.`) ??
        numberField("announceHours", 0, WEEKEND_LIMITS.maxAnnounceHours, `The pop-up comes 0 to ${WEEKEND_LIMITS.maxAnnounceHours} hours before.`) ??
        numberField("checkinGlimmers", 0, 1000, "Check-in Glimmers must be a whole number from 0 to 1,000.") ??
        numberField("startsAt", 0, Number.MAX_SAFE_INTEGER, "Pick a start.") ?? { ok: true, change: out }
      );
    }
    default:
      return bad("Unknown change.");
  }
};

/* ── Number checks ──────────────────────────────────────────────────── */

/** `numbers` checked against the event's fields and laid over `base`; or why not. */
export const checkNumbers = (event: EventKey, base: EventNumbers, numbers: EventNumbers | undefined): EventNumbers | Refusal => {
  if (!numbers) return base;
  const entry = catalogueEntry(event);
  const out: Record<string, number | readonly number[]> = { ...base };
  for (const [key, value] of Object.entries(numbers)) {
    const field = entry.numbers.find((one) => one.key === key);
    if (!field) return { reason: "badChange", error: `${entry.name} has no number "${key}" to change.`, field: `numbers.${key}` };
    const values = Array.isArray(value) ? value : [value as number];
    const shown = (n: number) => numberWords(n / field.scale);
    const words = `${field.label} must be ${field.parts ? "whole numbers" : "a whole number"} from ${shown(field.min)} to ${shown(field.max)}${field.scale > 1 ? ` ${field.unit}` : ""}.`;
    if (field.parts) {
      if (!Array.isArray(value) || value.length !== field.parts.length) {
        return { reason: "badNumber", error: `${field.label} needs ${field.parts.length} numbers (${field.parts.join(", ")}).`, field: `numbers.${key}` };
      }
    } else if (Array.isArray(value)) {
      return { reason: "badNumber", error: words, field: `numbers.${key}` };
    }
    if (!values.every((n) => Number.isSafeInteger(n) && n >= field.min && n <= field.max)) {
      return { reason: "badNumber", error: words, field: `numbers.${key}` };
    }
    out[key] = value;
  }
  return out;
};

const isRefusal = (value: EventNumbers | Refusal): value is Refusal =>
  typeof (value as Refusal).reason === "string" && typeof (value as Refusal).error === "string";

/* ── Doc surgery ────────────────────────────────────────────────────── */

const replaceSeries = (doc: ScheduleDoc, id: string, next: Series | null, extra: readonly Series[] = []): ScheduleDoc => {
  const series: Series[] = [];
  for (const one of doc.series) {
    if (one.id !== id) series.push(one);
    else {
      if (next) series.push(next);
      series.push(...extra);
    }
  }
  return { ...doc, series };
};

const withRun = (series: Series, k: number, change: RunChange | null): Series => {
  const runs = { ...series.runs };
  if (change && Object.keys(change).length > 0) runs[String(k)] = change;
  else delete runs[String(k)];
  return { ...series, runs };
};

/** A fresh series id for `event` starting at `startsAt`. */
const newSeriesId = (doc: ScheduleDoc, event: EventKey, startsAt: number): string => {
  const base = `${event}-${startsAt}`;
  let id = base;
  for (let n = 2; doc.series.some((one) => one.id === id); n++) id = `${base}-${n}`;
  return id;
};

/**
 * Series `series` cut at run k: the old one ends before it, a new one (from
 * `make`) starts there. Later runs' own changes move across, shifted; a move
 * of dates is dropped when the pattern changed (it was relative to the old
 * one). k = 0: the series itself is replaced.
 */
const splitAt = (
  doc: ScheduleDoc,
  series: Series,
  k: number,
  make: (carried: Record<string, RunChange>, id: string) => Series,
  patternChanged: boolean
): { doc: ScheduleDoc; next: Series } => {
  const carried: Record<string, RunChange> = {};
  for (const [key, change] of Object.entries(series.runs)) {
    const at = Number(key);
    if (at < k || change.frozen) continue;
    const { startsAt: _s, endsAt: _e, ...rest } = change;
    const kept = patternChanged ? rest : change;
    if (Object.keys(kept).length > 0) carried[String(at - k)] = kept;
  }
  if (k === 0) {
    const next = make(carried, series.id);
    return { doc: replaceSeries(doc, series.id, next), next };
  }
  const cutAt = patternOf(series, k).startsAt;
  const kept: Record<string, RunChange> = Object.fromEntries(Object.entries(series.runs).filter(([key]) => Number(key) < k));
  const next = make(carried, newSeriesId(doc, series.event, cutAt));
  return { doc: replaceSeries(doc, series.id, { ...series, until: cutAt, runs: kept }, [next]), next };
};

/* ── The checks on a changed doc ────────────────────────────────────── */

/** A run's content, to tell whether a change touched it. */
const signature = (run: Run): string =>
  [run.event, run.gameId, run.startsAt, run.endsAt, run.cancelled, run.weekend?.boost ?? "", JSON.stringify(run.numbers)].join("|");

const isByHand = (doc: ScheduleDoc, run: Run): boolean => doc.series.find((one) => one.id === run.seriesId)?.weekend?.byHand === true;

const overlaps = (a: Pick<Run, "startsAt" | "endsAt">, b: Pick<Run, "startsAt" | "endsAt">): boolean =>
  a.startsAt < b.endsAt && b.startsAt < a.endsAt;

/**
 * The owner's rules on `after` (the doc with the change made) against
 * `before`, at `now`. `allowSoon`: the change only cancels (a cancel works
 * inside the last hour).
 */
export const checkRules = (before: ScheduleDoc, after: ScheduleDoc, now: number, allowSoon = false): Refusal | null => {
  const from = now - 400 * DAY;
  const to = now + CHECK_SECONDS;
  const old = runsBetween(before, from, to);
  const next = runsBetween(after, from, to);

  // Locked: every run that has started comes out exactly as it went in.
  const startedSig = (runs: readonly Run[]) =>
    new Set(runs.filter((run) => run.startsAt <= now && !run.cancelled).map(signature));
  const oldStarted = startedSig(old);
  const newStarted = startedSig(next);
  for (const sig of oldStarted) {
    if (!newStarted.has(sig)) {
      const run = old.find((one) => signature(one) === sig)!;
      return lockedRefusal(run, now);
    }
  }
  for (const sig of newStarted) {
    if (!oldStarted.has(sig)) {
      return { reason: "tooSoon", error: `Pick a start at least 1 hour from now: ${whenWords(earliestStart(now), now)} or later.`, field: "startsAt", earliestStart: earliestStart(now) };
    }
  }

  const oldSigs = new Set(old.map(signature));
  const changed = next.filter((run) => !run.cancelled && !oldSigs.has(signature(run)) && run.startsAt > now);

  // One hour: nothing new or changed may start within the hour.
  if (!allowSoon) {
    const soon = changed.find((run) => run.startsAt < now + MIN_LEAD);
    if (soon) {
      return {
        reason: "tooSoon",
        error: `${runName(soon)} would start in less than 1 hour. Pick a start at least 1 hour from now: ${whenWords(earliestStart(now), now)} or later.`,
        field: "startsAt",
        earliestStart: earliestStart(now),
      };
    }
  }

  const live = next.filter((run) => !run.cancelled);
  for (const run of changed) {
    const entry = catalogueEntry(run.event);
    const hours = (run.endsAt - run.startsAt) / HOUR;
    // Lengths (a weekend's are its rules': 1 to 72 hours).
    if (hours < entry.minHours) {
      const words =
        entry.kind === "calendar"
          ? `${entry.name} lasts at least ${lengthWords(entry.minHours)}. Longer is fine: after day 14 there are no new gifts, the extra days are catch-up days.`
          : entry.kind === "wave" || entry.event === "madness"
            ? `${entry.kind === "wave" ? "Wave events" : entry.name} last at least ${lengthWords(entry.minHours)}.`
            : `${entry.name} lasts at least ${lengthWords(entry.minHours)}.`;
      return { reason: "tooShort", error: words, field: "hours", minHours: entry.minHours };
    }
    if (hours > entry.maxHours) {
      return { reason: "tooLong", error: `${entry.name} lasts at most ${lengthWords(entry.maxHours)}.`, field: "hours", maxHours: entry.maxHours };
    }
  }

  for (const run of changed) {
    const entry = catalogueEntry(run.event);
    for (const other of live) {
      if (other.ref === run.ref || !overlaps(run, other)) continue;
      // Its own event: never two at once (a run by hand from the old dashboard aside).
      if (other.event === run.event && !isByHand(after, run) && !isByHand(after, other)) {
        if (other.seriesId === run.seriesId) {
          return {
            reason: "repeatTooOften",
            error: `${repeatWords(run.repeat)} is too often for a ${lengthWords(Math.round((run.endsAt - run.startsAt) / HOUR))} ${entry.name}: one run would still be on when the next starts.`,
            field: "repeat",
          };
        }
        return {
          reason: "sameEventClash",
          error: `${runName(other)} already runs then (${spanWords(other.startsAt, other.endsAt, now)}).`,
          field: "startsAt",
          clashWith: summaryOf(other),
        };
      }
      // One wave event at a time.
      if (isWaveKey(run.event) && isWaveKey(other.event)) {
        const first = changed.filter((one) => isWaveKey(one.event)).length === 1;
        const clashEnd = Math.max(...live.filter((one) => one.ref !== run.ref && isWaveKey(one.event) && overlaps(run, one)).map((one) => one.endsAt));
        return {
          reason: "waveClash",
          error: first
            ? `Can't run on these dates. ${runName(other)} runs until ${whenWords(other.endsAt, now)}, and only one wave event can run at a time. Pick a start on or after ${whenWords(clashEnd, now)}.`
            : `Can't repeat like this. The run on ${dayWords(run.startsAt, now)} would clash with ${runName(other)} (${spanWords(other.startsAt, other.endsAt, now)}), and only one wave event can run at a time.`,
          field: "startsAt",
          clashWith: summaryOf(other),
          ...(first ? { earliestStart: clashEnd } : {}),
        };
      }
    }
    // A holiday once a year, the hunt once a month: their ids are by year and month.
    const twin = live.find((other) => other.ref !== run.ref && other.event === run.event && other.gameId === run.gameId);
    if (twin) {
      const yearly = entry.kind === "calendar";
      return yearly || run.event === "krallen"
        ? {
            reason: yearly ? "onceAYear" : "onceAMonth",
            error: yearly
              ? `${entry.name} already runs in ${run.gameId.slice(-4)}. A holiday runs at most once a year.`
              : `The Krallen Hunt already runs in that month. It runs at most once a month.`,
            field: "startsAt",
            clashWith: summaryOf(twin),
          }
        : { reason: "sameEventClash", error: `${entry.name} already starts then.`, field: "startsAt", clashWith: summaryOf(twin) };
    }
  }
  return null;
};

const repeatWords = (repeat: RepeatKind): string =>
  ({ once: "Once", weekly: "Every week", monthly: "Every month", yearly: "Every year" })[repeat];

const lockedRefusal = (run: Run, now: number): Refusal =>
  now >= run.endsAt
    ? { reason: "ended", error: `This run of ${runName(run)} has already ended.` }
    : {
        reason: "locked",
        error: `${runName(run)} is running, so it is locked until it ends ${whenWords(run.endsAt, now)}. Nothing can be changed or stopped while it runs. A change now needs a code change.`,
      };

/** Why run `run` cannot be touched at `now` (started, or inside its last hour), or null. */
const touchRefusal = (run: Run, now: number, allowSoon: boolean): Refusal | null => {
  if (run.startsAt <= now) return lockedRefusal(run, now);
  if (!allowSoon && run.startsAt < now + MIN_LEAD) {
    return {
      reason: "tooSoon",
      error: `${runName(run)} starts in less than 1 hour (${whenWords(run.startsAt, now)}). Inside the last hour only Cancel works.`,
    };
  }
  return null;
};

/* ── Applying a change ──────────────────────────────────────────────── */

const notFound = (): Outcome => refuse("notFound", "That run is no longer in the schedule. Refresh the page.");

const done = (doc: ScheduleDoc, before: ScheduleDoc, now: number, result: Omit<Applied, "ok" | "doc">, allowSoon = false): Outcome => {
  const refusal = checkRules(before, doc, now, allowSoon);
  return refusal ? { ok: false, refusal } : { ok: true, doc, ...result };
};

/** The weekend series weekends run on from `now` (not a run by hand), or null. */
export const currentWeekendSeries = (doc: ScheduleDoc, now: number): Series | null => {
  const live = doc.series.filter((one) => one.event === "weekend" && one.weekend && !one.weekend.byHand && (one.until === null || one.until > now));
  return live.at(-1) ?? null;
};

/** The first weekend run of `series` a rules change can still reach at `now`: starting at least an hour on. */
export const firstReachableWeekend = (series: Series, now: number): number | null => {
  for (let k = 0; hasRun(series, k); k++) {
    const pattern = patternOf(series, k);
    if (pattern.startsAt >= now + MIN_LEAD && runOf(series, k).startsAt >= now + MIN_LEAD) return k;
    if (pattern.startsAt > now + CHECK_SECONDS) break;
  }
  return null;
};

/** The doc after `change` at `now`, or why not. `before` is already frozen at `now` (`freezeStarted`). */
export const applyChange = (before: ScheduleDoc, change: Change, now: number): Outcome => {
  switch (change.action) {
    case "create": {
      const entry = catalogueEntry(change.event);
      if (change.event === "weekend") {
        if (currentWeekendSeries(before, now)) return refuse("badChange", "Weekend boosts are already scheduled. Change them with the weekly rules.");
        if (change.repeat !== "weekly") return refuse("badChange", "Weekend boosts repeat every week.", { field: "repeat" });
      }
      const numbers = checkNumbers(change.event, entry.defaults, change.numbers);
      if (isRefusal(numbers)) return { ok: false, refusal: numbers };
      const last = [...before.series].reverse().find((one) => one.event === "weekend" && one.weekend && !one.weekend.byHand);
      const series: Series = {
        id: newSeriesId(before, change.event, change.startsAt),
        event: change.event,
        repeat: change.repeat,
        startsAt: change.startsAt,
        endsAt: change.startsAt + change.hours * HOUR,
        until: null,
        numbers: change.event === "weekend" ? {} : numbers,
        ...(change.event === "weekend"
          ? { weekend: last?.weekend ? { ...last.weekend, turnOffset: 0 } : defaultWeekendRules() }
          : {}),
        runs: {},
      };
      const doc = { ...before, series: [...before.series, series] };
      const first = runOf(series, 0);
      return done(doc, before, now, {
        first,
        was: null,
        cancelled: [],
        ref: first.ref,
        summary: `${entry.name} scheduled: ${whenWords(first.startsAt, now)} to ${whenWords(first.endsAt, now)}${change.repeat === "once" ? "" : `, ${repeatWords(change.repeat).toLowerCase()}`}.`,
      });
    }

    case "edit": {
      const found = runByRef(before, change.ref);
      if (!found) return notFound();
      const { series, run } = found;
      if (series.event === "weekend") return refuse("badChange", "Change a weekend with its own choices (keep, swap or skip) or the weekly rules.");
      const touch = touchRefusal(run, now, false);
      if (touch) return { ok: false, refusal: touch };
      if (run.cancelled) return refuse("badChange", "This run is cancelled. Bring it back first.");
      const startsAt = change.startsAt ?? run.startsAt;
      const endsAt = startsAt + (change.hours ?? Math.round((run.endsAt - run.startsAt) / HOUR)) * HOUR;
      const numbers = checkNumbers(series.event, run.numbers, change.numbers);
      if (isRefusal(numbers)) return { ok: false, refusal: numbers };
      const repeat = change.repeat ?? series.repeat;
      const scope: Scope = series.repeat === "once" || repeat !== series.repeat ? "later" : change.scope;
      const name = catalogueEntry(series.event).name;
      if (scope === "this") {
        const own = series.runs[String(run.k)] ?? {};
        const pattern = patternOf(series, run.k);
        const changedNumbers = JSON.stringify(numbers) !== JSON.stringify(series.numbers) ? numbers : undefined;
        const next: RunChange = {
          ...(own.boost ? { boost: own.boost } : {}),
          ...(startsAt !== pattern.startsAt ? { startsAt } : {}),
          ...(endsAt !== pattern.endsAt ? { endsAt } : {}),
          ...(changedNumbers ? { numbers: changedNumbers } : {}),
        };
        const doc = replaceSeries(before, series.id, withRun(series, run.k, next));
        const first = runOf(doc.series.find((one) => one.id === series.id)!, run.k);
        return done(doc, before, now, { first, was: run, cancelled: [], ref: first.ref, summary: `${name}: only the run of ${dayWords(run.startsAt, now)} changed.` });
      }
      // This and all later runs: a new pattern from this run on.
      const patternChanged = startsAt !== run.startsAt || endsAt !== run.endsAt || repeat !== series.repeat;
      const { doc, next } = splitAt(
        before,
        series,
        run.k,
        (carried, id) => ({
          id,
          event: series.event,
          repeat,
          startsAt,
          endsAt,
          until: series.until,
          numbers,
          runs: repeat === "once" ? Object.fromEntries(Object.entries(carried).filter(([key]) => key === "0")) : carried,
        }),
        patternChanged
      );
      const first = runOf(next, 0);
      return done(doc, before, now, {
        first,
        was: run,
        cancelled: [],
        ref: first.ref,
        summary:
          series.repeat === "once" && repeat === "once"
            ? `${name} changed: ${whenWords(first.startsAt, now)} to ${whenWords(first.endsAt, now)}.`
            : `${name}: this run and all later runs changed, from ${dayWords(first.startsAt, now)}.`,
      });
    }

    case "cancel": {
      const found = runByRef(before, change.ref);
      if (!found) return notFound();
      const { series, run } = found;
      const touch = touchRefusal(run, now, true);
      if (touch) return { ok: false, refusal: touch };
      const name = runName(run);
      const scope: Scope = series.repeat === "once" ? "this" : change.scope;
      const later = scope === "later" ? seriesRuns(series, run.startsAt, run.startsAt + CHECK_SECONDS).filter((one) => one.k >= run.k && !one.cancelled) : [];
      let doc: ScheduleDoc;
      if (series.repeat === "once" || (scope === "later" && run.k === 0)) doc = replaceSeries(before, series.id, null);
      else if (scope === "later") {
        const kept = Object.fromEntries(Object.entries(series.runs).filter(([key]) => Number(key) < run.k));
        doc = replaceSeries(before, series.id, { ...series, until: patternOf(series, run.k).startsAt, runs: kept });
      } else {
        if (run.cancelled) return refuse("badChange", "This run is already cancelled.");
        doc = replaceSeries(before, series.id, withRun(series, run.k, { ...(series.runs[String(run.k)] ?? {}), cancelled: true }));
      }
      return done(
        doc,
        before,
        now,
        {
          first: run,
          was: run,
          cancelled: scope === "later" ? later : [run],
          ref: null,
          summary:
            scope === "later"
              ? `${name}: the run of ${dayWords(run.startsAt, now)} and every later run cancelled.`
              : run.weekend
                ? `${name}: the weekend of ${dayWords(run.startsAt, now)} skipped.`
                : `${name}: the run of ${dayWords(run.startsAt, now)} cancelled.`,
        },
        true
      );
    }

    case "restore": {
      const found = runByRef(before, change.ref);
      if (!found) return notFound();
      const { series, run } = found;
      if (!run.cancelled) return refuse("badChange", "This run is not cancelled.");
      const touch = touchRefusal(run, now, false);
      if (touch) return { ok: false, refusal: touch };
      const { cancelled: _gone, ...rest } = series.runs[String(run.k)] ?? {};
      const doc = replaceSeries(before, series.id, withRun(series, run.k, rest));
      const first = runOf(doc.series.find((one) => one.id === series.id)!, run.k);
      return done(doc, before, now, { first, was: null, cancelled: [], ref: first.ref, summary: `${runName(first)}: the run of ${dayWords(first.startsAt, now)} is back.` });
    }

    case "weekend": {
      const found = runByRef(before, change.ref);
      if (!found || !found.run.weekend) return notFound();
      const { series, run } = found;
      if (series.weekend?.byHand) return refuse("badChange", "This boost was switched on by hand; it cannot be changed.");
      const skip = change.boost === "skip";
      const touch = touchRefusal(run, now, skip);
      if (touch) return { ok: false, refusal: touch };
      const own = series.runs[String(run.k)] ?? {};
      const { cancelled: _c, boost: _b, ...rest } = own;
      const rotation = run.weekend!.rotationBoost;
      const next: RunChange = skip
        ? { ...rest, ...(own.boost ? { boost: own.boost } : {}), cancelled: true }
        : change.boost === "rotation" || change.boost === rotation
          ? rest
          : { ...rest, boost: change.boost };
      const doc = replaceSeries(before, series.id, withRun(series, run.k, next));
      const first = runOf(doc.series.find((one) => one.id === series.id)!, run.k);
      const day = dayWords(run.startsAt, now);
      return done(
        doc,
        before,
        now,
        {
          first,
          was: run,
          cancelled: skip ? [run] : [],
          ref: first.ref,
          summary: skip
            ? `The weekend of ${day} skipped.`
            : first.weekend!.how === "rotation"
              ? `The weekend of ${day} keeps its turn: ${runName(first)}.`
              : `The weekend of ${day} swapped to ${runName(first)}.`,
        },
        skip
      );
    }

    case "weekendRules": {
      const series = currentWeekendSeries(before, now);
      if (!series?.weekend) return refuse("badChange", "Weekend boosts are not scheduled. Schedule them first.");
      const reachable = firstReachableWeekend(series, now);
      if (reachable === null) return refuse("badChange", "There is no weekend left to change.");
      // A new start day and time: the weekends that end before it keep the old rules.
      let k = reachable;
      if (change.startsAt !== undefined) while (hasRun(series, k + 1) && patternOf(series, k).endsAt <= change.startsAt) k++;
      const rules = series.weekend;
      const rotation = change.rotation ?? rules.rotation;
      const sameOrder = rotation.length === rules.rotation.length && rotation.every((id, i) => id === rules.rotation[i]);
      const pattern = patternOf(series, k);
      const startsAt = change.startsAt ?? pattern.startsAt;
      const hours = change.hours ?? Math.round((series.endsAt - series.startsAt) / HOUR);
      const nextRules: WeekendRules = {
        ...rules,
        rotation,
        turnOffset: sameOrder ? (((k + rules.turnOffset) % rotation.length) + rotation.length) % rotation.length : 0,
        percent: { ...rules.percent, ...(change.percent ?? {}) },
        announceHours: change.announceHours ?? rules.announceHours,
        checkinGlimmers: change.checkinGlimmers ?? rules.checkinGlimmers,
      };
      const { doc, next } = splitAt(
        before,
        series,
        k,
        (carried, id) => ({
          id,
          event: "weekend",
          repeat: "weekly",
          startsAt,
          endsAt: startsAt + hours * HOUR,
          until: series.until,
          numbers: {},
          weekend: nextRules,
          // A swap of a boost no longer in the turn order stays as it was set.
          runs: carried,
        }),
        startsAt !== pattern.startsAt || hours * HOUR !== pattern.endsAt - pattern.startsAt
      );
      const first = runOf(next, 0);
      return done(doc, before, now, {
        first,
        was: runOf(series, k),
        cancelled: [],
        ref: first.ref,
        appliesFrom: first.startsAt,
        summary: `Weekend boosts: the new weekly rules start with the weekend of ${dayWords(first.startsAt, now)}.`,
      });
    }
  }
};

/** The weekend rules a fresh weekend series starts with: the code's defaults. */
export const defaultWeekendRules = (): WeekendRules => ({
  rotation: DEFAULT_WEEKEND_SETTINGS.rotation,
  turnOffset: 0,
  percent: DEFAULT_WEEKEND_SETTINGS.percent,
  announceHours: DEFAULT_WEEKEND_SETTINGS.announceHours,
  checkinGlimmers: DEFAULT_CHECKIN_GLIMMERS,
  keyOffsetMinutes: 0,
});

/** Every other run on during `run` (cancelled ones left out), for the warning list. */
export const overlapsOf = (doc: ScheduleDoc, run: Pick<Run, "ref" | "event" | "startsAt" | "endsAt">): Overlap[] =>
  runsBetween(doc, run.startsAt, run.endsAt)
    .filter((other) => other.ref !== run.ref && !other.cancelled && overlaps(run, other))
    .sort((a, b) => a.startsAt - b.startsAt)
    .map((other) => ({
      ...summaryOf(other),
      kind: catalogueEntry(other.event).kind,
      gameId: other.gameId,
      blocks: isWaveKey(run.event) && isWaveKey(other.event),
    }));

/** The most runs on at one moment during `run`, itself included. */
export const peakAtOnce = (doc: ScheduleDoc, run: Pick<Run, "ref" | "event" | "startsAt" | "endsAt">): number => {
  const others = overlapsOf(doc, run);
  const points = [run.startsAt, ...others.map((other) => Math.max(other.startsAt, run.startsAt))];
  return Math.max(1, ...points.map((t) => 1 + others.filter((other) => other.startsAt <= t && t < other.endsAt).length));
};
