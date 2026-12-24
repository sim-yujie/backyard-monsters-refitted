import { REAL_DAY_SECONDS, frostDaySeconds } from "../../../config/FrostmawDevClock.js";
import type { EventKey, EventNumbers } from "../../../game-data/events/eventCatalogue.js";
import {
  CHRISTMAS_2026,
  HALLOWEEN_2026,
  THANKSGIVING_2026,
  krallenAuraUntil,
  krallenHuntEvent,
  withEventCoins,
  type EventDefinition,
} from "../../../game-data/events/events.js";
import { FROST_AFTER_CHAIN_PERCENT, FROST_CHAIN_GAP_HOURS } from "../../../game-data/events/frostRaids.js";
import {
  WASTELAND_HELPER_MIN_DAMAGE,
  WASTELAND_HELPER_SHINY,
  WASTELAND_HELPS_PER_DAY,
  WASTELAND_LOOT_EACH,
  WASTELAND_LOOT_GOO,
  WASTELAND_RING_DAYS,
} from "../../../game-data/events/wastelandNumbers.js";
import { WEEKEND_EVENT_INFO, weekendLine, type WeekendSettings } from "../../../game-data/events/weekendEvents.js";
import { brukwarPrizes, carnagePrizes, type YardEventDefinition } from "../../../game-data/events/yardEvents.js";
import type { MonsterMadnessRun } from "../monsterMadnessRuns.js";
import { brukwarWavePrizes, flashWavePrizes } from "../waves/waveRewards.js";
import type { WaveRun } from "../waves/waveRuns.js";
import type { WaveEventDefinition } from "../waves/waveTypes.js";
import type { WeekendRun } from "../weekendSchedule.js";
import { DAY, HOUR, runsBetween, type Run, type ScheduleDoc } from "./scheduleDoc.js";

/**
 * What the game reads off the stored events schedule: the schedule's runs
 * turned into the shapes the game already knew (events-sched, 30 Nov 2026).
 *
 * - the holidays and the Krallen Hunt as `EventDefinition`s
 *   (`liveEvents.ts`), each run with its own id, window and numbers;
 * - Monster Madness runs (`monsterMadnessRuns.ts`) and wave event runs
 *   (`waves/waveRuns.ts`), each with its own numbers;
 * - the weekend boosts as `WeekendSettings` carrying their runs
 *   (`weekendSchedule.ts`);
 * - the Frostmaw runs: their windows, after-chain chance and step gap (`raids/frostRaid.ts`, `raids/frostChain.ts`).
 *
 * Cancelled runs are left out everywhere. Weekend boosts and frost raids
 * never become `EventDefinition`s: players' Events list is as before.
 */

/** How far ahead of the build time the game's lists reach: a run shows 30 days before it starts. */
export const GAME_AHEAD_DAYS = 460;
/** How far back the weekend runs reach (a boost is read at a cost's start time). */
export const WEEKEND_BACK_DAYS = 30;
/** How far ahead the weekend runs reach (the "next" weekend looks 8 weeks on). */
export const WEEKEND_AHEAD_DAYS = 70;

export interface GameSchedule {
  /** When these lists were built. */
  readonly builtAt: number;
  /** The holidays and the Krallen Hunt, oldest first per series. */
  readonly calendarEvents: readonly EventDefinition[];
  readonly madnessRuns: readonly MonsterMadnessRun[];
  readonly waveRuns: readonly WaveRun[];
  readonly weekend: WeekendSettings;
  readonly frost: readonly FrostWindow[];
}

export interface FrostWindow {
  readonly startsAt: number;
  readonly endsAt: number;
  /** Once a player's chain is done, of every hundred of their wild raids this many are Frostmaw's. */
  readonly chance: number;
  /** Hours from one step of the chain to the next (`raids/frostChain.ts`). */
  readonly gapHours: number;
  /** The Frozen Wasteland (`wasteland/`): the day of the run each ring opens on, outermost first. */
  readonly ringDays: readonly number[];
  /** What a player banks from each ring's yard beaten flat: each of Twigs, Pebbles and Putty (`wastelandLoot.ts`). */
  readonly lootEach: readonly number[];
  /** The same for Goo. */
  readonly lootGoo: readonly number[];
  /** Shiny a friend earns for helping on a yard of a player who called for help (at least `helperMinDamage` points; a helper never clears). */
  readonly helperShiny: number;
  /** The damage, in points of the yard, a helper's attack must add itself to be paid. */
  readonly helperMinDamage: number;
  /** The most helps a day one helper is paid for. */
  readonly helpsPerDay: number;
  /**
   * Real seconds in one of this run's days, only on a dev server with
   * Frostmaw's fast clock (`config/FrostmawDevClock.ts`); absent: a real day.
   */
  readonly daySeconds?: number;
}

