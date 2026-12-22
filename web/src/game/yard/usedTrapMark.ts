import { artUrl } from "@/artUrl";
import type { ResolvedImage } from "./buildingArt";

/**
 * The small mark on a used trap, over its sprung picture: the painted "arm the
 * trap" icon (a spiked mine in a yellow reload arrow, `rearm2`), so a used
 * trap is told from an armed one at a glance in both looks. The sprung picture
 * alone is a dark hole (Booby Trap) or closed jaws (Heavy Trap), too close to
 * the ready one at a phone's zoom.
 */

/** The picture's own size, px: twice what it is drawn at, for sharp screens. */
const SOURCE = 64;
/** Its size on the yard, world px, and the least it may look on screen, CSS px. */
const WORLD = 18;
const MIN_SCREEN = 22;
/** The most it grows past its yard size as the camera zooms out. */
const MAX_GROW = 1.8;

export const usedMarkImage = (): ResolvedImage => ({
  url: artUrl(`${import.meta.env.BASE_URL}ui/icons/rearm2-${SOURCE}.webp`),
  x: 0,
  y: 0,
  frame: null,
});

/** How far over the trap's middle the mark's foot stands, world px: the sprung picture shows under it. */
export const USED_MARK_LIFT = 5;

/** The mark's sprite scale at a camera zoom; {@link usedMarkSize} is its side, world px. */
export const usedMarkScale = (zoom: number): number =>
  (WORLD / SOURCE) * Math.min(MAX_GROW, Math.max(1, MIN_SCREEN / (WORLD * Math.max(zoom, 0.05))));

export const usedMarkSize = (scale: number): number => SOURCE * scale;
