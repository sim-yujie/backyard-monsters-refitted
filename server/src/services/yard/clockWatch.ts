import type { BuildingDataMap, BuildingHealthData } from "../../types/BuildingData.js";
import {
  compareCatchUp,
  compareLanding,
  compareReader,
  compareWorker,
  oddRow,
  roundTrip,
  type Cause,
  type Oddity,
  type Tidied,
  type TodaysJob,
  type Unexplained,
  type Verdict,
} from "./clock/compare.js";
import type { LegacyYard } from "./clock/types.js";
import type { WorkerState } from "./clock/worker.js";

/**
 * The silent comparison (`docs/design/yard-clock.md` §10, step 2): where the
 * game reads a yard's timers today, the yard clock works out the same yard
 * from the same row, and the two are counted as equal or not. Nothing is
 * stored, sent or changed.
 *
 * Off until {@link startClockWatch}, which the server calls only with
 * `YARD_CLOCK_COMPARE=on`. Off, each hook below is one `if`.
 *
 * It cannot hurt the request it runs in: a failure is caught and counted, and
 * once {@link BUDGET_MS} is spent within a second the rest of that second goes
 * uncompared (`skipped`). It runs in place and not later, as the yard's
 * objects may be changed by the time a later moment comes.
 *
 * What it logs, once an hour, outside any request (a line logged inside one
 * carries the caller's address): `yard-clock-compare`, the counters, and up to
 * {@link DETAILS_AN_HOUR} `yard-clock-unexplained`, by row and building id.
 * `src/scripts/yard-clock-report.ts` adds them up.
 */

export type WatchPoint = "catchUp" | "attackStart" | "landing" | "visit" | "map" | "army";

/** The share of each point's calls that is compared. The rest are read far more often than they change. */
export const SAMPLE: Readonly<Record<WatchPoint | "roundTrip", number>> = {
  catchUp: 1,
  attackStart: 1,
  landing: 1,
  visit: 0.2,
  map: 0.02,
  army: 0.02,
  // Of the catch-ups: converting the row and back costs about as much again.
  roundTrip: 0.2,
};

/** Time spent comparing in any one second after which no more is started: about half a percent of one processor. */
export const BUDGET_MS = 5;
/** The part of it kept for an attack's start and landing, which are rare and the ones that change the most. */
export const ATTACK_SHARE_MS = 1;
export const DETAILS_AN_HOUR = 20;
const HOUR_MS = 3_600_000;

interface PointCounts {
  compared: number;
  equal: number;
  /** Yards with at least one unexplained difference. */
  unexplained: number;
  /** Buildings that differ, by cause (§8). */
  causes: Partial<Record<Cause, number>>;
  ms: number;
}

/** One hour's counters: the `yard-clock-compare` line. */
export interface WatchHour {
  from: string;
  to: string;
  points: Partial<Record<WatchPoint, PointCounts>>;
  /** Rows converted to the clock and back; `same` or tidied, never lost, is what step 4 needs. */
  roundTrip: { rows: number; same: number; unexplained: number; tidied: Partial<Record<Tidied, number>>; ms: number };
  /** Rows looked at (each catch-up) and what was odd in them. */
  odd: { rows: number; oddRows: number; found: Partial<Record<Oddity, number>> };
  ms: number;
  slowestMs: number;
  skipped: number;
  failed: number;
  firstFailure?: string;
}

interface Detail extends Unexplained {
  point: WatchPoint | "roundTrip";
  basesaveid: number | null;
  savetime: number | null;
  at: number;
}

/** The part of the logger it uses. */
export interface WatchLog {
  info(message: string, properties: Record<string, unknown>): void;
  warn(message: string, properties: Record<string, unknown>): void;
}

export interface WatchOptions {
  log: WatchLog;
  everyMs?: number;
  /** For tests: which calls are sampled, and the clock its own time is measured on. */
  random?: () => number;
  elapsed?: () => number;
}

interface Watch {
  log: WatchLog;
  random: () => number;
  elapsed: () => number;
  hour: WatchHour;
  details: Detail[];
  second: number;
  spentMs: number;
}

let watch: Watch | null = null;

const newHour = (): WatchHour => ({
  from: new Date().toISOString(),
  to: "",
  points: {},
  roundTrip: { rows: 0, same: 0, unexplained: 0, tidied: {}, ms: 0 },
  odd: { rows: 0, oddRows: 0, found: {} },
  ms: 0,
  slowestMs: 0,
  skipped: 0,
  failed: 0,
});

