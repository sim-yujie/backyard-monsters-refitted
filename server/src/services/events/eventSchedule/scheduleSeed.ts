import { EVENT_KEYS, catalogueEntry, type EventKey, type EventNumbers } from "../../../game-data/events/eventCatalogue.js";
import { CHRISTMAS_2026, HALLOWEEN_2026, KRALLEN_HUNT_FIRST, KRALLEN_HUNT_GOALS, THANKSGIVING_2026, krallenHunt } from "../../../game-data/events/events.js";
import { FROST_RAIDS_END, FROST_RAIDS_START } from "../../../game-data/events/frostRaids.js";
import { DEFAULT_WEEKEND_SETTINGS, WEEKEND_CHECKIN_COINS, type WeekendSettings } from "../../../game-data/events/weekendEvents.js";
import { readRuns as readMadnessRuns } from "../monsterMadnessRuns.js";
import { readRuns as readWaveRuns } from "../waves/waveRuns.js";
import { readSettings } from "../weekendSettings.js";
import { dayOfDate } from "../weekendSchedule.js";
import { DAY, freezeStarted, SCHEDULE_FORMAT, type RunChange, type ScheduleDoc, type Series } from "./scheduleDoc.js";

/**
 * The schedule as first stored (events-sched, 30 Nov 2026): every event's
 * dates and numbers as they were in code, and the runs the owner had set from
 * the old dashboard (`bym.game_setting`: `weekend_events`, `monster_madness`,
 * `wave_events`), read in the database it runs against. Every run that has
 * started by `now` is frozen at once ("copied at start"), so the running
 * Thanksgiving and Krallen Hunt keep their ids, windows and numbers.
 *
 * Without the old rows (`legacy` empty) it is the BUILT-IN schedule the game
 * falls back to when the stored one cannot be read.
 */

const seconds = (iso: string): number => Math.floor(Date.parse(iso) / 1000);

/** The old dashboard's rows, by `game_setting` key; any may be missing. */
export type LegacyRows = Readonly<Record<string, unknown>>;

const defaults = (event: EventKey, over: EventNumbers = {}): EventNumbers => ({ ...catalogueEntry(event).defaults, ...over });

const holiday = (template: typeof HALLOWEEN_2026, event: "halloween" | "thanksgiving" | "christmas"): Series => ({
  id: event,
  event,
  repeat: "yearly",
  startsAt: seconds(template.startsAt),
  endsAt: seconds(template.endsAt),
  until: null,
  numbers: defaults(event, {
    ...(template.coins ? { dayGlimmers: template.coins.perCalendarDay, tierGlimmers: template.coins.milestones } : {}),
  }),
  runs: {},
});

const krallen = (): Series => {
  const first = krallenHunt(KRALLEN_HUNT_FIRST.year, KRALLEN_HUNT_FIRST.month);
  return {
    id: "krallen",
    event: "krallen",
    repeat: "monthly",
    startsAt: seconds(first.startsAt),
    endsAt: seconds(first.endsAt),
    until: null,
    numbers: defaults("krallen", { goals: KRALLEN_HUNT_GOALS }),
    runs: {},
  };
};

const frostmaw = (): Series => ({
  id: "frostmaw",
  event: "frostmaw",
  repeat: "yearly",
  startsAt: FROST_RAIDS_START,
  endsAt: FROST_RAIDS_END,
  until: null,
  numbers: defaults("frostmaw"),
  runs: {},
});

/**
 * The weekend boosts as the old settings ran them (`weekendSchedule.ts`): a
 * weekly series from `firstWeekend`, the rotation's turn by weeks since then,
 * each weekend's swap or skip as that run's own change, switched off as no
 * runs at all. A "Run now" run still on at `now` becomes a run by hand of
 * its own; one already over is dropped (the old panel's stale "Running by
 * hand").
 */
export const weekendSeries = (settings: WeekendSettings, now: number): Series[] => {
  const firstDay = dayOfDate(settings.firstWeekend) ?? dayOfDate(DEFAULT_WEEKEND_SETTINGS.firstWeekend)!;
  const offset = settings.utcOffsetMinutes * 60;
  const startsAt = firstDay * DAY - offset;
  const off = !settings.enabled || settings.rotation.length === 0;
  const runs: Record<string, RunChange> = {};
  for (const [key, value] of Object.entries(settings.overrides)) {
    const day = dayOfDate(key);
    if (day === null || day < firstDay || (day - firstDay) % 7 !== 0) continue;
    runs[String((day - firstDay) / 7)] = value === "skip" ? { cancelled: true } : { boost: value };
  }
  const rules = {
    rotation: settings.rotation,
    turnOffset: 0,
    percent: settings.percent,
    announceHours: settings.announceHours,
    checkinGlimmers: WEEKEND_CHECKIN_COINS,
    keyOffsetMinutes: settings.utcOffsetMinutes,
  };
  const series: Series[] = [
    {
      id: "weekend",
      event: "weekend",
      repeat: "weekly",
      startsAt,
      endsAt: startsAt + settings.lengthHours * 3600,
      until: off ? startsAt : null,
      numbers: {},
      weekend: rules,
      runs,
    },
  ];
  const forced = settings.forced;
  if (settings.enabled && forced && now < forced.until) {
    series.push({
      id: `weekend-byhand-${forced.since}`,
      event: "weekend",
      repeat: "once",
      startsAt: forced.since,
      endsAt: forced.until,
      until: null,
      numbers: {},
      weekend: { ...rules, rotation: [forced.id], announceHours: 0, byHand: true },
      runs: {},
    });
  }
  return series;
};

