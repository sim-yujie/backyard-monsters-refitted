import type { BuildingData, BuildingDataMap, BuildingHealthData } from "../../../types/BuildingData.js";
import { yardAsOf } from "./asOf.js";
import { afterAttack } from "./changes.js";
import { fullHealth, healthAt } from "./health.js";
import { clockStart, fromLegacy, toLegacy } from "./legacy.js";
import { isRunning, type ClockBuilding, type ClockEvent, type ClockYard, type LegacyYard } from "./types.js";
import { workerAsOf, type WorkerState } from "./worker.js";

/**
 * Step 2 of `docs/design/yard-clock.md` §10: today's answer beside the clock's,
 * for one stored row. Pure; `clockWatch.ts` decides when to ask, counts and
 * logs. It goes when the old fields go (step 7).
 *
 * A difference is put down to a cause of §8 only when today's value is exactly
 * what that cause predicts. Anything else is unexplained.
 */

export type Cause = "D1" | "D2" | "D3" | "D4" | "D5" | "D8" | "D9";

/** One field of one building the two sides do not agree on. */
export interface Unexplained {
  /** Building id and type; null for the yard as a whole. */
  id: number | null;
  t: number | null;
  field: string;
  clock: unknown;
  today: unknown;
}

export interface Verdict {
  /** Buildings that differ, by cause. */
  causes: Partial<Record<Cause, number>>;
  unexplained: Unexplained[];
}

/** Things in a stored row that the switch (step 4) must cope with. */
export type Oddity = "twoCountdowns" | "badCountdown" | "badHealth" | "staleHealth" | "noSavetime";

const MAX_REPLAY_SECONDS = 60 * 60 * 24 * 30;
/** An outpost's row this much older than the attack was not caught up for it. */
const JUST_WRITTEN_SECONDS = 5;

const FIELDS = ["cU", "cB", "cF"] as const;
const KIND_OF = { cU: "upgrade", cB: "build", cF: "fortify" } as const;
/** What a finished job may change besides the countdowns and the health. */
const PLAIN = ["l", "fort", "prefab", "wd", "cL", "hl"] as const;

const verdict = (): Verdict => ({ causes: {}, unexplained: [] });
const blame = (to: Verdict, cause: Cause): void => {
  to.causes[cause] = (to.causes[cause] ?? 0) + 1;
};

const isBuilding = (value: unknown): value is BuildingData => typeof value === "object" && value !== null;

const same = (a: unknown, b: unknown): boolean =>
  a === b ||
  (a == null && b == null) ||
  (typeof a === "object" && typeof b === "object" && JSON.stringify(a) === JSON.stringify(b));

/** Safe for a log: helpers' player ids become a count, anything long or odd its type. */
const shown = (value: unknown): unknown => {
  if (Array.isArray(value)) return `list of ${value.length}`;
  if (typeof value === "string") return value.slice(0, 24);
  return typeof value === "object" && value !== null ? "object" : (value ?? null);
};

const idOf = (key: string, building: { id?: unknown }): number => Number(building.id ?? key);

const rawReading = (building: BuildingData, key: string, health: BuildingHealthData | null | undefined): unknown =>
  health?.[String(building.id ?? key)] ?? building.hp;

const countdowns = (building: BuildingData): (typeof FIELDS)[number][] => FIELDS.filter((field) => building[field]);

const badNumber = (value: unknown): boolean => !Number.isFinite(Number(value));
const badCountdown = (value: unknown): boolean => badNumber(value) || Number(value) < 0 || !Number.isInteger(Number(value));

/** What is odd about one stored building. */
const odditiesOf = (
  type: string | undefined,
  building: BuildingData,
  key: string,
  health: BuildingHealthData | null | undefined
): Oddity[] => {
  const odd: Oddity[] = [];
  const running = countdowns(building);
  if (running.length > 1) odd.push("twoCountdowns");
  if (running.some((field) => badCountdown(building[field]))) odd.push("badCountdown");
  const reading = rawReading(building, key, health);
  if (reading != null) {
    if (reading === "" || badNumber(reading)) odd.push("badHealth");
    else if (!building.rE) {
      const full = fullHealth(type, building);
      if (full > 0 && Number(reading) >= full) odd.push("staleHealth");
    }
  }
  return odd;
};

