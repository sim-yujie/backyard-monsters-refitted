import type { EntityManager } from "@mikro-orm/core";

import { InfernoProgress } from "../../database/models/infernoprogress.model.js";
import { RESOURCE_KEYS } from "../../game-rules/combat/index.js";
import type { DescentYardState } from "./descent.js";

/**
 * A player's Inferno progress (`bym.inferno_progress`,
 * `database/models/infernoprogress.model.ts`), read as plain numbers: unix
 * seconds for times. A player with no row reads as {@link NO_INFERNO_PROGRESS}.
 */
export interface InfernoProgressRecord {
  /** The cave's level, 0-5: one per emergence raid. */
  readonly emergenceLevel: number;
  /**
   * Unix seconds the 23-hour wait for the next rise counts from, or null:
   * when the cave last went up a level, moved on to its Moloch raid's
   * landing once that lands (patch 7.12).
   */
  readonly emergenceLastAt: number | null;
  /**
   * The cave level whose Moloch raid was raised but has not landed yet, or
   * null: the main yard's next load plays it again (patch 7.12).
   */
  readonly emergencePending: number | null;
  /** The 13 Descent yards in order, 1 once beaten. */
  readonly descentDestroyed: readonly number[];
  /** Best damage (0-100) on each Descent yard, in order. */
  readonly descentBest: readonly number[];
  /**
   * What each Descent yard not yet beaten kept from the attacks on it, by
   * base id: its health and what it has given up (`descent.ts`).
   */
  readonly descentYards: Readonly<Record<string, DescentYardState>>;
  /** Unix seconds the 13th Descent yard fell, or null. */
  readonly descentPassedAt: number | null;
  /** The player's Inferno yard, or null before the capture. */
  readonly infernoBaseid: string | null;
  readonly korathUnlockedAt: number | null;
  readonly korathNoticeAt: number | null;
  /** One-time story popups shown, by key: unix seconds each. */
  readonly popupsSeen: Readonly<Record<string, number>>;
  /** Unix seconds the pit raid was won and Moloch's Pit opened, or null (beta 12, `pit.ts`). */
  readonly pitOpenedAt: number | null;
  /** The pit raid's tries so far. */
  readonly pitRaid: PitRaidRecord;
  /** The pit floors in order, 1 once cleared. */
  readonly pitDestroyed: readonly number[];
  /** Best damage (0-100) on each pit floor, in order. */
  readonly pitBest: readonly number[];
  /** What each pit floor not yet cleared kept from the attacks on it, by base id. */
  readonly pitYards: Readonly<Record<string, DescentYardState>>;
  /** The pit milestones paid, by floor number: unix seconds each. */
  readonly pitRewards: Readonly<Record<string, number>>;
}

/** The pit raid's tries (`inferno_progress.pit_raid`). */
export interface PitRaidRecord {
  readonly tries: number;
  /** Unix seconds the last one landed, or null. */
  readonly lastAt: number | null;
  /** The best share of the yard left standing, 0-1. */
  readonly best: number;
}

export const NO_INFERNO_PROGRESS: InfernoProgressRecord = {
  emergenceLevel: 0,
  emergenceLastAt: null,
  emergencePending: null,
  descentDestroyed: [],
  descentBest: [],
  descentYards: {},
  descentPassedAt: null,
  infernoBaseid: null,
  korathUnlockedAt: null,
  korathNoticeAt: null,
  popupsSeen: {},
  pitOpenedAt: null,
  pitRaid: { tries: 0, lastAt: null, best: 0 },
  pitDestroyed: [],
  pitBest: [],
  pitYards: {},
  pitRewards: {},
};

/** The most pit floors a stored array is read for (`PitConfig.ts` `PIT_FLOORS_MAX`). */
const PIT_FLOORS_READ = 60;

/** The Descent's yards (`maproom_inferno/DescentLayer.as:299-311`, ids 201-213). */
export const DESCENT_YARDS = 13;

const seconds = (date: Date | null | undefined): number | null =>
  date ? Math.floor(new Date(date).getTime() / 1000) : null;

/** Whole numbers from a stored array (its first `length`), anything else read as 0. */
const numbers = (raw: unknown, length: number = DESCENT_YARDS): number[] =>
  Array.isArray(raw) ? raw.slice(0, length).map((value) => Math.max(0, Math.floor(Number(value)) || 0)) : [];

