import type { ClockBuilding, ClockEvent, ClockYard } from "./types.js";
import { isRunning } from "./types.js";

/**
 * The one way to read a yard: what it is at second `at`
 * (`docs/design/yard-clock.md` §3).
 *
 * - Pure: no clock, no database; the yard it is given is never changed.
 * - A job or repair is done at its end second: `end <= at` is finished.
 * - Reading twice is reading once: `asOf(asOf(y, a), b)` equals `asOf(y, b)`
 *   for `a <= b`, and the two lists of events together are the one list.
 * - It cannot go back: asked for a second before the yard was last settled,
 *   what had ended stays ended.
 * - Nothing ended: the same object comes back, so there is nothing to write.
 * - Whoever writes the yard must also pay `events` (points, quests, notices);
 *   a reader that writes nothing ignores them.
 */
export interface YardAsOf {
  readonly yard: ClockYard;
  /** What ended, oldest first; at one second a repair comes before a job. */
  readonly events: readonly ClockEvent[];
  /** The next second at which anything ends by itself, or null. */
  readonly next: number | null;
}

/** A running attack's yard stands at the attack's start until the attack lands (§4). */
export const readingMoment = (now: number, attackStart: number | null): number =>
  attackStart === null ? now : Math.min(now, attackStart);

const levelOf = (building: ClockBuilding): number => {
  const level = Number(building.l);
  return Number.isFinite(level) && level > 0 ? level : 1;
};

/** What finishing a job leaves, as `advanceBuildingTimers` leaves it. */
const finished = (building: ClockBuilding, id: number, at: number): { building: ClockBuilding; event: ClockEvent } => {
  const { job, queued, cL: _length, hl: _helpers, ...rest } = building;
  const kind = job!.k;
  const next: Record<string, unknown> & { t: number } = rest;
  const from = kind === "build" ? 0 : levelOf(building);

  if (kind === "build") {
    if (next.prefab) next.l = next.prefab;
    delete next.prefab;
  } else {
    delete next.wd;
    if (kind === "upgrade") next.l = (Number(next.l) || 1) + 1;
    else {
      next.fort = (Number(next.fort) || 0) + 1;
      // A fortify keeps no length of its own; one left from before stays.
      if (_length !== undefined) next.cL = _length;
    }
  }

  const [first, ...others] = queued ?? [];
  if (first) next.job = { k: first.k, e: at + first.left };
  if (others.length > 0) next.queued = others;

  return {
    building: next,
    event: {
      kind,
      id,
      t: Number(building.t),
      at,
      from,
      level: levelOf(next),
      ...(kind === "fortify" && { fort: Number(next.fort) }),
    },
  };
};

/** One building at `at`. */
const buildingAsOf = (stored: ClockBuilding, id: number, at: number, events: ClockEvent[]): ClockBuilding => {
  let building = stored;

  const { repair } = building;
  if (repair && repair.e <= at) {
    const { repair: _done, job, ...whole } = building;
    building = { ...whole, ...(job && { job: isRunning(job) ? job : { k: job.k, e: repair.e + job.left } }) };
    const level = levelOf(building);
    events.push({ kind: "repair", id, t: Number(building.t), at: repair.e, from: level, level });
  }

  while (isRunning(building.job) && building.job.e <= at) {
    const done = finished(building, id, building.job.e);
    building = done.building;
    events.push(done.event);
  }
  return building;
};

/** The next second this building changes by itself: its repair's end, else its job's. */
const nextOf = (building: ClockBuilding): number =>
  building.repair ? building.repair.e : isRunning(building.job) ? building.job.e : Infinity;

export const yardAsOf = (yard: ClockYard, at: number): YardAsOf => {
  const events: ClockEvent[] = [];
  let buildings: Record<string, ClockBuilding> | null = null;
  let next = Infinity;

  for (const [key, stored] of Object.entries(yard.buildings)) {
    // Most buildings have nothing under way.
    if (!stored?.job && !stored?.repair) continue;
    const building = buildingAsOf(stored, Number(stored.id ?? key), at, events);
    if (building !== stored) {
      buildings ??= { ...yard.buildings };
      buildings[key] = building;
    }
    next = Math.min(next, nextOf(building));
  }

  events.sort((a, b) => a.at - b.at || Number(b.kind === "repair") - Number(a.kind === "repair"));
  return {
    yard: buildings ? { ...yard, buildings } : yard,
    events,
    next: Number.isFinite(next) ? next : null,
  };
};
