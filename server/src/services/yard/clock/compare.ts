import type { BuildingData, BuildingDataMap, BuildingHealthData } from "../../../types/BuildingData.js";
import { advanceBuildingTimers } from "../../base/advanceBuildingTimers.js";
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
 * A difference is put down to a cause of §8 only when today's answer is exactly
 * what that cause predicts for that building ({@link asToday}), every field and
 * event. Anything else is unexplained.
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

/** Whether the first of its two readings that is a number says it is whole: today's catch-up clears it (bug #79). */
const readsWhole = (row: LegacyYard, building: BuildingData, key: string): boolean => {
  const reading = [row.buildinghealthdata?.[String(building.id ?? key)], building.hp].find(
    (one) => one != null && (one as unknown) !== "" && !badNumber(one)
  );
  const full = fullHealth(row.type, building);
  return reading !== undefined && full > 0 && Number(reading) >= full;
};

/** Today's answer for one building, worked out from the clock's rules and the exceptions of §8 alone. */
interface AsToday {
  building: BuildingData;
  reading: unknown;
  events: { kind: string; id: unknown; at: number }[];
}

/**
 * What today's code is expected to make of one stored building: the clock's
 * answer, less what §8 changes. At most 30 days are replayed (D8); a second
 * countdown waits as stored, a countdown is taken as it stands however odd,
 * and a reading that is no number holds the building up (D9); and a reader
 * that replays no repairs leaves a damaged building alone (D2-D4).
 *
 * @param repairs - Whether the caller replays the repairs (a catch-up does).
 */
const asToday = (row: LegacyYard, key: string, stored: BuildingData, from: number, at: number, repairs: boolean): AsToday => {
  const reading = rawReading(stored, key, row.buildinghealthdata);
  const held = heldToday(row, stored) && (!repairs || (!stored.rE && !readsWhole(row, stored, key)));
  if (held) return { building: stored, reading, events: [] };

  const elapsed = Math.min(Math.max(at - from, 0), MAX_REPLAY_SECONDS);
  const until = from + elapsed;
  const [first, ...waiting] = countdowns(stored);
  const left = first ? Number(stored[first]) : 0;
  // No time has passed, or the countdown is no number: it stays as it is.
  const stuck = first !== undefined && (!Number.isFinite(left) || (elapsed === 0 && left <= 0));

  const alone: BuildingData = { ...stored };
  for (const field of stuck ? [first, ...waiting] : waiting) delete alone[field];
  const yard = fromLegacy({ ...row, buildingdata: { [key]: alone } }, at);
  let building = yard.buildings[key]!;
  // Today adds a repair's seconds to the countdown; one below zero that comes to 0 so is no countdown any more.
  const cancelled = building.job && building.repair && building.repair.e <= until && building.repair.e - from + left === 0;
  if (cancelled) {
    const { job: _job, ...jobless } = building;
    building = jobless;
  } else if (building.job) {
    const { k } = building.job;
    building = { ...building, job: isRunning(building.job) ? { k, e: from + Math.ceil(left) } : { k, left: Math.ceil(left) } };
  }
  const read = yardAsOf({ ...yard, buildings: { [key]: building } }, until);
  const { job, repair, hp: _hp, queued: _queued, ...rest } = read.yard.buildings[key]!;

  const after = rest as unknown as BuildingData;
  if (repair) after.rE = 1;
  if (first && job) after[first] = isRunning(job) ? job.e - until : job.left;
  if (first && stuck) after[first] = stored[first];
  for (const field of waiting) after[field] = stored[field];

  const healed = read.events.find((event) => event.kind === "repair")?.at ?? from;
  return {
    building: after,
    reading: healthAt(row.type, read.yard.buildings[key]!, until),
    events: read.events.map(({ kind, id, at: ended }) => ({
      kind,
      id,
      at: kind === "repair" ? ended : Math.max(from, Math.floor(healed + left)),
    })),
  };
};

/** The countdown as a whole number of seconds; none and one that is no number are 0. */
const whole = (value: unknown): number => Math.ceil(Number(value)) || 0;

