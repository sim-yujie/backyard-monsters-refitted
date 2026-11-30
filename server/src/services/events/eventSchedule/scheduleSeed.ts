import { catalogueEntry, type EventKey, type EventNumbers } from "../../../game-data/events/eventCatalogue.js";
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
 * The first stored schedule at `now`: the code's events, the old rows' weekend
 * settings and runs, every started run frozen. `legacy` empty: the built-in
 * schedule (the weekend at its defaults).
 */
export const seedScheduleDoc = (now: number, legacy: LegacyRows = {}): ScheduleDoc => {
  const weekend = legacy.weekend_events !== undefined ? readSettings(legacy.weekend_events) : DEFAULT_WEEKEND_SETTINGS;
  const doc: ScheduleDoc = {
    format: SCHEDULE_FORMAT,
    series: [
      holiday(HALLOWEEN_2026, "halloween"),
      krallen(),
      holiday(THANKSGIVING_2026, "thanksgiving"),
      holiday(CHRISTMAS_2026, "christmas"),
      frostmaw(),
      ...weekendSeries(weekend, now),
      ...legacyRunSeries(legacy),
    ],
  };
  return freezeStarted(doc, now);
};

/** The built-in schedule: the code's, unfrozen (`freezeStarted` gives the same runs either way). */
export const builtInScheduleDoc = (): ScheduleDoc => ({
  format: SCHEDULE_FORMAT,
  series: [
    holiday(HALLOWEEN_2026, "halloween"),
    krallen(),
    holiday(THANKSGIVING_2026, "thanksgiving"),
    holiday(CHRISTMAS_2026, "christmas"),
    frostmaw(),
    ...weekendSeries(DEFAULT_WEEKEND_SETTINGS, 0),
  ],
});