/** The runs the old dashboard started by hand, each a run of its own. */
const legacyRunSeries = (legacy: LegacyRows): Series[] => {
  const once = (id: string, event: EventKey, startsAt: number, endsAt: number): Series => ({
    id,
    event,
    repeat: "once",
    startsAt,
    endsAt,
    until: null,
    numbers: defaults(event),
    runs: {},
  });
  const madness = legacy.monster_madness ? readMadnessRuns(legacy.monster_madness) : [];
  const waves = legacy.wave_events ? readWaveRuns(legacy.wave_events) : [];
  const ids = new Set<string>();
  const out: Series[] = [];
  for (const run of madness) {
    const id = `madness-${run.startsAt}`;
    if (!ids.has(id)) out.push(once(id, "madness", run.startsAt, run.endsAt));
    ids.add(id);
  }
  for (const run of waves) {
    const id = `${run.event}-${run.startsAt}`;
    if (!ids.has(id)) out.push(once(id, run.event as EventKey, run.startsAt, run.endsAt));
    ids.add(id);
  }
  return out;
};

/**
 * An event's series as set in code: the ones with fixed dates (the
 * holidays, the Krallen Hunt, the frost raids, the weekend boosts); none for
 * the events that run only when the owner schedules them (the wave events,
 * Monster Madness: "Not scheduled" until then).
 *
 * A NEW EVENT WITH FIXED DATES: add its case here (and its catalogue entry,
 * `eventCatalogue.ts`); the next server start adds it to the stored
 * schedule by itself ({@link addMissingEvents}).
 */
export const codeSeries = (event: EventKey, weekend: WeekendSettings = DEFAULT_WEEKEND_SETTINGS, now = 0): Series[] => {
  switch (event) {
    case "halloween":
      return [holiday(HALLOWEEN_2026, "halloween")];
    case "krallen":
      return [krallen()];
    case "thanksgiving":
      return [holiday(THANKSGIVING_2026, "thanksgiving")];
    case "christmas":
      return [holiday(CHRISTMAS_2026, "christmas")];
    case "frostmaw":
      return [frostmaw()];
    case "weekend":
      return weekendSeries(weekend, now);
    default:
      return [];
  }
};

/** The events with code dates, in the schedule's order (the old `EVENTS` list's). */
const CODE_ORDER: readonly EventKey[] = ["halloween", "krallen", "thanksgiving", "christmas", "frostmaw", "weekend"];

const codeSchedule = (weekend: WeekendSettings, now: number): Series[] => [
  ...CODE_ORDER.flatMap((event) => codeSeries(event, weekend, now)),
  ...EVENT_KEYS.filter((event) => !CODE_ORDER.includes(event)).flatMap((event) => codeSeries(event, weekend, now)),
];

/**
 * The first stored schedule at `now`: the code's events, the old rows' weekend
 * settings and runs, every started run frozen. `legacy` empty: the built-in
 * schedule (the weekend at its defaults).
 */
export const seedScheduleDoc = (now: number, legacy: LegacyRows = {}): ScheduleDoc => {
  const weekend = legacy.weekend_events !== undefined ? readSettings(legacy.weekend_events) : DEFAULT_WEEKEND_SETTINGS;
  const doc: ScheduleDoc = {
    format: SCHEDULE_FORMAT,
    series: [...codeSchedule(weekend, now), ...legacyRunSeries(legacy)],
    known: EVENT_KEYS,
  };
  return freezeStarted(doc, now);
};

/** The built-in schedule: the code's, unfrozen (`freezeStarted` gives the same runs either way). */
export const builtInScheduleDoc = (): ScheduleDoc => ({
  format: SCHEDULE_FORMAT,
  series: codeSchedule(DEFAULT_WEEKEND_SETTINGS, 0),
  known: EVENT_KEYS,
});

/**
 * The stored doc with every catalogue event it has never met added (lead,
 * 30 Nov 2026: an event a developer builds later must reach the owner's
 * page without anyone editing the schedule): its code series if it has fixed
 * dates, else nothing (it shows as "Not scheduled"). Existing series and runs
 * are left exactly as they are; an event the doc already knows, or already
 * has a series of, is never added again. The same doc when nothing is new.
 */
export const addMissingEvents = (doc: ScheduleDoc, now: number): { doc: ScheduleDoc; added: EventKey[] } => {
  const known = new Set<EventKey>([...(doc.known ?? []), ...doc.series.map((one) => one.event)]);
  const added = EVENT_KEYS.filter((event) => !known.has(event));
  if (added.length === 0 && doc.known && doc.known.length === known.size) return { doc, added };
  const series = added.flatMap((event) => codeSeries(event, DEFAULT_WEEKEND_SETTINGS, now));
  const next: ScheduleDoc = { ...doc, series: [...doc.series, ...series], known: [...known, ...added] };
  return { doc: series.length > 0 ? freezeStarted(next, now) : next, added };
};