const iso = (seconds: number): string => new Date(seconds * 1000).toISOString().replace(".000Z", "Z");

const one = (numbers: EventNumbers, key: string, fallback: number): number => {
  const value = numbers[key];
  return typeof value === "number" ? value : fallback;
};
const row = (numbers: EventNumbers, key: string): readonly number[] | null => {
  const value = numbers[key];
  return Array.isArray(value) ? value : null;
};

/** A row of numbers the run holds, or the fallback when it holds none of that length (a run scheduled before the row existed). */
const rowOf = (numbers: EventNumbers, key: string, fallback: readonly number[]): readonly number[] => {
  const value = row(numbers, key);
  return value && value.length === fallback.length ? value : fallback;
};

const HOLIDAY_TEMPLATES: Readonly<Record<string, EventDefinition>> = {
  halloween: HALLOWEEN_2026,
  thanksgiving: THANKSGIVING_2026,
  christmas: CHRISTMAS_2026,
};

/** A holiday run as an event: its template with its own id, dates and Glimmers. */
export const holidayEvent = (run: Run): EventDefinition => {
  const template = HOLIDAY_TEMPLATES[run.event]!;
  const tiers = row(run.numbers, "tierGlimmers");
  return withEventCoins({
    ...template,
    id: run.gameId,
    startsAt: iso(run.startsAt),
    endsAt: iso(run.endsAt),
    coins: {
      perCalendarDay: one(run.numbers, "dayGlimmers", template.coins?.perCalendarDay ?? 0),
      milestones: tiers ?? template.coins?.milestones ?? [],
    },
  });
};

/**
 * When the aura won in Krallen Hunt `run` runs out: the end of the next hunt
 * that runs (owner: the aura holds until the end of the next hunt), or, with
 * none scheduled, the first of the month after next (the old rule).
 */
export const krallenAuraEnd = (run: Run, hunts: readonly Run[]): number => {
  const next = hunts
    .filter((other) => !other.cancelled && other.startsAt > run.startsAt)
    .sort((a, b) => a.startsAt - b.startsAt)[0];
  if (next) return next.endsAt;
  const start = new Date(run.patternStartsAt * 1000);
  return krallenAuraUntil(start.getUTCFullYear(), start.getUTCMonth() + 1);
};

const krallenEvent = (run: Run, hunts: readonly Run[]): EventDefinition =>
  krallenHuntEvent({
    id: run.gameId,
    startsAt: iso(run.startsAt),
    endsAt: iso(run.endsAt),
    goals: row(run.numbers, "goals") ?? [],
    auraUntil: krallenAuraEnd(run, hunts),
  });

const WAVE_KEYS: readonly EventKey[] = ["wmi1", "wmi2", "carnage", "brukwar"];
export const isWaveKey = (event: EventKey): boolean => WAVE_KEYS.includes(event);

/** A wave event with a run's own prizes. */
export const waveEventWithNumbers = (event: WaveEventDefinition, numbers: EventNumbers | undefined): WaveEventDefinition => {
  if (!numbers) return event;
  if (event.key === "wmi1" || event.key === "wmi2") {
    const bonus = row(numbers, "bonusGlimmers");
    return {
      ...event,
      prizes: flashWavePrizes({
        ordinary: one(numbers, "waveGlimmers", 0),
        totemWave: one(numbers, "totemWaveGlimmers", 0),
        bonus1: bonus?.[0] ?? 0,
        bonus2: bonus?.[1] ?? 0,
      }),
    };
  }
  if (event.key === "brukwar") return { ...event, prizes: brukwarWavePrizes(event.waves.length, one(numbers, "waveGlimmers", 0)) };
  return event;
};

/** A Brukkarg attack event with a run's own yard prizes. */
export const yardEventWithNumbers = (event: YardEventDefinition, numbers: EventNumbers | undefined): YardEventDefinition => {
  const glimmers = numbers ? row(numbers, "yardGlimmers") : null;
  if (!glimmers) return event;
  // A run stored before the bonus yards has no numbers for them: the code's stand.
  const bonus = (numbers && row(numbers, "bonusYardGlimmers")) ?? undefined;
  return { ...event, prizes: event.key === "carnage" ? carnagePrizes(glimmers) : brukwarPrizes(glimmers, bonus) };
};

/** A weekend run as the weekend code reads it. */
export const weekendRunOf = (run: Run): WeekendRun | null => {
  const info = run.weekend;
  if (!info || run.cancelled || !(info.percent > 0)) return null;
  return {
    id: info.boost,
    title: WEEKEND_EVENT_INFO[info.boost].title,
    line: weekendLine(info.boost, info.percent),
    percent: info.percent,
    key: run.gameId,
    startsAt: run.startsAt,
    endsAt: run.endsAt,
    announceAt: run.startsAt - info.announceHours * HOUR,
    forced: info.how === "byHand",
    checkinCoins: info.checkinGlimmers,
  };
};

