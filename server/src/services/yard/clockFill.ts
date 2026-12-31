import { CLOCK_VERSION, storedClockOf, type StoredClock } from "./clock/stored.js";
import { clockAnchor } from "./clock/legacy.js";
import type { LegacyYard } from "./clock/types.js";

/**
 * The slow batch of step 4 (`docs/design/yard-clock.md` §10): stores the clock
 * of every yard nobody has written since `YARD_CLOCK_STORE` was turned on.
 * Nothing waits for it: a row without a clock is read from its old fields.
 *
 * - **Gentle.** A few rows at a time, then a rest at least nine times as long
 *   as they took, so it never uses more than a tenth of one processor, nor of
 *   the database.
 * - **Stops and resumes anywhere.** Each batch stands on its own, and a row
 *   already done is passed over, so it can be ended and started at will.
 * - **Safe beside play.** It takes no lock while it works a clock out, and
 *   writes it only if the row has not been written since it was read
 *   (Postgres's own row version, `xmin`): the player's write wins. It never
 *   waits for a row someone has locked, but leaves it for the next run.
 */

/** Runs one statement with `$1`-style parameters; the caller's connection. */
export type RunSql = <Row>(query: string, params: readonly unknown[]) => Promise<Row[]>;

const YARDS = `type IN ('main', 'outpost', 'inferno')`;
const WITHOUT_CLOCK = `(yardclock IS NULL OR yardclock->'v' IS DISTINCT FROM '${CLOCK_VERSION}'::jsonb)`;

export interface FillOptions {
  batch?: number;
  /** The shortest rest between batches. */
  restMs?: number;
  /** Asked before each batch. */
  stopped?: () => boolean;
  sleep?: (ms: number) => Promise<unknown>;
  onBatch?: (soFar: FillCount) => void;
}

export interface FillCount {
  filled: number;
  /** Written by someone else meanwhile, who stored its clock or left it for the next run. */
  passed: number;
  /** Rows whose clock could not be worked out; they go on being read as before. */
  failed: number;
  /** Never saved, so nothing says when their countdowns began: they are read from the old fields. */
  unsaved: number;
  last: number;
}

type Read = LegacyYard & { basesaveid: number | string; version: string };

export const fillClocks = async (run: RunSql, options: FillOptions = {}): Promise<FillCount> => {
  const { batch = 25, restMs = 200, stopped = () => false, sleep = Bun.sleep, onBatch } = options;
  const count: FillCount = { filled: 0, passed: 0, failed: 0, unsaved: 0, last: 0 };
  while (!stopped()) {
    const began = performance.now();
    const rows = await run<Read>(
      `SELECT basesaveid, type, savetime, createtime, buildingdata, buildinghealthdata, xmin::text AS version
         FROM bym.save WHERE basesaveid > $1 AND ${YARDS} AND ${WITHOUT_CLOCK} ORDER BY basesaveid LIMIT ${Math.floor(batch)}`,
      [count.last]
    );
    if (rows.length === 0) break;
    for (const row of rows) {
      count.last = Number(row.basesaveid);
      const now = Date.now();
      let clock: StoredClock | null;
      try {
        clock = storedClockOf(row, now);
      } catch {
        count.failed++;
        continue;
      }
      if (!clock) {
        count.unsaved++;
        continue;
      }
      const written = await run(
        `UPDATE bym.save SET yardclock = $1::text::jsonb
          WHERE basesaveid = (SELECT basesaveid FROM bym.save
                               WHERE basesaveid = $2 AND xmin::text = $3 AND ${WITHOUT_CLOCK} FOR UPDATE SKIP LOCKED)
          RETURNING basesaveid`,
        [JSON.stringify(clock), row.basesaveid, row.version]
      );
      if (written.length > 0) count.filled++;
      else count.passed++;
    }
    onBatch?.(count);
    await sleep(Math.max(restMs, (performance.now() - began) * 9));
  }
  return count;
};

export interface ClockCheck {
  rows: number;
  /** With no clock stored yet, or one of another version. */
  without: number;
  /** Never saved: no clock is stored for them. */
  unsaved: number;
  same: number;
  /** Stored clocks that do not say what the row's old fields say: must be 0. */
  different: number;
  /** A few of the rows they were found on. */
  examples: number[];
}

/** Reads every yard, slowly, and holds its stored clock against its old fields. Writes nothing. */
export const checkClocks = async (run: RunSql, options: FillOptions = {}): Promise<ClockCheck> => {
  const { batch = 100, restMs = 100, stopped = () => false, sleep = Bun.sleep } = options;
  const check: ClockCheck = { rows: 0, without: 0, unsaved: 0, same: 0, different: 0, examples: [] };
  let last = 0;
  while (!stopped()) {
    const began = performance.now();
    const rows = await run<LegacyYard & { basesaveid: number | string; yardclock: StoredClock | null }>(
      `SELECT basesaveid, type, savetime, createtime, buildingdata, buildinghealthdata, yardclock
         FROM bym.save WHERE basesaveid > $1 AND ${YARDS} ORDER BY basesaveid LIMIT ${Math.floor(batch)}`,
      [last]
    );
    if (rows.length === 0) break;
    for (const row of rows) {
      last = Number(row.basesaveid);
      check.rows++;
      const { yardclock: stored } = row;
      if (stored?.v !== CLOCK_VERSION) {
        if (clockAnchor(row) === null) check.unsaved++;
        else check.without++;
        continue;
      }
      const again = storedClockOf(row, stored.w);
      if (Bun.deepEquals(again, stored)) check.same++;
      else {
        check.different++;
        if (check.examples.length < 20) check.examples.push(last);
      }
    }
    await sleep(Math.max(restMs, (performance.now() - began) * 9));
  }
  return check;
};
