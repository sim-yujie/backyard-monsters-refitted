/**
 * Repeat attack's cap (owner, desk cards repeat-cap1-3, 15-16 Dec 2026, beta 12):
 * at most {@link REPEAT_CAP} Repeat attacks in any {@link REPEAT_WINDOW_SECONDS}
 * (a rolling 23 hours; 24 until patch 12.6, owner 23 Dec 2026, so a player who
 * plays at the same time each day finds them all back). Each start counts from
 * the moment it started and comes back 23 hours later, one by one; there is no
 * daily reset. The server keeps the starts (`repeatCap.ts`) and refuses a
 * Repeat past the cap; the map counts the same starts down without asking.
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
