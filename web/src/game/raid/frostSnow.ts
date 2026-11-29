/**
 * A frost raid's snowfield (beta 10, owner 29 Nov 2026,
 * `docs/design/wild-raids.md` §12): whether the player's yard is snowed
 * over now. The raid scene turns it on as the fight opens (the snow sweeps
 * in there, `YardRenderer.setFrostSnow`), the yard after the fight opens on
 * it, and the aftermath turns it off once the reveal, the result and the
 * three choices are closed (the yard thaws).
 *
 * Kept here, out of every renderer, because the fight and the yard after it
 * are separate scenes, each with its own renderer: the yard must open
 * already snowed over, not snow over a second time.
 */

type Listener = (on: boolean) => void;

let on = false;
const listeners = new Set<Listener>();

/** Whether the yard is snowed over for a frost raid now. */
export const frostSnowOn = (): boolean => on;

/** Snows the yard over, or thaws it; listeners hear only a change. */
export const setFrostSnow = (next: boolean): void => {
  if (next === on) return;
  on = next;
  for (const listener of listeners) listener(next);
};

/** Calls `listener` on every change. Returns the unsubscribe. */
export const onFrostSnowChange = (listener: Listener): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/* ── The sweep's timing (neon's direction A, 29 Nov 2026) ─────────────── */

/** The yard stays as it was this long first, so the eye has it before the snow comes. */
export const SWEEP_HOLD_SECONDS = 0.25;
/** The snow front crosses the screen in this long. */
export const SWEEP_SECONDS = 2;
/** Low quality: the snow fades in over the yard instead, in this long. */
export const SWEEP_FADE_SECONDS = 1.6;
/** The longest the sweep waits for the snow's pictures before it goes anyway. */
export const SWEEP_WAIT_SECONDS = 2;
/** The thaw waits this long after the last pop-up closes. */
export const THAW_HOLD_SECONDS = 0.2;
/** And fades the snow away in this long. */
export const THAW_SECONDS = 1.4;

/**
 * easeInOutSine, 0 to 1: the sweep's front. Gentler in the middle than a
 * cubic, so the front is seen crossing the screen for most of its 2 s, not
 * dashing across the middle of them.
 */
export const easeInOutSine = (t: number): number => {
  const x = Math.max(0, Math.min(1, t));
  return -(Math.cos(Math.PI * x) - 1) / 2;
};

/** easeInOutCubic, 0 to 1. */
export const easeInOutCubic = (t: number): number => {
  const x = Math.max(0, Math.min(1, t));
  return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
};

/** easeOutQuad, 0 to 1. */
export const easeOutQuad = (t: number): number => {
  const x = Math.max(0, Math.min(1, t));
  return 1 - (1 - x) * (1 - x);
};

/**
 * The part of a rectangle on the far side of a diagonal front, as a polygon
 * (flat x, y pairs): the points with `x + y >= c`. The sweep's veil (the
 * yard as it was) is masked to it, so the snow shows behind the front as it
 * crosses from the top left to the bottom right. Empty when the front is
 * past the rectangle.
 */
export const beyondFront = (left: number, top: number, right: number, bottom: number, c: number): number[] => {
  const corners: [number, number][] = [
    [left, top],
    [right, top],
    [right, bottom],
    [left, bottom],
  ];
  const out: number[] = [];
  const inside = ([x, y]: [number, number]): boolean => x + y >= c;
  for (let i = 0; i < corners.length; i += 1) {
    const a = corners[i]!;
    const b = corners[(i + 1) % corners.length]!;
    const aIn = inside(a);
    const bIn = inside(b);
    if (aIn) out.push(a[0], a[1]);
    if (aIn !== bIn) {
      // Where the edge crosses x + y = c.
      const da = a[0] + a[1] - c;
      const db = b[0] + b[1] - c;
      const t = da / (da - db);
      out.push(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t);
    }
  }
  return out;
};
