import type { BuildingHealthData } from "../../../types/BuildingData.js";
import { yardAsOf, type YardAsOf } from "./asOf.js";
import { fullHealth, healthAt, repairFrom } from "./health.js";
import type { ClockBuilding, ClockJob, ClockYard } from "./types.js";
import { isRunning } from "./types.js";

/**
 * What happens to a yard at one moment (`docs/design/yard-clock.md` §4-5):
 * an attack, a repair started or finished, time taken off a job. Each first
 * settles the yard at that moment, and returns what ended by then as
 * {@link yardAsOf} does, for the caller to pay.
 */

/** Rebuilds the yard with `change` applied to every building it returns something else for. */
const withChanges = (
  settled: YardAsOf,
  at: number,
  change: (building: ClockBuilding, id: string) => ClockBuilding
): YardAsOf => {
  const buildings: Record<string, ClockBuilding> = {};
  for (const [key, building] of Object.entries(settled.yard.buildings)) {
    buildings[key] = building ? change(building, String(building.id ?? key)) : building;
  }
  const after = yardAsOf({ ...settled.yard, buildings }, at);
  return { ...after, events: [...settled.events, ...after.events] };
};

const paused = (job: ClockJob, at: number): ClockJob => (isRunning(job) ? { k: job.k, left: job.e - at } : job);

export interface AttackOnYard {
  /** The attack's start: the battle is fought on the yard as of then. */
  readonly start: number;
  /** The second the yard given was last settled at, when that is after `start`: its health is of then. */
  readonly settled?: number;
  /** The battle's own last second (start plus the ticks fought), never the moment it was settled. */
  readonly over: number;
  /** `buildinghealthdata` as the battle left it. */
  readonly health: Readonly<BuildingHealthData>;
}

/**
 * The yard after an attack. Nothing here knows when the attack was settled,
 * so an abandoned one leaves exactly what a finished one would.
 *
 * - Ended by the start: finished, and stays finished, damaged or not.
 * - Hit with a job running: paused with the time left at the start.
 * - Hit with a job already paused: its time left stands.
 * - Hit while being repaired: the repair goes on from the health the battle
 *   left, from the battle's end, as today's kept repair flag has it.
 * - Not hit: untouched, a running job and a running repair included.
 *
 * Fired traps leave the list through `buildingDataHandler`, as today.
 */
export const afterAttack = (stored: ClockYard, attack: AttackOnYard): YardAsOf => {
  const over = Math.max(attack.start, attack.over);
  const settled = yardAsOf(stored, attack.start);
  const seen = Math.max(attack.start, attack.settled ?? attack.start);
  const { type } = stored;

  const hit = withChanges(settled, attack.start, (building, id) => {
    const after = attack.health[id];
    if (after === undefined) return building;
    const before = healthAt(type, building, seen) ?? (fullHealth(type, building) || Infinity);
    if (after >= before) return building;

    const { repair, hp: _before, job, ...rest } = building;
    return {
      ...rest,
      ...(job && { job: paused(job, attack.start) }),
      ...(repair ? { repair: repairFrom(type, building, Math.max(0, Math.floor(after)), over) } : { hp: after }),
    };
  });

  const strayHealth: BuildingHealthData = { ...hit.yard.strayHealth };
  const listed = new Set(Object.entries(hit.yard.buildings).map(([key, building]) => String(building?.id ?? key)));
  for (const [id, health] of Object.entries(attack.health)) if (!listed.has(id)) strayHealth[id] = health;
  return { ...hit, yard: { ...hit.yard, strayHealth } };
};

/** Starts a repair on every damaged building named (all of them without `ids`) that is not healing yet. */
export const startRepairs = (stored: ClockYard, at: number, ids?: readonly number[]): YardAsOf =>
  withChanges(yardAsOf(stored, at), at, (building, id) => {
    if (building.hp === undefined || (ids && !ids.includes(Number(id)))) return building;
    if (!(fullHealth(stored.type, building) > 0)) return building;
    const { hp, ...rest } = building;
    return { ...rest, repair: repairFrom(stored.type, building, Math.max(0, Math.floor(hp)), at) };
  });

/** Makes every damaged building named (all of them without `ids`) whole at `at`; its paused job runs on from there. */
export const finishRepairs = (stored: ClockYard, at: number, ids?: readonly number[]): YardAsOf =>
  withChanges(yardAsOf(stored, at), at, (building, id) => {
    if ((building.hp === undefined && !building.repair) || (ids && !ids.includes(Number(id)))) return building;
    const { hp, repair, ...rest } = building;
    return { ...rest, repair: { h: repair?.h ?? hp ?? 0, s: at, e: at } };
  });

/**
 * Takes `seconds` off a running job (`Infinity` finishes it); it ends no
 * earlier than `at`. Null when that building has no job running at `at`:
 * none, ended already, or paused, which the routes refuse (`409 damaged`).
 */
export const shortenJob = (stored: ClockYard, at: number, id: number, seconds: number): YardAsOf | null => {
  const settled = yardAsOf(stored, at);
  const found = Object.entries(settled.yard.buildings).find(([key, one]) => Number(one?.id ?? key) === id)?.[1];
  if (!found || !isRunning(found.job)) return null;
  const job: ClockJob = { k: found.job.k, e: Math.max(at, found.job.e - Math.max(0, seconds)) };
  return withChanges(settled, at, (building) => (building === found ? { ...building, job } : building));
};
