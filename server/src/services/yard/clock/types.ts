import type { BuildingDataMap, BuildingHealthData } from "../../../types/BuildingData.js";

/**
 * The stored shape of a yard's building timers (`docs/design/yard-clock.md` §2).
 *
 * Every moment is absolute (Unix seconds), so a row never needs catching up
 * before it can be read: {@link yardAsOf} (`asOf.ts`) says what it is at any
 * second. Nothing in the running game uses this yet (step 1 of the plan, §10).
 */

export type JobKind = "build" | "upgrade" | "fortify";

/** A job running: it ends at `e`. */
export interface RunningJob {
  readonly k: JobKind;
  readonly e: number;
}

/** A job paused by damage: `left` seconds to go once the building is whole. */
export interface PausedJob {
  readonly k: JobKind;
  readonly left: number;
}

export type ClockJob = RunningJob | PausedJob;

/** A repair running: health `h` at second `s`, full at second `e`. */
export interface ClockRepair {
  readonly h: number;
  readonly s: number;
  readonly e: number;
}

/**
 * One building: its stored entry without `cB`, `cU`, `cF`, `hp` and `rE`,
 * which these four fields replace.
 *
 * - `job` is running if and only if the building is whole; damaged, it is paused.
 * - Damaged is `hp` (standing still) or `repair` (healing), never both.
 * - `queued` holds a second countdown found on an old row (none is ever
 *   started by the server); it starts when `job` ends.
 */
export interface ClockBuilding {
  readonly t: number;
  readonly job?: ClockJob;
  readonly queued?: readonly PausedJob[];
  readonly hp?: number;
  readonly repair?: ClockRepair;
  readonly [key: string]: unknown;
}

export interface ClockYard {
  /** `BaseType`: which health and repair tables apply. */
  readonly type?: string;
  readonly buildings: Readonly<Record<string, ClockBuilding>>;
  /** Health readings of ids the yard does not list (a fired trap leaves its id at 0), kept as they are. */
  readonly strayHealth: BuildingHealthData;
}

/** The columns of a `save` row the timers live in today. */
export interface LegacyYard {
  type?: string;
  buildingdata?: BuildingDataMap | null;
  buildinghealthdata?: BuildingHealthData | null;
  savetime?: number | string | null;
  /** Where an Inferno yard never saved starts its clock, as `catchUpInferno` reads it. */
  createtime?: number | string | null;
}

/** Something that ended, at the second it ended. */
export interface ClockEvent {
  readonly kind: JobKind | "repair";
  /** Building id. */
  readonly id: number;
  /** Building type. */
  readonly t: number;
  readonly at: number;
  /** Level before and after; a build starts from 0. Equal for a repair or a fortify. */
  readonly from: number;
  readonly level: number;
  /** Fortification after a fortify. */
  readonly fort?: number;
}

export const isRunning = (job: ClockJob | undefined): job is RunningJob => job !== undefined && "e" in job;
