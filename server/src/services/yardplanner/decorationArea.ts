import type { YardKind } from "../../game-data/buildingCosts.js";
import { footprintOf } from "../../game-data/buildingFootprints.js";
import { overlaps, withinBounds, type FootprintRect } from "./layoutGeometry.js";

/**
 * Where a decoration may stand: on the main yard anywhere in the Flash
 * planner's larger area, 3240 x 2600 centred as the plot is
 * (`MAX_YARD_DIMENSIONS`, `client/scripts/com/monsters/baseplanner/PlannerDesignView.as:104`),
 * past the plot's line too (owner, 31 Dec 2026; replaces the 2026-09-29
 * decision, #128, that held decorations to the plot). Everything else, and
 * everything on an outpost or an Inferno yard, stays inside the plot.
 *
 * Mirrored by `web/src/game/yard/decorationArea.ts`; `decorationArea.test.ts`
 * there reads this file and holds the two together.
 */

/** The whole area, yard units, centred on the plot's middle. */
export const DECORATION_WIDTH = 3240;
export const DECORATION_HEIGHT = 2600;

/**
 * Ground outside the plot that something else stands on by design, whether it
 * is there today or not: a decoration there would be under it later. A
 * decoration wholly inside the plot is not held to these.
 */
export const KEPT_FREE: readonly FootprintRect[] = [
  // Moloch's cave (`web/src/game/inferno/cave.ts` CAVE_SPOT, CAVE_FOOTPRINT).
  { x: -1200, y: -150, w: 190, h: 160 },
  // The Frozen Rift, round its foot (`web/src/game/wasteland/riftSpot.ts` RIFT_SPOT).
  { x: -190, y: -1300, w: 240, h: 220 },
  // The Trojan Horse (`services/raids/trojanHorse.ts` TROJAN_HORSE_SPOT).
  { x: -70, y: -800, w: 140, h: 140 },
];

/** Why a footprint may not stand where it is, apart from what else stands there. */
export type AreaProblem = "outOfBounds" | "keptFree";

/** Whether `rect` lies wholly inside the larger decoration area. */
const withinDecorationArea = (rect: FootprintRect): boolean =>
  rect.x >= -DECORATION_WIDTH / 2 &&
  rect.x + rect.w <= DECORATION_WIDTH / 2 &&
  rect.y >= -DECORATION_HEIGHT / 2 &&
  rect.y + rect.h <= DECORATION_HEIGHT / 2;

/**
 * The bounds rule for a building of `type` with footprint `rect` in a yard of
 * `kind`: inside the plot, or, for a decoration on the main yard, in the
 * larger area and off the {@link KEPT_FREE} ground. Null when it may stand there.
 */
export const areaProblem = (
  type: number,
  rect: FootprintRect,
  expansion: number,
  kind: YardKind
): AreaProblem | null => {
  if (withinBounds(rect, expansion)) return null;
  if (kind !== "main" || !footprintOf(type).decoration || !withinDecorationArea(rect)) return "outOfBounds";
  return KEPT_FREE.some((spot) => overlaps(rect, spot)) ? "keptFree" : null;
};
