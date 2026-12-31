/**
 * Where a decoration may stand: on the main yard anywhere in the Flash
 * planner's larger area, 3240 x 2600 centred as the plot is
 * (`MAX_YARD_DIMENSIONS`, `client/scripts/com/monsters/baseplanner/PlannerDesignView.as:104`),
 * past the plot's line too (owner, 31 Dec 2026; replaces the 2026-09-29
 * decision, #128, that held decorations to the plot). Everything else, and
 * everything on an outpost or an Inferno yard, stays inside the plot.
 *
 * Mirrors `server/src/services/yardplanner/decorationArea.ts`, which decides;
 * `decorationArea.test.ts` holds the two together.
 */

/** The whole area, yard units, centred on the plot's middle. */
export const DECORATION_WIDTH = 3240;
export const DECORATION_HEIGHT = 2600;

/** A rectangle in yard units. */
interface Ground {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/**
 * Ground outside the plot that something else stands on by design, whether it
 * is there today or not: a decoration there would be under it later. A
 * decoration wholly inside the plot is not held to these.
 */
export const KEPT_FREE: readonly Ground[] = [
  // Moloch's cave (`game/inferno/cave.ts` CAVE_SPOT, CAVE_FOOTPRINT).
  { x: -1200, y: -150, w: 190, h: 160 },
  // The Frozen Rift, round its foot (`game/wasteland/riftSpot.ts` RIFT_SPOT).
  { x: -190, y: -1300, w: 240, h: 220 },
  // The Trojan Horse (`server/src/services/raids/trojanHorse.ts` TROJAN_HORSE_SPOT).
  { x: -70, y: -800, w: 140, h: 140 },
];

/** Whether a footprint lies wholly inside the larger area. */
export const inDecorationArea = (x: number, y: number, width: number, height: number): boolean =>
  x >= -DECORATION_WIDTH / 2 &&
  x + width <= DECORATION_WIDTH / 2 &&
  y >= -DECORATION_HEIGHT / 2 &&
  y + height <= DECORATION_HEIGHT / 2;

/** Whether a footprint touches ground that has to stay free. */
export const onKeptGround = (x: number, y: number, width: number, height: number): boolean =>
  KEPT_FREE.some((spot) => x < spot.x + spot.w && spot.x < x + width && y < spot.y + spot.h && spot.y < y + height);
