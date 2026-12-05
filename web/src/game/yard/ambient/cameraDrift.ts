/**
 * Yard view's slow camera drift, like a screensaver: a long, never-quite-
 * repeating loop over the plot (two slow waves, about 3 and 4.6 minutes a
 * lap), the camera easing toward it. The player can still pan and zoom; the
 * drift lets go while they do and takes up again {@link DRIFT_RESUME_SECONDS}
 * after, from wherever they left the camera.
 */

/** Seconds after the player's last pan or zoom before the drift takes the camera again. */
export const DRIFT_RESUME_SECONDS = 8;
/** How far from the plot's middle the loop goes, as a share of the plot's half-size. */
const REACH = 0.55;

export interface DriftArea {
  /** The plot's middle and half its size, world px. */
  readonly centreX: number;
  readonly centreY: number;
  readonly halfWidth: number;
  readonly halfHeight: number;
}

/** Where the loop is `seconds` in. */
export const driftPoint = (seconds: number, area: DriftArea): { x: number; y: number } => ({
  x: area.centreX + Math.sin((seconds * 2 * Math.PI) / 180) * area.halfWidth * REACH,
  y: area.centreY + Math.sin((seconds * 2 * Math.PI) / 275 + 1.1) * area.halfHeight * REACH,
});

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
