import { BaseType } from "../../../enums/Base.js";
import type { BuildingData, BuildingDataMap, BuildingHealthData } from "../../../types/BuildingData.js";
import { yardAsOf } from "./asOf.js";
import { fullHealth, healsFrom, healthAt, repairFrom } from "./health.js";
import type { ClockBuilding, ClockYard, JobKind, LegacyYard, PausedJob } from "./types.js";
import { isRunning } from "./types.js";

/**
 * To and from today's columns (`docs/design/yard-clock.md` §7): seconds left
 * as of `savetime`, health in two places. The only file of the clock that
 * knows the countdown fields.
 */

/** Today's countdowns, in the order `advanceBuildingTimers` runs them. */
const COUNTDOWNS = [
  ["cU", "upgrade"],
  ["cB", "build"],
  ["cF", "fortify"],
] as const satisfies readonly (readonly [string, JobKind])[];

const FIELD_OF: Record<JobKind, "cU" | "cB" | "cF"> = { upgrade: "cU", build: "cB", fortify: "cF" };

/**
 * The second a row's countdowns count from: its `savetime`, an Inferno yard's
 * `createtime` without one, else `now` (a yard never saved has no time to
 * replay), and never later than `now`.
 */
export const clockStart = (row: LegacyYard, now: number): number => Math.min(clockAnchor(row) ?? now, now);

/** The second the row itself gives for {@link clockStart}, or null. */
export const clockAnchor = (row: LegacyYard): number | null => {
  const saved = Number(row.savetime);
  if (Number.isFinite(saved) && saved > 0) return saved;
  const made = row.type === BaseType.INFERNO ? Number(row.createtime) : 0;
  return Number.isFinite(made) && made > 0 ? made : null;
};

/** A building's entry without its timers and health, which the clock keeps in fields of its own. */
export const withoutTimers = (stored: BuildingData): ClockBuilding => {
  const { hp: _hp, rE: _repairing, ...rest } = stored;
  const building: Record<string, unknown> & { t: number } = rest;
  for (const [field] of COUNTDOWNS) if (stored[field]) delete building[field];
  return building;
};

/** Whether no building of the row is damaged, repairing or counting down: then it is the same at any second. */
export const isStill = (row: LegacyYard): boolean => {
  if (Object.keys(row.buildinghealthdata ?? {}).length > 0) return false;
  for (const building of Object.values(row.buildingdata ?? {})) {
    if (building && (building.cU || building.cB || building.cF || building.rE || building.hp != null)) return false;
  }
  return true;
};

/** A stored health reading; anything that is not a number is none. */
const readingOf = (raw: unknown): number | undefined => {
  if (raw === undefined || raw === null || raw === "") return undefined;
  const value = Number(raw);
  return Number.isFinite(value) ? value : undefined;
};

const convertBuilding = (row: LegacyYard, key: string, stored: BuildingData, from: number): ClockBuilding => {
  const { hp, rE } = stored;
  const building = withoutTimers(stored) as Record<string, unknown> & { t: number };

  const jobs: PausedJob[] = [];
  for (const [field, k] of COUNTDOWNS) {
    if (!stored[field]) continue;
    const seconds = Math.ceil(Number(stored[field]));
    // A negative or unreadable countdown has run out.
    jobs.push({ k, left: seconds > 0 ? seconds : 0 });
  }

  const reading = readingOf(row.buildinghealthdata?.[String(stored.id ?? key)]) ?? readingOf(hp);
  const full = fullHealth(row.type, stored);
  // A reading at or above full is stale and pauses nothing (bug #79); a type
  // with no health ladder keeps its reading, unless a repair clears it.
  const damaged = reading !== undefined && (full > 0 ? reading < full : !rE);

  if (damaged && rE) building.repair = repairFrom(row.type, stored, Math.max(0, Math.floor(reading)), healsFrom(rE, from));
  else if (damaged) building.hp = reading;

  const [job, ...queued] = jobs;
  if (job) building.job = damaged ? job : { k: job.k, e: from + job.left };
  if (queued.length > 0) building.queued = queued;
  return building;
};

/**
 * A row as stored today, as a clock yard. Exact for any row, whenever it was
 * last written; what has ended since is still in it, for {@link yardAsOf}.
 *
 * @param now - Used only for a row with no usable `savetime`.
 */
