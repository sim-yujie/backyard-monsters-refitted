import { DECORATION_HEIGHT, DECORATION_WIDTH } from "./decorationArea";
import { isDecoration } from "./planner/placement";
import { footprintBox, type Rect } from "./YardGrid";
import type { Yard } from "./yardModel";

/** Grass past a decoration outside the plot, world px, so it can be scrolled clear of the HUD. */
const DECORATION_HEADROOM = 360;

/** Grass past the whole decoration area while the player may put one anywhere in it, world px. */
const ROAM_HEADROOM = 200;

/**
 * How far the camera may go over a yard, world px: its world, grown to hold
 * every decoration that stands outside the plot (owner, 31 Dec 2026), on the
 * player's own yard, a visit and an attack alike. `roam`: the whole
 * area a decoration may be put in, while one is in hand.
 *
 * The world itself (`yard.bounds`) stays as it is: the minimap, "zoom to fit"
 * and every world point are measured by it.
 */
export const cameraReach = (yard: Pick<Yard, "bounds" | "buildings" | "kind">, roam = false): Rect => {
  const { bounds } = yard;
  let [left, top, right, bottom] = [0, 0, bounds.width, bounds.height];
  if (yard.kind === "main") {
    const hold = (box: Rect, by: number): void => {
      left = Math.min(left, box.x - by);
      top = Math.min(top, box.y - by);
      right = Math.max(right, box.x + box.width + by);
      bottom = Math.max(bottom, box.y + box.height + by);
    };
    if (roam) {
      const half = (DECORATION_WIDTH + DECORATION_HEIGHT) / 2;
      hold({ x: bounds.originX - half, y: bounds.originY - half / 2, width: half * 2, height: half }, ROAM_HEADROOM);
    }
    const [halfW, halfH] = [bounds.yardWidth / 2, bounds.yardHeight / 2];
    for (const { type, x, y, footprint } of yard.buildings) {
      if (!isDecoration(type)) continue;
      const inside = x >= -halfW && y >= -halfH && x + footprint[0] <= halfW && y + footprint[1] <= halfH;
      if (!inside) hold(footprintBox(bounds, type, x, y), DECORATION_HEADROOM);
    }
  }
  return { x: left, y: top, width: right - left, height: bottom - top };
};