/** The stored pit raid tries, read safely. */
const pitRaidOf = (raw: unknown): PitRaidRecord => {
  const value = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const tries = Math.max(0, Math.floor(Number(value.tries)) || 0);
  const lastAt = Math.floor(Number(value.lastAt));
  const best = Number(value.best);
  return {
    tries,
    lastAt: Number.isFinite(lastAt) && lastAt > 0 ? lastAt : null,
    best: Number.isFinite(best) ? Math.max(0, Math.min(1, best)) : 0,
  };
};

const popups = (raw: unknown): Record<string, number> =>
  raw && typeof raw === "object" && !Array.isArray(raw)
    ? Object.fromEntries(Object.entries(raw).map(([key, value]) => [key, Number(value) || 0]))
    : {};

/** Whole, never negative, numbers from a stored object, anything else read as 0. */
const wholeValues = (raw: unknown): Record<string, number> =>
  raw && typeof raw === "object" && !Array.isArray(raw)
    ? Object.fromEntries(Object.entries(raw).map(([key, value]) => [key, Math.max(0, Math.floor(Number(value)) || 0)]))
    : {};

/** A stored defender roster: an object of counts, `{}` included (all dead). */
const isKeptRoster = (raw: unknown): boolean => Boolean(raw) && typeof raw === "object" && !Array.isArray(raw);

/** The stored Descent yards, each read safely; anything unreadable is left out. */
const descentYards = (raw: unknown): Record<string, DescentYardState> => {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const yards: Record<string, DescentYardState> = {};
  for (const [baseid, value] of Object.entries(raw)) {
    if (!value || typeof value !== "object" || Array.isArray(value)) continue;
    const { health, looted, monsters } = value as { health?: unknown; looted?: unknown; monsters?: unknown };
    const amounts = wholeValues(looted);
    yards[baseid] = {
      health: wholeValues(health),
      looted: Object.fromEntries(RESOURCE_KEYS.map((key) => [key, amounts[key] ?? 0])) as DescentYardState["looted"],
      // None kept (a yard last attacked before patch 9.7) stays none: the
      // yard then has the data file's defenders, never none at all.
      ...(isKeptRoster(monsters) ? { monsters: wholeValues(monsters) } : {}),
    };
  }
  return yards;
};

/** A stored pending stage, 1-5; anything else is none. */
const pendingLevel = (raw: unknown): number | null => {
  const level = Math.trunc(Number(raw));
  return raw !== null && raw !== undefined && level >= 1 && level <= 5 ? level : null;
};

/** A stored row as a record. */
export const progressRecordOf = (row: InfernoProgress | null | undefined): InfernoProgressRecord =>
  row
    ? {
        emergenceLevel: Math.min(5, Math.max(0, Number(row.emergence_level) || 0)),
        emergenceLastAt: seconds(row.emergence_last_at),
        emergencePending: pendingLevel(row.emergence_pending),
        descentDestroyed: numbers(row.descent_destroyed),
        descentBest: numbers(row.descent_best),
        descentYards: descentYards(row.descent_yards),
        descentPassedAt: seconds(row.descent_passed_at),
        infernoBaseid: row.inferno_baseid ?? null,
        korathUnlockedAt: seconds(row.korath_unlocked_at),
        korathNoticeAt: seconds(row.korath_notice_at),
        popupsSeen: popups(row.popups_seen),
        pitOpenedAt: seconds(row.pit_opened_at),
        pitRaid: pitRaidOf(row.pit_raid),
        pitDestroyed: numbers(row.pit_destroyed, PIT_FLOORS_READ),
        pitBest: numbers(row.pit_best, PIT_FLOORS_READ),
        pitYards: descentYards(row.pit_yards),
        pitRewards: popups(row.pit_rewards),
      }
    : NO_INFERNO_PROGRESS;

/** The player's progress; {@link NO_INFERNO_PROGRESS} with no row. */
export const readInfernoProgress = async (em: EntityManager, userid: number): Promise<InfernoProgressRecord> =>
  progressRecordOf(await em.findOne(InfernoProgress, { userid }, { refresh: true }));