/** Where today's building is not the one {@link asToday} expects. */
const unlike = (expected: AsToday, today: BuildingData, reading?: { value: unknown }): Unexplained[] => {
  const found: Unexplained[] = [];
  const note = (field: string, mine: unknown, theirs: unknown): void => {
    found.push({ id: Number(today.id ?? 0), t: Number(today.t), field, clock: shown(mine), today: shown(theirs) });
  };
  const { building } = expected;
  for (const field of PLAIN) if (!same(building[field], today[field])) note(field, building[field], today[field]);
  for (const field of FIELDS) if (whole(building[field]) !== whole(today[field])) note(field, building[field], today[field]);
  if (Boolean(building.rE) !== Boolean(today.rE)) note("rE", Boolean(building.rE), Boolean(today.rE));
  if (reading && !same(expected.reading, reading.value) && Number(expected.reading ?? NaN) !== Number(reading.value ?? NaN)) {
    note("health", expected.reading, reading.value);
  }
  return found;
};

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
  const expectedEvents: AsToday["events"] = [];
  const long = isLong(from, at);

  eachBuilding(row, read.yard, after.buildingdata, (key, stored, mine, today) => {
    const reading = rawReading(today, key, after.buildinghealthdata);
    const found = differences(row.type, mine, today, reading, at);
    const cause = isOdd(row, stored, key) ? "D9" : long ? "D8" : null;
    if (!cause) {
      result.unexplained.push(...found);
      return;
    }
    const expected = asToday(row, key, stored, from, at, true);
    excused.add(idOf(key, stored));
    expectedEvents.push(...expected.events);
    if (found.length === 0) return;
    const rest = unlike(expected, today, { value: reading });
    if (rest.length === 0) blame(result, cause);
    else result.unexplained.push(...rest);
  });

  const nameOf = (one: TodaysJob | ClockEvent): string => `${one.kind}:${one.id}:${one.at}`;
  const mine = new Set(
    [...read.events.filter((event) => !excused.has(event.id)), ...expectedEvents].map((event) => nameOf(event as TodaysJob))
  );
  const theirs = new Set(jobs.filter((job) => CLOCK_KINDS.has(job.kind)).map(nameOf));
  const only = (from: Set<string>, not: Set<string>): [string, string, number][] =>
    [...from].filter((name) => !not.has(name)).map((name) => name.split(":") as [string, string, string]).map(([k, id, s]) => [k, id, Number(s)]);
  for (const [kind, id, second] of only(mine, theirs)) {
    result.unexplained.push({ id: Number(id), t: null, field: `${kind} event`, clock: second, today: null });
  }
  for (const [kind, id, second] of only(theirs, mine)) {
    result.unexplained.push({ id: Number(id), t: null, field: `${kind} event`, clock: null, today: second });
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
      return;
    }
    const cause = isOdd(row, stored, key)
      ? "D9"
      : stored.rE || isStale(row, stored, key)
        ? options.missed
        : isLong(from, at)
          ? "D8"
          : null;
    const expected = asToday(row, key, stored, from, at, false);
    // What it leaves running still counts from the row's own second.
    const running = options.running === "asStored" && FIELDS.some((field) => whole(expected.building[field]) > 0 && whole(after[field]) > 0);
    const rest = unlike(running ? { ...expected, building: stored } : expected, after, {
      value: rawReading(after, key, row.buildinghealthdata),
    });
    if (rest.length > 0) result.unexplained.push(...rest);
    else if (cause) blame(result, cause);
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
      return;
    }
    const odd = isOdd(row, stored, key);
    const mending = Boolean(stored.rE) || isStale(row, stored, key);
    // Whatever the cause, the countdowns ran straight through the battle and no repair did.
    const rest = unlike(asToday(row, key, stored, from, landedAt, false), today);
    // The health is the battle's on both sides, but for a repair that ran on or a reading that is no number.
    if (!mending && !odditiesOf(row.type, stored, key, row.buildinghealthdata).includes("badHealth")) {
      rest.push(...found.filter((one) => one.field === "health"));
    }
    const heldAtStart = mine.job && !isRunning(mine.job) && mine.job.left === left - (start - from);
    if (rest.length > 0) result.unexplained.push(...rest);
    else if (odd) blame(result, "D9");
    else if (mending) blame(result, start - from > JUST_WRITTEN_SECONDS ? "D2" : "D3");
    else if (isLong(from, landedAt)) blame(result, "D8");
    else if (heldAtStart) blame(result, "D1");
    else result.unexplained.push(...found);
  });
  return result;
};