const tenths = (ms: number): number => Math.round(ms * 10) / 10;

/** Logs the hour so far and starts the next. A quiet hour logs too: it shows the comparison was on. */
const flush = (on: Watch): void => {
  const { hour, details } = on;
  on.hour = newHour();
  on.details = [];
  hour.to = on.hour.from;
  for (const one of [hour, hour.roundTrip, ...Object.values(hour.points)]) one.ms = tenths(one.ms);
  hour.slowestMs = tenths(hour.slowestMs);
  on.log.info("Yard clock comparison: {ms} ms spent, {skipped} skipped, {failed} failed", {
    event: "yard-clock-compare",
    ...hour,
  });
  for (const detail of details) {
    on.log.warn("Yard clock: {field} of building {id} in yard {basesaveid} differs at {point}", {
      event: "yard-clock-unexplained",
      ...detail,
    });
  }
};

/**
 * Turns the comparison on. Call it outside any request.
 *
 * @returns Logs what is counted so far and turns it off; the server's shutdown calls it.
 */
export const startClockWatch = ({
  log,
  everyMs = HOUR_MS,
  random = Math.random,
  elapsed = () => performance.now(),
}: WatchOptions): (() => void) => {
  const mine: Watch = { log, random, elapsed, hour: newHour(), details: [], second: -1, spentMs: 0 };
  watch = mine;
  const timer = setInterval(() => flush(mine), everyMs);
  timer.unref();
  return () => {
    if (watch !== mine) return;
    watch = null;
    clearInterval(timer);
    flush(mine);
  };
};

/** Runs one comparison within the budget; what it throws is counted and goes no further. */
const guarded = (on: Watch, attack: boolean, run: () => void): number => {
  const started = on.elapsed();
  const second = Math.floor(started / 1000);
  if (second !== on.second) {
    on.second = second;
    on.spentMs = 0;
  }
  if (on.spentMs >= (attack ? BUDGET_MS : BUDGET_MS - ATTACK_SHARE_MS)) {
    on.hour.skipped++;
    return 0;
  }
  try {
    run();
  } catch (err) {
    on.hour.failed++;
    on.hour.firstFailure ??= String(err).slice(0, 200);
  }
  const ms = on.elapsed() - started;
  on.spentMs += ms;
  on.hour.ms += ms;
  on.hour.slowestMs = Math.max(on.hour.slowestMs, ms);
  return ms;
};

const addTo = <K extends string>(total: Partial<Record<K, number>>, more: Partial<Record<K, number>>): void => {
  for (const [key, count] of Object.entries(more) as [K, number][]) total[key] = (total[key] ?? 0) + count;
};

const numberOrNull = (value: unknown): number | null => (Number.isFinite(Number(value ?? NaN)) ? Number(value) : null);

const keep = (on: Watch, point: Detail["point"], row: object, at: number, found: readonly Unexplained[]): void => {
  const { basesaveid, savetime } = row as { basesaveid?: unknown; savetime?: unknown };
  for (const one of found) {
    if (on.details.length >= DETAILS_AN_HOUR) return;
    on.details.push({ ...one, point, basesaveid: numberOrNull(basesaveid), savetime: numberOrNull(savetime), at });
  }
};

const compare = (on: Watch, point: WatchPoint, row: object, at: number, run: () => Verdict): void => {
  const counts = (on.hour.points[point] ??= { compared: 0, equal: 0, unexplained: 0, causes: {}, ms: 0 });
  counts.ms += guarded(on, point === "landing" || point === "attackStart", () => {
    const { causes, unexplained } = run();
    counts.compared++;
    addTo(counts.causes, causes);
    if (unexplained.length > 0) {
      counts.unexplained++;
      keep(on, point, row, at, unexplained);
    } else if (Object.keys(causes).length === 0) counts.equal++;
  });
};

/**
 * The columns the timers live in, held as they are now: today's steps replace
 * a building they change and never write into it, but they do replace the maps.
 */
const heldRow = (save: LegacyYard, savetime: LegacyYard["savetime"] = save.savetime): LegacyYard => ({
  type: save.type,
  buildingdata: save.buildingdata && { ...save.buildingdata },
  buildinghealthdata: save.buildinghealthdata && { ...save.buildinghealthdata },
  savetime,
});