export const fromLegacy = (row: LegacyYard, now: number): ClockYard => {
  const from = clockStart(row, now);
  const buildings: Record<string, ClockBuilding> = {};
  const listed = new Set<string>();
  for (const [key, stored] of Object.entries(row.buildingdata ?? {})) {
    if (!stored || typeof stored !== "object") {
      buildings[key] = stored;
      continue;
    }
    listed.add(String(stored.id ?? key));
    buildings[key] = convertBuilding(row, key, stored, from);
  }
  const strayHealth: BuildingHealthData = {};
  for (const [id, health] of Object.entries(row.buildinghealthdata ?? {})) {
    if (!listed.has(id)) strayHealth[id] = health;
  }
  return { ...(row.type !== undefined && { type: row.type }), buildings, strayHealth };
};

/**
 * The way back: today's columns for the yard as of `at`, which becomes their
 * `savetime`. Old code reading them carries on exactly from there.
 */
export const toLegacy = (
  stored: ClockYard,
  at: number
): { buildingdata: BuildingDataMap; buildinghealthdata: BuildingHealthData; savetime: number } => {
  const { yard } = yardAsOf(stored, at);
  const buildingdata: BuildingDataMap = {};
  const buildinghealthdata: BuildingHealthData = { ...yard.strayHealth };

  for (const [key, building] of Object.entries(yard.buildings)) {
    if (!building || typeof building !== "object") {
      buildingdata[key] = building;
      continue;
    }
    const { job, queued, repair, hp: _hp, ...rest } = building;
    const legacy = rest as unknown as BuildingData;
    if (job) legacy[FIELD_OF[job.k]] = isRunning(job) ? job.e - at : job.left;
    for (const waiting of queued ?? []) legacy[FIELD_OF[waiting.k]] = waiting.left;
    const health = healthAt(yard.type, building, at);
    if (health !== undefined) {
      legacy.hp = health;
      buildinghealthdata[String(building.id ?? key)] = health;
    }
    // Healing from a second still to come, it keeps that second (`healsFrom`).
    if (repair) legacy.rE = repair.s > at ? repair.s : 1;
    buildingdata[key] = legacy;
  }
  return { buildingdata, buildinghealthdata, savetime: at };
};

/**
 * A row for someone who only looks, still counted from its own `savetime`
 * (which is not moved): a building whose job or repair has ended by `at`
 * stands as it is then, any other exactly as stored, for the page to run on
 * from `savetime`.
 *
 * @param clock - The row's yard ({@link fromLegacy} or its stored clock).
 * @param at - The second to show.
 */
export const endedInPlace = (
  row: LegacyYard,
  clock: ClockYard,
  at: number
): { buildingdata: BuildingDataMap; buildinghealthdata: BuildingHealthData } => {
  const { yard } = yardAsOf(clock, at);
  const from = clockStart(row, at);
  const buildingdata: BuildingDataMap = {};
  const buildinghealthdata: BuildingHealthData = { ...(row.buildinghealthdata ?? {}) };
  for (const [key, stored] of Object.entries(row.buildingdata ?? {})) {
    const building = yard.buildings[key];
    if (!building || typeof building !== "object") {
      buildingdata[key] = stored;
      continue;
    }
    const id = String(stored.id ?? key);
    const damaged = building.hp !== undefined || building.repair !== undefined;
    // A repair flag or a full reading left on a whole building would hold its job up on the page (bug #79).
    const stale = !damaged && (stored.hp != null || Boolean(stored.rE) || id in buildinghealthdata);
    if (building === clock.buildings[key] && !stale) {
      buildingdata[key] = stored;
      continue;
    }
    const { job, queued, repair: _repair, hp: _hp, ...rest } = building;
    const shown = rest as unknown as BuildingData;
    if (job) shown[FIELD_OF[job.k]] = isRunning(job) ? job.e - from : job.left;
    for (const waiting of queued ?? []) shown[FIELD_OF[waiting.k]] = waiting.left;
    delete buildinghealthdata[id];
    buildingdata[key] = shown;
  }
  return { buildingdata, buildinghealthdata };
};

/** The row's buildings with `seconds` more on the running job of each building `chosen`; a paused one has no need of it. */
export const withMoreTime = (
  row: LegacyYard,
  seconds: number,
  chosen: (building: BuildingData, id: string) => boolean
): BuildingDataMap => {
  const out: BuildingDataMap = { ...(row.buildingdata ?? {}) };
  for (const [key, building] of Object.entries(out)) {
    const id = String(building?.id ?? key);
    const field = building && COUNTDOWNS.map(([one]) => one).find((one) => building[one]);
    if (!field || building.rE || building.hp != null || id in (row.buildinghealthdata ?? {}) || !chosen(building, id)) continue;
    out[key] = { ...building, [field]: Number(building[field]) + seconds };
  }
  return out;
};
