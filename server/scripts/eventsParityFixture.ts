/**
 * The parity proof's fixtures (`eventsParity.ts`): the old `bym.game_setting`
 * rows, and how this version of the code takes them in. THIS version (the
 * stored events schedule): the rows are seeded into a schedule doc at `now`
 * (`scheduleSeed.ts`, as the server's first start does) and held in memory;
 * the game's lists are rebuilt at each sample's time (`atSample`), as the
 * server's minute refresh does.
 */
import { gameSchedule, holdSchedule } from "../src/services/events/eventSchedule/scheduleCache.js";
import { seedScheduleDoc } from "../src/services/events/eventSchedule/scheduleSeed.js";
import type { ScheduleDoc } from "../src/services/events/eventSchedule/scheduleDoc.js";
import { frostChanceAt, frostRaidsAwake } from "../src/services/raids/frostRaid.js";
import { activeRun } from "../src/services/events/weekendSchedule.js";
import { weekendSettings } from "../src/services/events/weekendSettings.js";
import { WEEKEND_CHECKIN_COINS } from "../src/services/events/weekendCoins.js";
import { huntGoalsOf, krallenHuntMinimum } from "../src/game-data/events/events.js";
import { calendarEvents } from "../src/services/events/liveEvents.js";

const DAY = 86_400;

/** Live's rows, read 30 Nov 2026 (read-only): only `weekend_events`, at its defaults. */
const LIVE_WEEKEND = {
  forced: null,
  enabled: true,
  percent: { hatch: 30, study: 30, plunder: 30, builders: 30 },
  rotation: ["builders", "plunder", "study", "hatch"],
  overrides: {},
  lengthHours: 48,
  firstWeekend: "2026-11-14",
  announceHours: 24,
  utcOffsetMinutes: 0,
};

/** The `game_setting` rows of a fixture at `now`. */
export const fixtureRows = (name: string, now: number): Record<string, unknown> => {
  if (name === "live") return { weekend_events: LIVE_WEEKEND };
  if (name === "busy") {
    return {
      weekend_events: {
        ...LIVE_WEEKEND,
        forced: { id: "hatch", since: now - 3600, until: now + 5 * 3600 },
        overrides: { "2026-12-12": "study", "2026-12-19": "skip" },
      },
      monster_madness: { runs: [{ startsAt: now - 5 * DAY, endsAt: now - DAY }] },
      wave_events: {
        runs: [
          { event: "brukwar", startsAt: now - 20 * DAY, endsAt: now - 15 * DAY },
          { event: "wmi1", startsAt: now - 2 * DAY, endsAt: now + 5 * DAY },
        ],
      },
    };
  }
  throw new Error(`Unknown fixture ${name}`);
};

let doc: ScheduleDoc | null = null;

/** Seeds the fixture's rows into a schedule at `now` and holds it, as the server's first start does. */
export const installFixture = (name: string, now: number): void => {
  doc = seedScheduleDoc(now, fixtureRows(name, now));
  holdSchedule(doc, { now });
};

/** Rebuilds the game's lists at `t`, as the server's minute refresh would have by then. */
export const atSample = (t: number): void => {
  if (doc && gameSchedule().builtAt < t) holdSchedule(doc, { now: t });
};

/** Frost raids at `t`, and the windows' edges. */
export const frostAt = (t: number) => ({
  state: { awake: frostRaidsAwake(t), percent: frostChanceAt(t) },
  boundaries: gameSchedule().frost.flatMap((window) => [window.startsAt, window.endsAt]),
});

/** What a weekend check-in pays at `t`. */
export const checkinCoinsAt = (t: number): number => activeRun(weekendSettings(), t)?.checkinCoins ?? WEEKEND_CHECKIN_COINS;

/** The hunt's minimum by Krallen level at the start (0-5) at `t`: the hunt on then, else the code's goals. */
export const krallenMinimumsAt = (t: number): number[] => {
  const hunt = calendarEvents().find((event) => event.kind === "krallen" && Date.parse(event.startsAt) / 1000 <= t && t < Date.parse(event.endsAt) / 1000);
  return [0, 1, 2, 3, 4, 5].map((level) => krallenHuntMinimum(level, huntGoalsOf(hunt)));
};
