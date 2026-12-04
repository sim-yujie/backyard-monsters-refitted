import type { EntityManager } from "@mikro-orm/core";

import type { EventNumbers } from "../../../game-data/events/eventCatalogue.js";
import { gameSchedule, heldSchedule, loadSchedule } from "../eventSchedule/scheduleCache.js";
import { waveEventWithNumbers } from "../eventSchedule/scheduleGame.js";
import { WAVE_EVENTS, waveEventByKey } from "./waveEvents.js";
import type { WaveEventDefinition } from "./waveTypes.js";

const DAY_SECONDS = 24 * 60 * 60;

/**
 * The wave event runs (beta 10, owner 27 Nov 2026: one wave event at a time;
 * every event in `waveEvents.ts`, the Brukkarg attack events included).
 *
 * SINCE 30 NOV 2026 (events-sched) the runs come from the stored events
 * schedule (`services/events/eventSchedule/`), set on the owner's Events page
 * ahead of time, each with its own numbers (the Glimmers per wave and per
 * yard). The old dashboard kept them in `bym.game_setting` under
 * {@link SETTING_KEY} as `{ runs: [{ event, startsAt, endsAt }] }`, started
 * and stopped by hand; that row was read once into the schedule
 * (`scheduleSeed.ts`) and is no longer read or written by the game. A
 * running run is locked: it cannot be stopped (owner, 30 Nov 2026).
 *
 * `startWaveRun`, `stopWaveRun` and `readRuns` are the old rules, kept for
 * the seeding and their tests.
 */

export const SETTING_KEY = "wave_events";
/** Older runs are dropped past this many. */
export const MAX_RUNS = 20;

export interface WaveRun {
  /** The event's key (`wmi1`). */
  readonly event: string;
  readonly startsAt: number;
  readonly endsAt: number;
  /** The run's own numbers (the stored schedule's); the code's prizes when absent. */
  readonly numbers?: EventNumbers;
}

/** A run's id: the players' progress rows' key, `wmi1-1764230400`. */
export const runId = (run: Pick<WaveRun, "event" | "startsAt">): string => `${run.event}-${Math.floor(run.startsAt)}`;

/** Runs put in place by a test; null: the stored events schedule's. */
let runs: readonly WaveRun[] | null = null;

const whole = (raw: unknown): number | null => {
  const value = Number(raw);
  return Number.isInteger(value) && value > 0 ? value : null;
};

/** The stored value's runs, each of a known event with a start before its end; anything else dropped. */
export const readRuns = (raw: unknown): WaveRun[] => {
  const value = typeof raw === "string" ? (JSON.parse(raw) as unknown) : raw;
  const list = value && typeof value === "object" ? (value as { runs?: unknown }).runs : null;
  if (!Array.isArray(list)) return [];
  return list.flatMap((one: unknown) => {
    const row = one && typeof one === "object" ? (one as Record<string, unknown>) : {};
    const event = typeof row.event === "string" && waveEventByKey(row.event) ? row.event : null;
    const startsAt = whole(row.startsAt);
    const endsAt = whole(row.endsAt);
    return event && startsAt !== null && endsAt !== null && endsAt > startsAt ? [{ event, startsAt, endsAt }] : [];
  });
};

/** The runs the game reads: the stored events schedule's wave runs, cancelled ones left out; a test's own when set. */
export const waveRuns = (): readonly WaveRun[] => runs ?? gameSchedule().waveRuns;
/** When and by whom the schedule was last changed, for the old dashboard panel. */
export const waveRunsMeta = () => {
  const held = heldSchedule();
  return { updatedAt: held.updatedAt, updatedBy: held.updatedBy };
};
/** Tests: puts `next` in place of the schedule's runs; null goes back to the schedule. */
export const setWaveRuns = (next: readonly WaveRun[] | null): void => {
  runs = next;
};

/** The run on at `now` (any event), or null: only one at a time. */
export const runningWaveRun = (now: number, list: readonly WaveRun[] = waveRuns()): WaveRun | null =>
  list.find((run) => run.startsAt <= now && now < run.endsAt) ?? null;

/** The live run and its event, with the run's own prizes, or null. */
export const liveWaveEvent = (now: number, list: readonly WaveRun[] = waveRuns()): { run: WaveRun; event: WaveEventDefinition } | null => {
  const run = runningWaveRun(now, list);
  const event = run ? waveEventByKey(run.event) : null;
  return run && event ? { run, event: waveEventWithNumbers(event, run.numbers) } : null;
};

/**
 * Event `key` as run `id` pays it: the run's own prizes, or the code's when
 * the run is not (or no longer) in the schedule. A wave that lands after its
 * run ended still pays that run's prizes.
 */
export const waveEventForRun = (key: string, id: string, list: readonly WaveRun[] = waveRuns()): WaveEventDefinition | null => {
  const event = waveEventByKey(key);
  if (!event) return null;
  const run = list.find((one) => one.event === key && runId(one) === id);
  return waveEventWithNumbers(event, run?.numbers);
};

export type StartRefusal = "unknownEvent" | "alreadyRunning";

/** The runs after starting `key` at `now` for `days` (the event's own when absent), or why not. */
export const startWaveRun = (
  list: readonly WaveRun[],
  key: string,
  now: number,
  days?: number
): WaveRun[] | StartRefusal => {
  const event = waveEventByKey(key);
  if (!event) return "unknownEvent";
  if (runningWaveRun(now, list)) return "alreadyRunning";
  const length = Math.max(1, Math.min(30, Math.floor(days ?? event.days))) * DAY_SECONDS;
  // A second run of one event never shares a start second: their ids would match.
  const startsAt = list.some((run) => run.event === key && run.startsAt === now) ? now + 1 : now;
  return [...list, { event: key, startsAt, endsAt: startsAt + length }].slice(-MAX_RUNS);
};

/** The runs after stopping the one on at `now`: null when none is on. */
export const stopWaveRun = (list: readonly WaveRun[], now: number): WaveRun[] | null => {
  const on = runningWaveRun(now, list);
  if (!on) return null;
  return list.map((run) => (run === on ? { ...run, endsAt: Math.max(now, run.startsAt + 1) } : run));
};

/** Each event with its last run, for the dashboard. */
export const waveEventsPanel = (now: number, list: readonly WaveRun[] = waveRuns()) => ({
  now,
  running: runningWaveRun(now, list),
  events: WAVE_EVENTS.map((event) => ({
    key: event.key,
    title: event.title,
    days: event.days,
    waves: event.waves.length,
    last: [...list].reverse().find((run) => run.event === event.key) ?? null,
  })),
  ...waveRunsMeta(),
});

/**
 * Reads the stored events schedule again and hands back its wave runs (the
 * old dashboard panel's read).
 */
export const loadWaveRuns = async (em: EntityManager): Promise<readonly WaveRun[]> => {
  await loadSchedule(em);
  return gameSchedule().waveRuns;
};

/** Small presence signal, computed entirely from the in-memory runs. */
export const waveRunMarker = (now: number): string | null => {
  const live = liveWaveEvent(now);
  return live && live.event.waves.length > 0 ? `${runId(live.run)}:${live.run.endsAt}` : null;
};
