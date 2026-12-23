import type { EntityManager } from "@mikro-orm/postgresql";

/**
 * Repeat attack's cap (owner, desk cards repeat-cap1-3, 15-16 Dec 2026, beta 12):
 * at most {@link REPEAT_CAP} Repeat attacks in any {@link REPEAT_WINDOW_SECONDS}
 * (a rolling 23 hours; 24 until patch 12.6, owner 23 Dec 2026, so a player who
 * plays at the same time each day finds them all back). Each start counts from the moment it started and
 * comes back 23 hours later, one by one; there is no daily reset.
 *
 * A Repeat counts when it STARTS: once its attack is committed (the fee
 * burned, the camp under attack), win or lose. A refused Repeat, and one that
 * started but could never land (its fee given back), does not count. Attacks
 * played by hand never count and are never capped.
 *
 * The starts live in `bym.repeat_start` (migration
 * `20261230_CreateRepeatStart`), one row per start, so the cap survives a
 * restart. A player's rows older than the window are deleted as their next
 * start is written, so each player keeps at most about {@link REPEAT_CAP} rows.
 */

/** Repeat attacks a player may start in any rolling {@link REPEAT_WINDOW_SECONDS}. */
export const REPEAT_CAP = 100;
/** The rolling window: a start comes back this long after it was made. */
export const REPEAT_WINDOW_SECONDS = 23 * 60 * 60;

/** Where a player's Repeat attacks stand, as the plan answer and a refusal carry it. */
export interface RepeatAllowance {
  /** Repeat attacks the player may still start now, 0 to {@link REPEAT_CAP}. */
  readonly left: number;
  /** The cap, so the window never hard-codes it. */
  readonly cap: number;
  /**
   * Unix seconds when the oldest start in the window comes back (one more
   * left), or null when none is used.
   */
  readonly nextBackAt: number | null;
}

/**
 * The allowance from the starts' times (unix seconds, any order). A start
 * counts while it is younger than the window: one made exactly
 * {@link REPEAT_WINDOW_SECONDS} ago is back.
 */
export const allowanceOf = (starts: readonly number[], now: number): RepeatAllowance => {
  const counted = starts.filter((at) => at > now - REPEAT_WINDOW_SECONDS);
  const oldest = counted.length > 0 ? Math.min(...counted) : null;
  return {
    left: Math.max(0, REPEAT_CAP - counted.length),
    cap: REPEAT_CAP,
    nextBackAt: oldest === null ? null : oldest + REPEAT_WINDOW_SECONDS,
  };
};

/** The player's starts still inside the window at `now` (unix seconds), oldest first. */
export const repeatStartsInWindow = async (em: EntityManager, userid: number, now: number): Promise<number[]> => {
  const rows = await em.execute<{ at: string | number }[]>(
    `SELECT floor(extract(epoch FROM started_at))::bigint AS at
       FROM bym.repeat_start
      WHERE userid = ? AND started_at > to_timestamp(?)
      ORDER BY started_at`,
    [userid, now - REPEAT_WINDOW_SECONDS],
  );
  return rows.map((row) => Number(row.at));
};

/** The player's allowance now. */
export const repeatAllowanceFor = async (em: EntityManager, userid: number, now: number): Promise<RepeatAllowance> =>
  allowanceOf(await repeatStartsInWindow(em, userid, now), now);

/**
 * Writes one start at `now` and drops the player's starts that have left the
 * window. Returns the row's id, for {@link forgetRepeatStart}.
 */
export const recordRepeatStart = async (em: EntityManager, userid: number, now: number): Promise<number> => {
  await em.execute(`DELETE FROM bym.repeat_start WHERE userid = ? AND started_at <= to_timestamp(?)`, [
    userid,
    now - REPEAT_WINDOW_SECONDS,
  ]);
  const [row] = await em.execute<{ id: string | number }[]>(
    `INSERT INTO bym.repeat_start (userid, started_at) VALUES (?, to_timestamp(?)) RETURNING id`,
    [userid, now],
  );
  return Number(row?.id);
};

/** Takes back a start whose attack never began or never landed: it does not count. */
export const forgetRepeatStart = async (em: EntityManager, id: number): Promise<void> => {
  await em.execute(`DELETE FROM bym.repeat_start WHERE id = ?`, [id]);
};
