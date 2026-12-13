/**
 * The smoothness guard's eye (patch 11.6, fix A): it counts frames only while the screen is in use
 * and says when they have stayed slow for long enough to act on.
 *
 * - **Only real use counts.** A frame is counted only when its scene says it is in use this frame
 *   (`active`: the player is panning or dragging, or the scene is plainly animating) and the guard
 *   says nothing stops it (the tab shown, no window over the game). A frame that is not counted
 *   also breaks the run: the next counted frame's time is measured from the frame before it, never
 *   across the gap.
 * - **Not while loading.** Nothing is counted for {@link SETTLE_MS} after the scene opens, nor for
 *   {@link RESUME_MS} after the tab comes back or a window closes (the first frames after either are
 *   the browser catching up, not the game's pace).
 * - **Slow means slow for a while, not one hitch.** The verdict looks at the last
 *   {@link JUDGE_MS} of counted time, gathered within {@link SPAN_MS} (short pans add up). It is
 *   slow only when BOTH the average rate is under {@link SLOW_FPS} AND the time went mostly
 *   ({@link SLOW_SHARE}) to frames longer than a {@link SLOW_FPS} frame, at least
 *   {@link SLOW_FRAMES_MIN} of them: one long loading frame lifts the average but is one frame, so a
 *   strong device is never lowered by a hitch. (Not the median frame: Map Room 2 draws only when
 *   something changed, so between its slow drawn frames it has many quick empty ones, and its median
 *   stayed at 17 ms while it panned at 1-6 fps.) A frame counts at most {@link FRAME_MAX_MS}.
 * - **One step, then wait.** After a verdict the watch starts again from nothing and counts
 *   nothing for {@link AFTER_STEP_MS}, so the next verdict is about the lowered look.
 */

/** Under this many frames a second is slow. */
export const SLOW_FPS = 20;
/** How much counted time a verdict needs (ms): "under 20 fps for 10 s". */
export const JUDGE_MS = 10_000;
/** Counted frames older than this (ms of the clock) are forgotten: the 10 s must be recent. */
export const SPAN_MS = 60_000;
/** Nothing is counted this long after the scene opens (ms): its loading. */
export const SETTLE_MS = 8_000;
/** Nothing is counted this long after the tab comes back or a window over the game closes (ms). */
export const RESUME_MS = 2_000;
/** Nothing is counted this long after a step (ms), before the watch judges the lowered look. */
export const AFTER_STEP_MS = 5_000;
/** The most one frame adds to the counted time (ms): a 30 s freeze is one bad frame, not three verdicts. */
export const FRAME_MAX_MS = 3_000;
/** The share of the judged time that must go to slow frames. */
export const SLOW_SHARE = 0.5;
/** The fewest slow frames a verdict needs: a hitch or two is not slowness. */
export const SLOW_FRAMES_MIN = 5;

const SLOW_FRAME_MS = 1000 / SLOW_FPS;

export interface FrameVerdict {
  /** The average frames a second over the judged time. */
  readonly fps: number;
  /** The share of the judged time spent in slow frames (0-1). */
  readonly slowShare: number;
  /** How much counted time was judged (ms). */
  readonly judgedMs: number;
}

interface Counted {
  readonly at: number;
  readonly ms: number;
}

export class FrameWatch {
  private frames: Counted[] = [];
  private total = 0;
  private last: number | null = null;
  private quietUntil = 0;

  /** The scene opened (or opened again) at `now`: counting starts after its loading. */
  start(now: number): void {
    this.reset(now, SETTLE_MS);
  }

  /** Nothing counts until `now + ms`, and the run starts again. */
  reset(now: number, ms: number): void {
    this.frames = [];
    this.total = 0;
    this.last = null;
    this.quietUntil = Math.max(this.quietUntil, now + ms);
  }

  /** The tab came back, or a window over the game closed: the next frames are the browser catching up. */
  resume(now: number): void {
    this.last = null;
    this.quietUntil = Math.max(this.quietUntil, now + RESUME_MS);
  }

  /** A frame that must not count (tab hidden, a window over the game): the run is broken here. */
  pause(): void {
    this.last = null;
  }

  /**
   * One frame at `now` (ms, `performance.now()`), counted when `active`. Returns the verdict when the
   * last {@link JUDGE_MS} of counted time were slow; the caller steps down and calls {@link stepped}.
   */
  frame(now: number, active: boolean): FrameVerdict | null {
    const before = this.last;
    this.last = now;
    if (!active) {
      this.last = null;
      return null;
    }
    if (before === null || now < this.quietUntil) return null;
    const ms = Math.min(FRAME_MAX_MS, Math.max(0, now - before));
    this.frames.push({ at: now, ms });
    this.total += ms;
    // Forget what is no longer recent, then keep only the last JUDGE_MS of counted time.
    while (this.frames.length > 0 && this.frames[0]!.at < now - SPAN_MS) this.total -= this.frames.shift()!.ms;
    while (this.frames.length > 1 && this.total - this.frames[0]!.ms >= JUDGE_MS) this.total -= this.frames.shift()!.ms;
    if (this.total < JUDGE_MS) return null;
    const fps = (this.frames.length * 1000) / this.total;
    // A smooth screen stops here.
    if (fps >= SLOW_FPS) return null;
    let slowMs = 0;
    let slowFrames = 0;
    for (const frame of this.frames) {
      if (frame.ms <= SLOW_FRAME_MS) continue;
      slowMs += frame.ms;
      slowFrames += 1;
    }
    const slowShare = slowMs / this.total;
    if (slowFrames < SLOW_FRAMES_MIN || slowShare < SLOW_SHARE) return null;
    return { fps, slowShare, judgedMs: this.total };
  }

  /** A step was taken at `now`: start again, after a pause for the lowered look to settle. */
  stepped(now: number): void {
    this.reset(now, AFTER_STEP_MS);
  }

  /** How much counted time is held now (ms), for the dev readout and tests. */
  get countedMs(): number {
    return this.total;
  }
}