const tryRoundTrip = (on: Watch, save: object, row: LegacyYard, now: number): void => {
  const total = on.hour.roundTrip;
  total.ms += guarded(on, false, () => {
    const { tidied, unexplained } = roundTrip(row, now);
    total.rows++;
    addTo(total.tidied, tidied);
    if (unexplained.length > 0) {
      total.unexplained++;
      keep(on, "roundTrip", save, now, unexplained);
    } else if (Object.keys(tidied).length === 0) total.same++;
  });
};

/**
 * Around `catchUpYard`'s repairs and buildings steps. Called before them;
 * what it returns is called after them, with what they finished, and with the
 * row they left when that is not `save` itself (a copy, once the clock runs the catch-up).
 *
 * @param from - The second the steps count from (`savetime`, or `now` for a yard just begun).
 */
export const watchCatchUp = (
  save: LegacyYard,
  from: number,
  now: number
): ((completed: readonly TodaysJob[], after?: LegacyYard) => void) | undefined => {
  const on = watch;
  if (!on) return undefined;
  const { basesaveid } = save as { basesaveid?: unknown };
  let row: LegacyYard | undefined;
  guarded(on, false, () => {
    row = heldRow(save, from);
    const found = oddRow({ ...row, savetime: save.savetime });
    on.hour.odd.rows++;
    if (Object.keys(found).length > 0) on.hour.odd.oddRows++;
    addTo(on.hour.odd.found, found);
  });
  const before = row;
  if (!before) return undefined;
  return (completed, after = save) => {
    const named = { basesaveid, savetime: from };
    compare(on, "catchUp", named, now, () => compareCatchUp(before, after, completed, now));
    if (on.random() < SAMPLE.roundTrip) tryRoundTrip(on, named, before, now);
  };
};

/** An attack's start on an outpost, where `finishEndedTimers` made `today` of the row's buildings. */
export const watchAttackStart = (row: LegacyYard, today: BuildingDataMap, now: number): void => {
  const on = watch;
  if (!on) return;
  compare(on, "attackStart", row, now, () =>
    compareReader(row, today, now, { running: "asStored", missed: "D2", writes: true })
  );
};

/**
 * What today's code makes of a row. Where a reader already goes by the clock
 * (step 3) it is a function, so the old way is worked out only for the reads
 * that are compared.
 */
type Today<Value> = Value | (() => Value);
const valueOf = <Value extends object | null | undefined>(today: Today<Value>): Value =>
  typeof today === "function" ? (today as () => Value)() : today;

/** A visitor's look at a yard, sampled. */
export const watchVisit = (row: LegacyYard, today: Today<BuildingDataMap>, now: number): void => {
  const on = watch;
  if (!on || on.random() >= SAMPLE.visit) return;
  compare(on, "visit", row, now, () => compareReader(row, valueOf(today), now, { running: "asStored", missed: "D4" }));
};

/** The buildings an army was caught up with before patch 13.9 (`catchUpArmy`), sampled. */
export const watchArmy = (row: LegacyYard, today: Today<BuildingDataMap | null | undefined>, now: number): void => {
  const on = watch;
  if (!on || on.random() >= SAMPLE.army) return;
  compare(on, "army", row, now, () => compareReader(row, valueOf(today), now, { running: "movedOn", missed: "D4" }));
};

/** The worker the owner's map shows on an outpost, sampled. */
export const watchWorker = (row: LegacyYard, today: Today<WorkerState>, now: number): void => {
  const on = watch;
  if (!on || on.random() >= SAMPLE.map) return;
  compare(on, "map", row, now, () => compareWorker(row, valueOf(today), now));
};

interface LandedColumns {
  buildingdata?: BuildingDataMap | null;
  buildinghealthdata?: BuildingHealthData | null;
}

/**
 * Around an attack's landing on a player's yard. Called before anything of it
 * is written; what it returns is called once the countdowns are moved on, with
 * the row as landed.
 *
 * @param startedAt - The attack's start.
 * @param fought - Seconds the battle ran.
 */
export const watchLanding = (
  save: LegacyYard,
  startedAt: number,
  fought: number
): ((landed: Today<LandedColumns>, now: number) => void) | undefined => {
  const on = watch;
  if (!on) return undefined;
  let row: LegacyYard | undefined;
  guarded(on, true, () => {
    row = heldRow(save);
  });
  const before = row;
  if (!before) return undefined;
  const { basesaveid } = save as { basesaveid?: unknown };
  return (landed, now) =>
    compare(on, "landing", { basesaveid, savetime: before.savetime }, now, () =>
      compareLanding(before, valueOf(landed), { start: startedAt, over: startedAt + Math.ceil(fought), landedAt: now })
    );
};