/** How many buildings (or, for `noSavetime`, rows) of each odd kind a stored row has. */
export const oddRow = (row: LegacyYard): Partial<Record<Oddity, number>> => {
  const counts: Partial<Record<Oddity, number>> = {};
  if (!(Number(row.savetime) > 0)) counts.noSavetime = 1;
  for (const [key, building] of Object.entries(row.buildingdata ?? {})) {
    if (!isBuilding(building)) continue;
    for (const odd of odditiesOf(row.type, building, key, row.buildinghealthdata)) counts[odd] = (counts[odd] ?? 0) + 1;
  }
  return counts;
};

/** D9: rows no rule of today's was written for. */
const isOdd = (row: LegacyYard, building: BuildingData, key: string): boolean =>
  odditiesOf(row.type, building, key, row.buildinghealthdata).some((odd) => odd !== "staleHealth");

const isStale = (row: LegacyYard, building: BuildingData, key: string): boolean =>
  odditiesOf(row.type, building, key, row.buildinghealthdata).includes("staleHealth");

/** Today's own pause rule (`isCountdownPaused`), on the row as it was stored. */
const heldToday = (row: LegacyYard, building: BuildingData): boolean =>
  Boolean(building.rE) ||
  building.hp != null ||
  (row.buildinghealthdata != null && String(building.id) in row.buildinghealthdata);

/**
 * The fields the clock's building at `at` and today's building disagree on.
 *
 * @param behind - Seconds today's running countdowns still have to be moved on
 *   by: a reader that only finishes what ended leaves the others as stored.
 */
const differences = (
  type: string | undefined,
  clock: ClockBuilding,
  today: BuildingData,
  reading: unknown,
  at: number,
  behind = 0
): Unexplained[] => {
  const found: Unexplained[] = [];
  const note = (field: string, mine: unknown, theirs: unknown): void => {
    found.push({ id: Number(today.id ?? 0), t: Number(today.t), field, clock: shown(mine), today: shown(theirs) });
  };
  for (const field of PLAIN) if (!same(clock[field], today[field])) note(field, clock[field], today[field]);

  const { job, queued } = clock;
  for (const field of FIELDS) {
    const kind = KIND_OF[field];
    const mine =
      job?.k === kind ? (isRunning(job) ? job.e - at : job.left) : (queued?.find((one) => one.k === kind)?.left ?? 0);
    const stored = Number(today[field]) || 0;
    const theirs = stored === 0 ? 0 : stored - behind;
    if (mine !== theirs) note(field, mine, theirs);
  }

  const mine = healthAt(type, clock, at);
  const theirs = reading == null ? undefined : Number(reading);
  if (mine !== theirs && !(mine === undefined && theirs === undefined)) note("health", mine, theirs);
  if (Boolean(clock.repair) !== Boolean(today.rE)) note("rE", Boolean(clock.repair), Boolean(today.rE));
  return found;
};

/** Whether today left this building exactly as it was stored: its timers stood still. */
const stoodStill = (stored: BuildingData, today: BuildingData): boolean =>
  FIELDS.every((field) => same(stored[field], today[field])) && same(stored.l, today.l) && same(stored.fort, today.fort);

const finishedToday = (stored: BuildingData, today: BuildingData): boolean => {
  const [first] = countdowns(stored);
  return first !== undefined && !today[first];
};

/** Every building both the stored row and today's answer hold, with the clock's. */
const eachBuilding = (
  row: LegacyYard,
  clock: ClockYard,
  today: BuildingDataMap | null | undefined,
  run: (key: string, stored: BuildingData, clock: ClockBuilding, today: BuildingData) => void
): void => {
  for (const [key, after] of Object.entries(today ?? {})) {
    const stored = row.buildingdata?.[key];
    const mine = clock.buildings[key];
    if (isBuilding(after) && isBuilding(stored) && mine) run(key, stored, mine, after);
  }
};

const isLong = (from: number, at: number): boolean => at - from > MAX_REPLAY_SECONDS;

/** A finished job as `catchUpYard` reports it. */
export interface TodaysJob {
  kind: string;
  id: unknown;
  at: number;
}

const CLOCK_KINDS = new Set<string>(["build", "upgrade", "fortify", "repair"]);

/**
 * `catchUpYard`'s repairs and buildings steps.
 *
 * @param row - As stored, `savetime` the second the steps counted from.
 * @param after - The yard after them.
 */
