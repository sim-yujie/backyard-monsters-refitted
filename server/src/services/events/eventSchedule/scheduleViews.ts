import {
  EVENT_CATALOGUE,
  REPEAT_KINDS,
  catalogueEntry,
  type CatalogueEntry,
  type EventKey,
  type EventNumbers,
} from "../../../game-data/events/eventCatalogue.js";
import { KRALLEN_HUNT_CLAIM_DAYS } from "../../../game-data/events/events.js";
import { MONSTER_MADNESS_CLAIM_DAYS } from "../../../game-data/events/monsterMadness.js";
import { WEEKEND_EVENT_IDS, WEEKEND_EVENT_INFO, WEEKEND_LIMITS, weekendLine, type WeekendEventId } from "../../../game-data/events/weekendEvents.js";
import type { ScheduleSource } from "./scheduleCache.js";
import { DAY, HOUR, patternOf, runOf, runsBetween, seriesRuns, type Run, type ScheduleDoc, type WeekendRules } from "./scheduleDoc.js";
import {
  CHECK_YEARS,
  MIN_LEAD,
  currentWeekendSeries,
  earliestStart,
  firstReachableWeekend,
  overlapsOf,
  peakAtOnce,
  runName,
  type Applied,
  type Change,
} from "./scheduleRules.js";
import { SINGAPORE_OFFSET, timeWords, whenWords } from "./scheduleWords.js";

/**
 * What the owner's Events page reads (events-sched, 30 Nov 2026): the shapes
 * of the API contract (`agent-handoffs/events-api.md`). Pure: the doc, the
 * clock and the live numbers are passed in.
 */

/** How far ahead "Coming up" lists runs; weekends only for {@link WEEKEND_ROWS}. */
export const UPCOMING_DAYS = 400;
export const WEEKEND_ROWS = 12;
/** How far back "ended" lists runs. */
export const ENDED_DAYS = 14;

export interface LiveNumbers {
  readonly playersToday: number | null;
  readonly today: string;
  readonly madness: { goal: number; players: number; reached: number; best: number; total: number } | null;
}

export type EditState = "open" | "cancelOnly" | "locked" | "ended";

export interface RunView {
  readonly ref: string;
  readonly seriesId: string;
  readonly event: EventKey;
  readonly name: string;
  readonly kind: string;
  readonly kindLabel: string;
  readonly gameId: string;
  readonly startsAt: number;
  readonly endsAt: number;
  readonly hours: number;
  readonly repeat: string;
  readonly status: "running" | "upcoming" | "ended";
  readonly cancelled: boolean;
  readonly edit: EditState;
  readonly editNote: string | null;
  readonly changedAlone: boolean;
  readonly numbers: EventNumbers;
  readonly claimUntil: number | null;
  readonly weekend: {
    readonly boost: WeekendEventId;
    readonly how: string;
    readonly rotationBoost: WeekendEventId | null;
    readonly percent: number;
    readonly line: string;
    readonly announceAt: number;
    readonly checkinGlimmers: number;
  } | null;
  readonly live: LiveNumbers | null;
}

const CLAIM_DAYS: Partial<Record<EventKey, number>> = { krallen: KRALLEN_HUNT_CLAIM_DAYS, madness: MONSTER_MADNESS_CLAIM_DAYS };

/** A run as the page shows it. */
export const runView = (run: Run, now: number, live: (run: Run) => LiveNumbers | null = () => null): RunView => {
  const entry = catalogueEntry(run.event);
  const status = now < run.startsAt ? "upcoming" : now < run.endsAt ? "running" : "ended";
  const edit: EditState =
    status === "running" ? "locked" : status === "ended" ? "ended" : run.startsAt < now + MIN_LEAD ? "cancelOnly" : "open";
  const editNote =
    edit === "locked"
      ? `Running: locked until it ends ${whenWords(run.endsAt, now)}.`
      : edit === "cancelOnly"
        ? `Starts in less than 1 hour: only Cancel works now.`
        : edit === "ended"
          ? "Ended."
          : null;
  const claimDays = CLAIM_DAYS[run.event];
  const info = run.weekend;
  return {
    ref: run.ref,
    seriesId: run.seriesId,
    event: run.event,
    name: runName(run),
    kind: entry.kind,
    kindLabel: entry.kindLabel,
    gameId: run.gameId,
    startsAt: run.startsAt,
    endsAt: run.endsAt,
    hours: Math.round((run.endsAt - run.startsAt) / HOUR),
    repeat: run.repeat,
    status,
    cancelled: run.cancelled,
    edit,
    editNote,
    changedAlone: run.changedAlone,
    numbers: run.numbers,
    claimUntil: claimDays ? run.endsAt + claimDays * DAY : entry.kind === "calendar" ? run.endsAt : null,
    weekend: info
      ? {
          boost: info.boost,
          how: info.how,
          rotationBoost: info.rotationBoost,
          percent: info.percent,
          line: weekendLine(info.boost, info.percent),
          announceAt: run.startsAt - info.announceHours * HOUR,
          checkinGlimmers: info.checkinGlimmers,
        }
      : null,
    live: status === "running" && !run.cancelled ? live(run) : null,
  };
};

