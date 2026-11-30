import type { EntityManager } from "@mikro-orm/core";

import type { EventDefinition } from "../../game-data/events/events.js";
import { MONSTER_MADNESS_DAYS, monsterMadnessRun } from "../../game-data/events/monsterMadness.js";
import { gameSchedule, heldSchedule, loadSchedule } from "./eventSchedule/scheduleCache.js";

const DAY_SECONDS = 24 * 60 * 60;

/**
 * The Monster Madness runs (`game-data/events/monsterMadness.ts`).
 *
 * SINCE 30 NOV 2026 (events-sched) the runs come from the stored events
 * schedule (`services/events/eventSchedule/`), set on the owner's Events
 * page ahead of time: each run its own event, id `monster-madness-<start
 * unix s>`, with its own goal. The old dashboard kept them in
 * `bym.game_setting` under {@link SETTING_KEY} as `{ runs: [{ startsAt,
 * endsAt }] }`, started and stopped by hand; that row was read once into the
 * schedule (`scheduleSeed.ts`) and is no longer read or written by the game.
 * A running run is locked: it cannot be stopped (owner, 30 Nov 2026).
 *
 * `startRun`, `stopRun` and `readRuns` are the old rules, kept for the
 * seeding and their tests.
 */

export const SETTING_KEY = "monster_madness";

/** At most this many runs are kept: older ones are long past their claims. */
export const MAX_RUNS = 12;

export interface MonsterMadnessRun {
  readonly startsAt: number;
  readonly endsAt: number;
  /** The run's own goal (the stored schedule's number); `MONSTER_MADNESS_GOAL` when absent. */
  readonly goal?: number;
}

/** Runs put in place by a test, or by the old panel's read; null: the stored events schedule's. */
let runs: readonly MonsterMadnessRun[] | null = null;

const whole = (raw: unknown): number | null => {
  const value = Number(raw);
  return Number.isInteger(value) && value > 0 ? value : null;
};

/** The stored value's runs, each with a start before its end; anything else dropped. */
export const readRuns = (raw: unknown): MonsterMadnessRun[] => {
  const value = typeof raw === "string" ? (JSON.parse(raw) as unknown) : raw;
  const list = value && typeof value === "object" ? (value as { runs?: unknown }).runs : null;
  if (!Array.isArray(list)) return [];
  return list.flatMap((one: unknown) => {
    const row = one && typeof one === "object" ? (one as Record<string, unknown>) : {};
    const startsAt = whole(row.startsAt);
    const endsAt = whole(row.endsAt);
    return startsAt !== null && endsAt !== null && endsAt > startsAt ? [{ startsAt, endsAt }] : [];
  });
};

/**
 * The runs the game reads: the stored events schedule's Monster Madness runs
 * (`services/events/eventSchedule/`, since 30 Nov 2026), cancelled ones left
 * out; a test's own when set.
 */
export const monsterMadnessRuns = (): readonly MonsterMadnessRun[] => runs ?? gameSchedule().madnessRuns;

/** When and by whom the schedule was last changed, for the old dashboard panel. */
export const monsterMadnessMeta = () => {
  const held = heldSchedule();
  return { updatedAt: held.updatedAt, updatedBy: held.updatedBy };
};

/** Tests: puts `next` in place of the schedule's runs; null goes back to the schedule. */
export const setMonsterMadnessRuns = (next: readonly MonsterMadnessRun[] | null): void => {
  runs = next;
};

/** The run on at `now`, or null. */
export const runningRun = (now: number, list: readonly MonsterMadnessRun[] = monsterMadnessRuns()): MonsterMadnessRun | null =>
  list.find((run) => run.startsAt <= now && now < run.endsAt) ?? null;

/** Each run as an event, with its own id and its window (a stopped run ends when it was stopped). */
export const monsterMadnessEvents = (list: readonly MonsterMadnessRun[] = monsterMadnessRuns()): EventDefinition[] =>
  list.map((run) => ({
    ...monsterMadnessRun(run.startsAt, undefined, run.goal),
    endsAt: new Date(run.endsAt * 1000).toISOString().replace(".000Z", "Z"),
  }));

/** The runs after starting one at `now`: none while one is on. */
export const startRun = (list: readonly MonsterMadnessRun[], now: number): MonsterMadnessRun[] | null => {
  if (runningRun(now, list)) return null;
  // Two runs never share a start second: their ids would be the same.
  if (list.some((run) => run.startsAt === now)) return null;
  return [...list, { startsAt: now, endsAt: now + MONSTER_MADNESS_DAYS * DAY_SECONDS }].slice(-MAX_RUNS);
};

/** The runs after stopping the one on at `now`: null when none is on. */
export const stopRun = (list: readonly MonsterMadnessRun[], now: number): MonsterMadnessRun[] | null => {
  const on = runningRun(now, list);
  if (!on) return null;
  return list.map((run) => (run === on ? { startsAt: run.startsAt, endsAt: Math.max(now, run.startsAt + 1) } : run));
};

/**
 * Reads the stored events schedule again and hands back its Monster Madness
 * runs (the old dashboard panel's read; the legacy `monster_madness` row is
 * no longer read after the schedule's first seeding).
 */
export const loadMonsterMadnessRuns = async (em: EntityManager): Promise<readonly MonsterMadnessRun[]> => {
  await loadSchedule(em);
  return gameSchedule().madnessRuns;
};