export const compareCatchUp = (
  row: LegacyYard,
  after: Pick<LegacyYard, "buildingdata" | "buildinghealthdata">,
  jobs: readonly TodaysJob[],
  at: number
): Verdict => {
  const result = verdict();
  const from = clockStart(row, at);
  const read = yardAsOf(fromLegacy(row, at), at);
  const excused = new Set<number>();

  eachBuilding(row, read.yard, after.buildingdata, (key, stored, mine, today) => {
    const found = differences(row.type, mine, today, rawReading(today, key, after.buildinghealthdata), at);
    const cause = isOdd(row, stored, key) ? "D9" : isLong(from, at) ? "D8" : null;
    if (cause) excused.add(idOf(key, stored));
    if (found.length === 0) return;
    if (cause) blame(result, cause);
    else result.unexplained.push(...found);
  });

  const nameOf = (one: TodaysJob | ClockEvent): string => `${one.kind}:${one.id}:${one.at}`;
  const mine = new Set(read.events.map(nameOf));
  const theirs = new Set(jobs.filter((job) => CLOCK_KINDS.has(job.kind)).map(nameOf));
  const only = (from: Set<string>, not: Set<string>): [string, string, number][] =>
    [...from].filter((name) => !not.has(name)).map((name) => name.split(":") as [string, string, string]).map(([k, id, s]) => [k, id, Number(s)]);
  for (const [kind, id, second] of only(mine, theirs)) {
    if (!excused.has(Number(id))) result.unexplained.push({ id: Number(id), t: null, field: `${kind} event`, clock: second, today: null });
  }
  for (const [kind, id, second] of only(theirs, mine)) {
    if (!excused.has(Number(id))) result.unexplained.push({ id: Number(id), t: null, field: `${kind} event`, clock: null, today: second });
  }
  return result;
};

/**
 * A reader that replays the countdowns but no repairs.
 *
 * @param today - The buildings it goes on with.
 * @param options.running - What it does with a countdown still running: leaves
 *   it as stored (`finishEndedTimers`) or moves it on (`advanceBuildingTimers`).
 * @param options.missed - The cause of a finished repair it does not see.
 * @param options.writes - It stores the result, so what it finished goes unpaid (D5).
 */
export const compareReader = (
  row: LegacyYard,
  today: BuildingDataMap | null | undefined,
  at: number,
  options: { running: "asStored" | "movedOn"; missed: "D2" | "D4"; writes?: boolean }
): Verdict => {
  const result = verdict();
  const from = clockStart(row, at);
  const { yard } = yardAsOf(fromLegacy(row, at), at);
  eachBuilding(row, yard, today, (key, stored, mine, after) => {
    const behind = options.running === "asStored" && !heldToday(row, stored) ? at - from : 0;
    const found = differences(row.type, mine, after, rawReading(after, key, row.buildinghealthdata), at, behind);
    if (found.length === 0) {
      if (options.writes && finishedToday(stored, after)) blame(result, "D5");
    } else if (isOdd(row, stored, key)) blame(result, "D9");
    else if ((stored.rE || isStale(row, stored, key)) && stoodStill(stored, after)) blame(result, options.missed);
    else if (isLong(from, at)) blame(result, "D8");
    else result.unexplained.push(...found);
  });
  return result;
};

/** The landing of an attack on a yard. */
export interface LandedAttack {
  readonly start: number;
  /** The battle's own last second. */
  readonly over: number;
  /** When it was landed: the moment today's countdowns run on to. */
  readonly landedAt: number;
}

/**
 * An attack's landing.
 *
 * @param row - The row the attack was fought on, before anything of the landing.
 * @param after - The row as landed: `buildinghealthdata` is what the battle left.
 */
export const compareLanding = (
  row: LegacyYard,
  after: Pick<LegacyYard, "buildingdata" | "buildinghealthdata">,
  { start, over, landedAt }: LandedAttack
): Verdict => {
  const result = verdict();
  const from = clockStart(row, landedAt);
  const health = after.buildinghealthdata ?? {};
  const landed = afterAttack(fromLegacy(row, landedAt), { start, over: Math.min(over, landedAt), health });
  const { yard } = yardAsOf(landed.yard, landedAt);

  eachBuilding(row, yard, after.buildingdata, (key, stored, mine, today) => {
    const found = differences(row.type, mine, today, health[String(stored.id ?? key)], landedAt);
    const [field] = countdowns(stored);
    const left = field ? Number(stored[field]) : 0;
    if (found.length === 0) {
      if (finishedToday(stored, today)) blame(result, "D5");
    } else if (isOdd(row, stored, key)) blame(result, "D9");
    else if (stored.rE || isStale(row, stored, key)) {
      if (!stoodStill(stored, today)) result.unexplained.push(...found);
      else blame(result, start - from > JUST_WRITTEN_SECONDS ? "D2" : "D3");
    } else if (isLong(from, landedAt)) blame(result, "D8");
    else if (
      field &&
      mine.job &&
      !isRunning(mine.job) &&
      mine.job.left === left - (start - from) &&
      Math.max(0, left - (landedAt - from)) === (Number(today[field]) || 0)
    ) {
      blame(result, "D1");
    } else result.unexplained.push(...found);
  });
  return result;
};