/** A catalogue entry for the page. */
export const catalogueView = (entry: CatalogueEntry) => ({
  event: entry.event,
  name: entry.name,
  kind: entry.kind,
  kindLabel: entry.kindLabel,
  blurb: entry.blurb,
  usualHours: entry.usualHours,
  minHours: entry.minHours,
  maxHours: entry.maxHours,
  defaultRepeat: entry.defaultRepeat,
  allowedRepeats: entry.event === "weekend" ? ["weekly"] : REPEAT_KINDS,
  onlyOneAtATime: entry.kind === "wave",
  numbers: entry.numbers,
  defaults: entry.defaults,
  facts: entry.facts,
});

const weekendRulesOf = (rules: WeekendRules, startsAt: number, endsAt: number) => {
  const local = new Date((startsAt + SINGAPORE_OFFSET) * 1000);
  return {
    rotation: rules.rotation,
    percent: rules.percent,
    hours: Math.round((endsAt - startsAt) / HOUR),
    announceHours: rules.announceHours,
    checkinGlimmers: rules.checkinGlimmers,
    startDay: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][local.getUTCDay()]!,
    startTime: timeWords(startsAt),
  };
};

/** The weekend card: on or off, the weekly rules, when a change would start. */
export const weekendView = (doc: ScheduleDoc, now: number) => {
  const series = currentWeekendSeries(doc, now);
  const k = series ? firstReachableWeekend(series, now) : null;
  const first = series && k !== null ? patternOf(series, k) : null;
  return {
    on: series !== null,
    rules: series?.weekend ? weekendRulesOf(series.weekend, first?.startsAt ?? series.startsAt, first?.endsAt ?? series.endsAt) : null,
    appliesFrom: first?.startsAt ?? null,
    boosts: WEEKEND_EVENT_IDS.map((id) => ({ id, name: WEEKEND_EVENT_INFO[id].title, line: WEEKEND_EVENT_INFO[id].line })),
    limits: {
      minPercent: WEEKEND_LIMITS.minPercent,
      maxPercent: WEEKEND_LIMITS.maxPercent,
      minHours: WEEKEND_LIMITS.minLengthHours,
      maxHours: WEEKEND_LIMITS.maxLengthHours,
      maxAnnounceHours: WEEKEND_LIMITS.maxAnnounceHours,
      maxCheckinGlimmers: 1000,
      maxRotation: 12,
    },
  };
};

export interface ScheduleMeta {
  readonly version: number;
  readonly source: ScheduleSource;
  readonly updatedAt: string | null;
  readonly updatedBy: number | null;
}

/** The whole Events page. */
export const scheduleView = (doc: ScheduleDoc, meta: ScheduleMeta, now: number, live: (run: Run) => LiveNumbers | null) => {
  const runs = runsBetween(doc, now - ENDED_DAYS * DAY, now + UPCOMING_DAYS * DAY);
  const running = runs.filter((run) => !run.cancelled && run.startsAt <= now && now < run.endsAt).sort((a, b) => a.endsAt - b.endsAt);
  let weekends = 0;
  const upcoming = runs
    .filter((run) => run.startsAt > now)
    .sort((a, b) => a.startsAt - b.startsAt)
    .filter((run) => run.event !== "weekend" || ++weekends <= WEEKEND_ROWS);
  const ended = runs.filter((run) => !run.cancelled && run.endsAt <= now).sort((a, b) => b.endsAt - a.endsAt);
  const scheduled = new Set([...running, ...upcoming].filter((run) => !run.cancelled).map((run) => run.event));
  return {
    now,
    version: meta.version,
    source: meta.source,
    updatedAt: meta.updatedAt,
    updatedBy: meta.updatedBy,
    timeZone: "Asia/Singapore",
    catalogue: EVENT_CATALOGUE.map(catalogueView),
    running: running.map((run) => runView(run, now, live)),
    upcoming: upcoming.map((run) => runView(run, now, live)),
    ended: ended.map((run) => runView(run, now, live)),
    notScheduled: EVENT_CATALOGUE.filter((entry) => !scheduled.has(entry.event)).map((entry) => ({
      event: entry.event,
      name: entry.name,
      kind: entry.kind,
      kindLabel: entry.kindLabel,
      usualHours: entry.usualHours,
    })),
    weekend: weekendView(doc, now),
    liveCount: running.length,
    earliestStart: earliestStart(now),
    limits: { minLeadSeconds: MIN_LEAD, waveCheckYears: CHECK_YEARS, upcomingDays: UPCOMING_DAYS, weekendRows: WEEKEND_ROWS },
  };
};

