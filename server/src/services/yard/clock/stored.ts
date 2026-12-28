import type { BuildingData } from "../../../types/BuildingData.js";
import { clockAnchor, fromLegacy, withoutTimers } from "./legacy.js";
import type { ClockBuilding, ClockRepair, ClockJob, ClockYard, LegacyYard, PausedJob } from "./types.js";

/**
 * The clock as a row stores it (`save.yardclock`, step 4,
 * `docs/design/yard-clock.md` §7): only the buildings with something under
 * way or damaged, by their key in `buildingdata`. Everything else about a
 * building stays in `buildingdata`, which keeps the old fields beside this.
 *
 * It is worked out from the row being written, on every write (`Save`'s
 * hook), so both forms are always of the same write. A write that knows
 * nothing of the clock clears it (the trigger of migration
 * `20270210_AddYardClock`), and the row is then read from its old fields.
 */

/** The version this code writes and trusts. Raise it whenever the meaning of a stored clock changes. */
export const CLOCK_VERSION = 1;

/** One building's timers: the four fields of {@link ClockBuilding}. */
export interface StoredTimers {
  readonly job?: ClockJob;
  readonly queued?: readonly PausedJob[];
  readonly hp?: number;
  readonly repair?: ClockRepair;
}

export interface StoredClock {
  readonly v: number;
  /** Which write made it, so that no two writes store the same value (the trigger tells an old write by that). */
  readonly w: number;
  /** The next second anything on the yard ends by itself, or null. */
  readonly next: number | null;
  readonly b: Readonly<Record<string, StoredTimers>>;
}

const timersOf = ({ job, queued, hp, repair }: ClockBuilding): StoredTimers | null =>
  job || queued || hp !== undefined || repair
    ? { ...(job && { job }), ...(queued && { queued }), ...(hp !== undefined && { hp }), ...(repair && { repair }) }
    : null;

/**
 * The clock to store beside a row's old fields.
 *
 * @param row - The row as it is being written.
 * @param write - This write's own number.
 * @returns Null for a row that says no second its countdowns count from
 *   ({@link clockAnchor}): until it is saved they start at whatever moment it
 *   is read, and a stored second would run them down.
 */
export const storedClockOf = (row: LegacyYard, write: number): StoredClock | null => {
  const from = clockAnchor(row);
  if (from === null) return null;
  const clock = fromLegacy(row, from);
  const b: Record<string, StoredTimers> = {};
  for (const [key, building] of Object.entries(clock.buildings)) {
    const timers = building && typeof building === "object" ? timersOf(building) : null;
    if (timers) b[key] = timers;
  }
  let next: number | null = null;
  for (const { job, repair } of Object.values(b)) {
    const end = repair ? repair.e : job && "e" in job ? job.e : null;
    if (end !== null && (next === null || end < next)) next = end;
  }
  return { v: CLOCK_VERSION, w: write, next, b };
};

/** The columns a clock is worked out from. */
export const TIMER_COLUMNS = ["buildingdata", "buildinghealthdata", "savetime"] as const;

/**
 * A clock on its way to the database, for a write that sets only some of the
 * columns it was worked out from. `of` holds the others as this request read
 * them: the trigger stores the clock only if the row still has exactly those,
 * and takes `of` off (`20270210_AddYardClock`). Otherwise another request
 * changed them in between, and the clock would be of a row that never was.
 */
export const clockForWrite = (
  clock: StoredClock | null,
  row: LegacyYard,
  written: Readonly<Record<string, unknown>>
): (StoredClock & { of?: Record<string, unknown> }) | null => {
  const left = TIMER_COLUMNS.filter((column) => !(column in written));
  if (!clock || left.length === 0) return clock;
  return { ...clock, of: Object.fromEntries(left.map((column) => [column, row[column] ?? null])) };
};

/** A stored clock this code can trust, or null. */
export const trustedClock = (stored: unknown): StoredClock | null => {
  if (!stored || typeof stored !== "object") return null;
  const { v, b } = stored as Partial<StoredClock>;
  return v === CLOCK_VERSION && b && typeof b === "object" ? (stored as StoredClock) : null;
};

/**
 * The yard of a row and its stored clock. The row's own countdowns, health
 * and `savetime` are not read. Works on a slice of `buildingdata` too: a
 * stored building the slice leaves out is left out.
 */
export const fromStored = (row: LegacyYard, stored: StoredClock): ClockYard => {
  const buildings: Record<string, ClockBuilding> = {};
  const listed = new Set<string>();
  for (const [key, building] of Object.entries(row.buildingdata ?? {}) as [string, BuildingData][]) {
    if (!building || typeof building !== "object") {
      buildings[key] = building;
      continue;
    }
    listed.add(String(building.id ?? key));
    const timers = stored.b[key];
    buildings[key] = timers ? { ...withoutTimers(building), ...timers } : withoutTimers(building);
  }
  const strayHealth: Record<string, number> = {};
  for (const [id, health] of Object.entries(row.buildinghealthdata ?? {})) if (!listed.has(id)) strayHealth[id] = health;
  return { ...(row.type !== undefined && { type: row.type }), buildings, strayHealth };
};