/**
 * The weekend boosts as settings for the weekend code: the rules of the
 * weekend series on now (or next) for the fields the old code still reads,
 * and every run from {@link WEEKEND_BACK_DAYS} back to
 * {@link WEEKEND_AHEAD_DAYS} on, which `weekendSchedule.ts` reads instead of
 * working the rotation out itself.
 */
const weekendSettingsOf = (doc: ScheduleDoc, runs: readonly Run[], now: number): WeekendSettings => {
  const weekendSeries = doc.series.filter((one) => one.event === "weekend" && one.weekend && !one.weekend.byHand);
  const current =
    weekendSeries.find((one) => one.until === null || one.until > now) ?? weekendSeries.at(-1) ?? null;
  const rules = current?.weekend;
  const weekendRuns = runs
    .filter((run) => run.event === "weekend")
    .map(weekendRunOf)
    .filter((run): run is WeekendRun => run !== null)
    .sort((a, b) => a.startsAt - b.startsAt);
  return {
    enabled: true,
    rotation: rules?.rotation ?? [],
    percent: rules?.percent ?? { builders: 0, plunder: 0, study: 0, hatch: 0 },
    firstWeekend: current ? new Date(current.startsAt * 1000).toISOString().slice(0, 10) : "1970-01-03",
    utcOffsetMinutes: rules?.keyOffsetMinutes ?? 0,
    lengthHours: current ? Math.round((current.endsAt - current.startsAt) / HOUR) : 48,
    announceHours: rules?.announceHours ?? 24,
    overrides: {},
    forced: null,
    runs: weekendRuns,
  };
};

/**
 * The game's lists from the schedule, built at `now`. `frostDay`: real
 * seconds in a Frostmaw day (a dev server's fast clock, `FrostmawDevClock.ts`).
 */
export const buildGameSchedule = (doc: ScheduleDoc, now: number, frostDay: number = frostDaySeconds()): GameSchedule => {
  const ahead = now + GAME_AHEAD_DAYS * DAY;
  // Every run from the schedule's first: the Krallen penalty settles every hunt since a player's last.
  const runs = runsBetween(doc, 0, ahead);
  const live = runs.filter((run) => !run.cancelled);
  const hunts = runs.filter((run) => run.event === "krallen");
  const calendarEvents: EventDefinition[] = [];
  const madnessRuns: MonsterMadnessRun[] = [];
  const waveRuns: WaveRun[] = [];
  const frost: FrostWindow[] = [];
  for (const run of live) {
    switch (run.event) {
      case "halloween":
      case "thanksgiving":
      case "christmas":
        calendarEvents.push(holidayEvent(run));
        break;
      case "krallen":
        calendarEvents.push(krallenEvent(run, hunts));
        break;
      case "madness":
        madnessRuns.push({ startsAt: run.startsAt, endsAt: run.endsAt, goal: one(run.numbers, "goal", 0) || undefined });
        break;
      case "frostmaw":
        frost.push({
          startsAt: run.startsAt,
          endsAt: run.endsAt,
          chance: one(run.numbers, "chance", FROST_AFTER_CHAIN_PERCENT),
          gapHours: one(run.numbers, "gapHours", FROST_CHAIN_GAP_HOURS),
          ringDays: rowOf(run.numbers, "ringDays", WASTELAND_RING_DAYS),
          lootEach: rowOf(run.numbers, "lootEach", WASTELAND_LOOT_EACH),
          lootGoo: rowOf(run.numbers, "lootGoo", WASTELAND_LOOT_GOO),
          helperShiny: one(run.numbers, "helperShiny", WASTELAND_HELPER_SHINY),
          helpsPerDay: one(run.numbers, "helpsPerDay", WASTELAND_HELPS_PER_DAY),
          helperMinDamage: one(run.numbers, "helperMinDamage", WASTELAND_HELPER_MIN_DAMAGE),
          ...(frostDay !== REAL_DAY_SECONDS && { daySeconds: frostDay }),
        });
        break;
      case "weekend":
        break;
      default:
        if (isWaveKey(run.event)) waveRuns.push({ event: run.event, startsAt: run.startsAt, endsAt: run.endsAt, numbers: run.numbers });
    }
  }
  const byStart = <T extends { startsAt: number }>(list: T[]): T[] => list.sort((a, b) => a.startsAt - b.startsAt);
  const weekendRuns = runsBetween(doc, now - WEEKEND_BACK_DAYS * DAY, now + WEEKEND_AHEAD_DAYS * DAY).filter((run) => run.event === "weekend");
  return {
    builtAt: now,
    calendarEvents,
    madnessRuns: byStart(madnessRuns),
    waveRuns: byStart(waveRuns),
    weekend: weekendSettingsOf(doc, weekendRuns, now),
    frost: byStart(frost),
  };
};