/** One run, for its edit sheet. */
export const runDetailView = (doc: ScheduleDoc, run: Run, meta: ScheduleMeta, now: number, live: (run: Run) => LiveNumbers | null) => {
  const series = doc.series.find((one) => one.id === run.seriesId)!;
  const next = seriesRuns(series, run.endsAt, run.endsAt + CHECK_YEARS * 366 * DAY)
    .filter((one) => one.k > run.k)
    .slice(0, 6);
  return {
    now,
    version: meta.version,
    run: runView(run, now, live),
    event: catalogueView(catalogueEntry(run.event)),
    series: { id: series.id, repeat: series.repeat, next: next.map((one) => runView(one, now)) },
    overlaps: overlapsOf(doc, run),
    earliestStart: earliestStart(now),
  };
};

const NUMBER_LABELS = (event: EventKey) => new Map(catalogueEntry(event).numbers.map((field) => [field.key, field.label]));

/** What a check or a save tells the confirm sheet. */
export const previewView = (before: ScheduleDoc, applied: Applied, change: Change, now: number) => {
  const first = applied.first;
  const was = applied.was;
  const scope = change.action === "edit" || change.action === "cancel" ? change.scope : "this";
  const isCancel = change.action === "cancel" || (change.action === "weekend" && change.boost === "skip");
  const series = first ? applied.doc.series.find((one) => one.id === first.seriesId) : null;
  const later =
    first && series && !isCancel && first.repeat !== "once"
      ? seriesRuns(series, first.endsAt, first.endsAt + CHECK_YEARS * 366 * DAY)
          .filter((one) => one.k > first.k && !one.cancelled)
          .slice(0, 4)
          .map((one) => ({ startsAt: one.startsAt, endsAt: one.endsAt }))
      : [];
  const changes: { field: string; label: string; from: unknown; to: unknown }[] = [];
  if (first && was && !isCancel) {
    if (first.startsAt !== was.startsAt) changes.push({ field: "startsAt", label: "Starts", from: was.startsAt, to: first.startsAt });
    if (first.endsAt !== was.endsAt) changes.push({ field: "endsAt", label: "Ends", from: was.endsAt, to: first.endsAt });
    if (first.repeat !== was.repeat) changes.push({ field: "repeat", label: "Repeats", from: was.repeat, to: first.repeat });
    if (first.weekend && was.weekend && first.weekend.boost !== was.weekend.boost) {
      changes.push({ field: "boost", label: "Boost", from: was.weekend.boost, to: first.weekend.boost });
    }
    const labels = NUMBER_LABELS(first.event);
    for (const [key, value] of Object.entries(first.numbers)) {
      if (JSON.stringify(value) !== JSON.stringify(was.numbers[key])) {
        changes.push({ field: `numbers.${key}`, label: labels.get(key) ?? key, from: was.numbers[key], to: value });
      }
    }
  }
  const affects =
    change.action === "create"
      ? first && first.repeat !== "once"
        ? `A new series: ${({ weekly: "every week", monthly: "every month", yearly: "every year" } as Record<string, string>)[first.repeat]} from ${whenWords(first.startsAt, now)}`
        : "A new run"
      : change.action === "restore"
        ? "Brings this run back"
        : change.action === "weekendRules"
          ? `Every weekend from ${whenWords(applied.appliesFrom ?? first?.startsAt ?? now, now)}`
          : scope === "later" || (change.action === "edit" && first?.repeat !== was?.repeat)
            ? "This run and all later runs"
            : "Only this run";
  const boostView = (run: Run | null, skipped: boolean) =>
    run?.weekend
      ? {
          boost: skipped ? null : run.weekend.boost,
          name: skipped ? null : WEEKEND_EVENT_INFO[run.weekend.boost].title,
          line: skipped ? null : weekendLine(run.weekend.boost, run.weekend.percent),
          how: skipped ? "skipped" : run.weekend.how,
        }
      : null;
  const weekendsFrom = (from: number) => {
    const list = runsBetween(applied.doc, from, from + 60 * DAY)
      .filter((run) => run.event === "weekend" && run.startsAt >= from && !applied.doc.series.find((one) => one.id === run.seriesId)?.weekend?.byHand)
      .sort((a, b) => a.startsAt - b.startsAt)
      .slice(0, 4);
    return list.map((run) => ({
      startsAt: run.startsAt,
      endsAt: run.endsAt,
      boost: run.cancelled ? null : run.weekend!.boost,
      name: run.cancelled ? null : WEEKEND_EVENT_INFO[run.weekend!.boost].title,
      line: run.cancelled ? null : weekendLine(run.weekend!.boost, run.weekend!.percent),
      percent: run.weekend!.percent,
      how: run.weekend!.how,
    }));
  };
  const cancelled = applied.cancelled;
  const seriesOfCancel = cancelled[0] ? before.series.find((one) => one.id === cancelled[0]!.seriesId) : null;
  const endless = scope === "later" && change.action === "cancel" && seriesOfCancel?.until === null && seriesOfCancel.repeat !== "once";
  return {
    preview: {
      action: change.action,
      scope,
      affects,
      event: first?.event ?? null,
      name: first ? runName(first) : null,
      startsAt: first?.startsAt ?? null,
      endsAt: first?.endsAt ?? null,
      hours: first ? Math.round((first.endsAt - first.startsAt) / HOUR) : null,
      repeat: first?.repeat ?? null,
      numbers: change.action === "weekendRules" ? weekendRulesAfter(applied) : (first?.numbers ?? null),
      was:
        change.action === "create" || change.action === "restore"
          ? null
          : change.action === "weekendRules"
            ? weekendRulesBefore(before, now)
            : was
              ? { startsAt: was.startsAt, endsAt: was.endsAt, hours: Math.round((was.endsAt - was.startsAt) / HOUR), repeat: was.repeat, numbers: was.numbers }
              : null,
      changes: change.action === "weekendRules" ? weekendRuleChanges(before, applied, now) : changes,
      nextRuns: later,
      lockFrom: isCancel || !first ? null : first.startsAt,
      ...(isCancel
        ? {
            cancels: {
              count: endless ? null : cancelled.length,
              endless,
              runs: cancelled.slice(0, 4).map((run) => ({ ref: run.ref, gameId: run.gameId, startsAt: run.startsAt, endsAt: run.endsAt, name: runName(run) })),
            },
          }
        : {}),
      ...(change.action === "weekend"
        ? { weekend: { before: boostView(was, was?.cancelled === true), after: boostView(first, change.boost === "skip") } }
        : {}),
      ...(change.action === "weekendRules" && applied.appliesFrom !== undefined
        ? { appliesFrom: applied.appliesFrom, weekends: weekendsFrom(applied.appliesFrom) }
        : {}),
    },
    overlaps: isCancel || !first ? [] : overlapsOf(applied.doc, first),
    peakAtOnce: isCancel || !first ? 1 : peakAtOnce(applied.doc, first),
  };
};

