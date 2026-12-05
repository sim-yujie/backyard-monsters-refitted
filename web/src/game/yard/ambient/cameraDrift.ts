/**
 * Daydream's slow camera drift, like a screensaver: a long, never-quite-
 * repeating loop (two slow waves, about 3 and 4.6 minutes a lap), the camera
 * easing toward it. The player can still pan and zoom; the drift lets go
 * while they do and takes up again {@link DRIFT_RESUME_SECONDS} after, from
 * wherever they left the camera.
 *
 * The view stays on the yard the whole time (lead, 6 Dec 2026: after two
 * minutes the first drift showed mostly empty grass). {@link driftArea} gives
 * the room the view's centre may roam:
 *
 * - the yard's buildings without their stragglers: the middle
 *   {@link CORE_SHARE} of them along each axis, so one lone building far
 *   out does not stretch the loop over empty grass;
 * - shrunk by the view's own size, so at least {@link KEEP_SHARE} of the
 *   view's width and of its height lies over that core at every moment
 *   (zoomed out or on a narrow phone the room shrinks to the middle);
 * - and the loop keeps to a diamond in that room, as a yard seen at an angle
 *   is a diamond on screen: the room's corners are grass.
 */

/** Seconds after the player's last pan or zoom before the drift takes the camera again. */
export const DRIFT_RESUME_SECONDS = 8;
/** The share of the buildings, along each axis, that makes the yard's core (the rest are stragglers). */
export const CORE_SHARE = 0.8;
/** The least share of the view's width and of its height kept over the yard's core. */
export const KEEP_SHARE = 0.85;

/** The room the view's centre may roam: its middle and half its size, world px (0 = held at the middle). */
export interface DriftArea {
  readonly centreX: number;
  readonly centreY: number;
  readonly halfWidth: number;
  readonly halfHeight: number;
}

/** The `share` quantile of sorted numbers, linear between neighbours. */
const quantile = (sorted: readonly number[], share: number): number => {
  const at = (sorted.length - 1) * share;
  const low = Math.floor(at);
  const high = Math.ceil(at);
  return sorted[low]! + (sorted[high]! - sorted[low]!) * (at - low);
};

/** The middle `CORE_SHARE` of the values: their low and high ends. */
const core = (values: readonly number[]): { low: number; high: number } => {
  const sorted = [...values].sort((a, b) => a - b);
  const cut = (1 - CORE_SHARE) / 2;
  return { low: quantile(sorted, cut), high: quantile(sorted, 1 - cut) };
};

/**
 * The room for the view's centre: the core of the buildings (`spots`, world
 * px), shrunk so a view `view` half-sizes big keeps {@link KEEP_SHARE} of
 * its width and height over it.
 */
export const driftArea = (
  spots: readonly { x: number; y: number }[],
  view: { halfWidth: number; halfHeight: number },
): DriftArea => {
  if (spots.length === 0) return { centreX: 0, centreY: 0, halfWidth: 0, halfHeight: 0 };
  const x = core(spots.map((spot) => spot.x));
  const y = core(spots.map((spot) => spot.y));
  // A view centred `d` from the core's middle covers the core over
  // (core half + view half - d) of its 2 x view half: d <= core half - (2k - 1) x view half.
  const shrink = 2 * KEEP_SHARE - 1;
  return {
    centreX: (x.low + x.high) / 2,
    centreY: (y.low + y.high) / 2,
    halfWidth: Math.max(0, (x.high - x.low) / 2 - shrink * view.halfWidth),
    halfHeight: Math.max(0, (y.high - y.low) / 2 - shrink * view.halfHeight),
  };
};

/** Where the loop is `seconds` in: inside the area's diamond. */
export const driftPoint = (seconds: number, area: DriftArea): { x: number; y: number } => {
  let u = Math.sin((seconds * 2 * Math.PI) / 180);
  let v = Math.sin((seconds * 2 * Math.PI) / 275 + 1.1);
  // Into the diamond |u| + |v| <= 1 (the camera's spring rounds the squeeze off).
  const reach = Math.abs(u) + Math.abs(v);
  if (reach > 1) {
    u /= reach;
    v /= reach;
  }
  return { x: area.centreX + u * area.halfWidth, y: area.centreY + v * area.halfHeight };
};

/**
 * One frame's camera centre: `from` moved toward the loop's point by a
 * gentle spring (about 6 s to close most of a gap), so taking the camera
 * back after a pan glides rather than jumps.
 */
export const driftStep = (
  from: { x: number; y: number },
  seconds: number,
  step: number,
  area: DriftArea,
): { x: number; y: number } => {
  const target = driftPoint(seconds, area);
  const k = 1 - Math.exp(-Math.max(0, step) / 6);
  return { x: from.x + (target.x - from.x) * k, y: from.y + (target.y - from.y) * k };
};