/** The map's busy or free worker (`outpostWorkerAt`). */
export const compareWorker = (row: LegacyYard, today: WorkerState, at: number): Verdict => {
  const result = verdict();
  const mine = workerAsOf(yardAsOf(fromLegacy(row, at), at).yard);
  if (same(mine, today)) return result;
  const from = clockStart(row, at);
  const buildings = Object.entries(row.buildingdata ?? {}).filter(
    (entry): entry is [string, BuildingData] => isBuilding(entry[1]) && countdowns(entry[1]).length > 0
  );
  const say = (state: WorkerState): unknown => (state.busy ? (state.finishAt ?? "paused") : "free");
  const expected = workerToday(row, buildings, from, at);
  const cause = buildings.some(([key, one]) => isOdd(row, one, key))
    ? "D9"
    : buildings.some(([key, one]) => one.rE || isStale(row, one, key))
      ? "D4"
      : isLong(from, at)
        ? "D8"
        : null;
  if (cause && same(expected, today.busy && today.finishAt !== null ? { busy: true, finishAt: Math.ceil(today.finishAt) } : today)) {
    blame(result, cause);
  } else {
    result.unexplained.push({ id: null, t: null, field: "worker", clock: say(cause ? expected : mine), today: say(today) });
  }
  return result;
};

/** The worker today's map is expected to show: each building's as {@link asToday} has it, a held one with no end. */
const workerToday = (row: LegacyYard, buildings: [string, BuildingData][], from: number, at: number): WorkerState => {
  let busy = false;
  let paused = false;
  let left = 0;
  for (const [key, stored] of buildings) {
    const { building } = asToday(row, key, stored, from, at, false);
    const isBuild = whole(building.cB) > 0 && !(Number(building.prefab) > 0);
    if (!isBuild && !(whole(building.cU) > 0) && !(whole(building.cF) > 0)) continue;
    busy = true;
    if (heldToday(row, stored)) paused = true;
    else left = Math.max(left, whole(building.cU || building.cB || building.cF));
  }
  return busy ? { busy, finishAt: paused ? null : at + left } : { busy };
};

/** How a building's entry may change by being converted and converted back. */
export type Tidied = "healthInBothPlaces" | "staleHealth" | "repairFlag" | "rounded" | "oddRow";

export interface RoundTrip {
  /** Buildings that come back other than they were, by the harmless reason. */
  tidied: Partial<Record<Tidied, number>>;
  unexplained: Unexplained[];
}

/**
 * A building whose odd countdowns are put right the way the conversion must:
 * part of a second counts as one, and one below zero or no number has run out,
 * so its job is finished as today's code finishes it; a job held up by damage
 * waits at 0.
 */
const withoutBadCountdowns = (stored: BuildingData, returned: BuildingData): BuildingData => {
  let tidy: BuildingData = { ...stored };
  for (const field of countdowns(stored)) {
    if (!badCountdown(stored[field])) continue;
    const seconds = Math.max(0, whole(stored[field]));
    if (seconds > 0 || returned[field] === 0) tidy[field] = seconds;
    else {
      const { hp, rE, ...one } = tidy;
      const others = FIELDS.filter((other) => other !== field && one[other]).map((other) => [other, one[other]]);
      for (const [other] of others) delete one[other as string];
      const done = advanceBuildingTimers({ one: { ...one, [field]: 1 } as BuildingData }, null, 1).one!;
      tidy = { ...done, ...Object.fromEntries(others), ...(hp !== undefined && { hp }), ...(rE !== undefined && { rE }) };
    }
  }
  return tidy;
};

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
    const odd = odditiesOf(row.type, stored, key, row.buildinghealthdata);
    const tidy = odd.includes("badCountdown") ? withoutBadCountdowns(stored, returned) : stored;
    const unreadable = odd.includes("badHealth");
    const before = rawReading(stored, key, row.buildinghealthdata);
    const after = back.buildinghealthdata[id];

    for (const field of new Set([...Object.keys(stored), ...Object.keys(returned)])) {
      if (field === "hp" || same(stored[field], returned[field])) continue;
      if (tidy !== stored && same(tidy[field], returned[field])) reasons.add("oddRow");
      else if (field === "rE" && !returned.rE && after === undefined) reasons.add("repairFlag");
      else if (Number(stored[field]) === returned[field]) reasons.add("rounded");
      else lose(Number(id), Number(stored.t), field, returned[field], stored[field]);
    }

    if (before != null && after === undefined) {
      const full = fullHealth(row.type, stored);
      if (unreadable) reasons.add("oddRow");
      else if (stored.rE || (full > 0 && Number(before) >= full)) reasons.add(stored.rE ? "repairFlag" : "staleHealth");
      else lose(Number(id), Number(stored.t), "health", after, before);
    } else if (before != null) {
      if (after !== Number(before)) {
        if (unreadable) reasons.add("oddRow");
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