const rulesOfSeries = (doc: ScheduleDoc, now: number) => {
  const series = currentWeekendSeries(doc, now);
  if (!series?.weekend) return null;
  const k = firstReachableWeekend(series, now) ?? 0;
  const run = runOf(series, k);
  return weekendRulesOf(series.weekend, run.startsAt, run.endsAt);
};

const weekendRulesBefore = (before: ScheduleDoc, now: number) => rulesOfSeries(before, now);

const weekendRulesAfter = (applied: Applied) => {
  const first = applied.first;
  const series = first ? applied.doc.series.find((one) => one.id === first.seriesId) : null;
  return series?.weekend && first ? weekendRulesOf(series.weekend, first.startsAt, first.endsAt) : null;
};

const RULE_LABELS: Record<string, string> = {
  rotation: "Turn order",
  percent: "Boost sizes",
  hours: "Length",
  announceHours: "Pop-up before the start",
  checkinGlimmers: "Check-in Glimmers",
  startDay: "Start day",
  startTime: "Start time",
};

const weekendRuleChanges = (before: ScheduleDoc, applied: Applied, now: number) => {
  const from = weekendRulesBefore(before, now) as Record<string, unknown> | null;
  const to = weekendRulesAfter(applied) as Record<string, unknown> | null;
  if (!from || !to) return [];
  return Object.keys(RULE_LABELS)
    .filter((key) => JSON.stringify(from[key]) !== JSON.stringify(to[key]))
    .map((key) => ({ field: key, label: RULE_LABELS[key]!, from: from[key], to: to[key] }));
};