/** The map's busy or free worker (`outpostWorkerAt`). */
export const compareWorker = (row: LegacyYard, today: WorkerState, at: number): Verdict => {
  const result = verdict();
  const mine = workerAsOf(yardAsOf(fromLegacy(row, at), at).yard);
  if (same(mine, today)) return result;
  const buildings = Object.entries(row.buildingdata ?? {}).filter((entry): entry is [string, BuildingData] => isBuilding(entry[1]));
  if (buildings.some(([key, one]) => countdowns(one).length > 0 && isOdd(row, one, key))) blame(result, "D9");
  else if (buildings.some(([key, one]) => countdowns(one).length > 0 && (one.rE || isStale(row, one, key)))) blame(result, "D4");
  else if (isLong(clockStart(row, at), at)) blame(result, "D8");
  else {
    const say = (state: WorkerState): unknown => (state.busy ? (state.finishAt ?? "paused") : "free");
    result.unexplained.push({ id: null, t: null, field: "worker", clock: say(mine), today: say(today) });
  }
  return result;
};

/** How a building's entry may change by being converted and converted back. */
export type Tidied = "healthInBothPlaces" | "staleHealth" | "repairFlag" | "rounded" | "oddRow";

export interface RoundTrip {
  /** Buildings that come back other than they were, by the harmless reason. */
  tidied: Partial<Record<Tidied, number>>;
  unexplained: Unexplained[];
}

/**
 * Whether a row converted to the clock and back at its own `savetime` is the
 * row again, every field of every building included: what the switch
 * (step 4) and the way back from it rest on.
 */
export const roundTrip = (row: LegacyYard, now: number): RoundTrip => {
  const result: RoundTrip = { tidied: {}, unexplained: [] };
  const from = clockStart(row, now);
  const back = toLegacy(fromLegacy(row, now), from);
  const lose = (id: number | null, t: number | null, field: string, clock: unknown, today: unknown): void => {
    result.unexplained.push({ id, t, field, clock: shown(clock), today: shown(today) });
  };

  const listed = new Set<string>();
  for (const [key, stored] of Object.entries(row.buildingdata ?? {})) {
    const returned = back.buildingdata[key];
    if (!isBuilding(stored) || !isBuilding(returned)) {
      if (!same(stored, returned)) lose(Number(key), null, "entry", returned, stored);
      continue;
    }
    const id = String(stored.id ?? key);
    listed.add(id);
    const reasons = new Set<Tidied>();
    const odd = isOdd(row, stored, key);
    const before = rawReading(stored, key, row.buildinghealthdata);
    const after = back.buildinghealthdata[id];

    for (const field of new Set([...Object.keys(stored), ...Object.keys(returned)])) {
      if (field === "hp" || same(stored[field], returned[field])) continue;
      if (odd) reasons.add("oddRow");
      else if (field === "rE" && !returned.rE && after === undefined) reasons.add("repairFlag");
      else if (Number(stored[field]) === returned[field]) reasons.add("rounded");
      else lose(Number(id), Number(stored.t), field, returned[field], stored[field]);
    }

    if (before != null && after === undefined) {
      const full = fullHealth(row.type, stored);
      if (odd) reasons.add("oddRow");
      else if (stored.rE || (full > 0 && Number(before) >= full)) reasons.add(stored.rE ? "repairFlag" : "staleHealth");
      else lose(Number(id), Number(stored.t), "health", after, before);
    } else if (before != null) {
      if (after !== Number(before)) {
        if (odd) reasons.add("oddRow");
        else if (stored.rE && after === Math.max(0, Math.floor(Number(before)))) reasons.add("rounded");
        else lose(Number(id), Number(stored.t), "health", after, before);
      } else if (!same(stored.hp, returned.hp) || row.buildinghealthdata?.[id] == null) reasons.add("healthInBothPlaces");
    }
    for (const reason of reasons) result.tidied[reason] = (result.tidied[reason] ?? 0) + 1;
  }

  // Readings of ids the yard does not list (fired traps) come back as they were.
  for (const [id, health] of Object.entries(row.buildinghealthdata ?? {})) {
    if (!listed.has(id) && !same(health, back.buildinghealthdata[id])) lose(Number(id), null, "stray health", back.buildinghealthdata[id], health);
  }
  return result;
};
