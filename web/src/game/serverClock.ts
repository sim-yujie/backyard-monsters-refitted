/**
 * How far the server's clock is ahead of the device's, from each answer's
 * `currenttime`. An answer is always a little old when it arrives, and the
 * server cuts its seconds off, so every reading is too small: the largest one
 * is the nearest. Going back to a smaller one after a slow answer took back a
 * tick of outpost income already shown (report 129).
 */

/** A reading this much smaller (seconds) is no slow answer: the device's clock was put forward. */
const CLOCK_MOVED = 30;

/** The offset to go on with: `fresh`, or the one `kept` when that is nearer. Null: no answer yet. */
export const nearerOffset = (kept: number | null, fresh: number): number =>
  kept !== null && fresh < kept && kept - fresh < CLOCK_MOVED ? kept : fresh;
