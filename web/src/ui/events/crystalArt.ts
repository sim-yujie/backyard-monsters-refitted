import { artUrl } from "@/artUrl";
import {
  CRYSTAL_GEM_FRAMES,
  CRYSTAL_ICON,
  CRYSTAL_MIST_FRAMES,
  crystalAt2x,
  crystalShade,
} from "@/game/events/crystals";
import { quality } from "@/game/quality";
import "@/ui/styles/crystal-art.css";

/**
 * The champion crystal as the windows draw it (owner's pick B "smoky glass",
 * 30 Nov 2026): a cushion-cut gem of smoked glass full of rainbow mist that it
 * breathes out.
 *
 * The moving crystal is light on a phone: three painted moments of the gem
 * and three of the mist leaving it, stacked, and only their opacity and the
 * mist's size change (`crystal-art.css`), so nothing is redrawn while it
 * moves. It stands still, as the one still picture, when the graphics Quality
 * is Low, when the device asks for less motion, and wherever a caller asks
 * for it still (the small icons in buttons).
 *
 * Every picture has a 128 px copy and a 256 px one: a sharp screen fetches the
 * 256 px one (`srcset`), and on Low only the 128 px one is asked for.
 */

const BASE = import.meta.env.BASE_URL;

/** The address of one of the page's own pictures (`/events/...`), through {@link artUrl}. */
const address = (path: string): string => artUrl(`${BASE}${path.replace(/^\//, "")}`);

/** Whether the device asks for less motion. */
const reducedMotion = (): boolean =>
  typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Whether the crystal stands still here: Low graphics Quality, or the device asks for less motion. */
export const crystalStill = (): boolean => quality() === "low" || reducedMotion();

/** One crystal picture as an `<img>`: its 128 px copy, and its 256 px copy for sharp screens unless on Low. */
export const crystalImage = (path: string, className = ""): HTMLImageElement => {
  const image = document.createElement("img");
  if (className) image.className = className;
  image.src = address(path);
  if (quality() !== "low") image.srcset = `${address(path)} 1x, ${address(crystalAt2x(path))} 2x`;
  image.alt = "";
  image.decoding = "async";
  image.draggable = false;
  return image;
};

export interface CrystalArtOptions {
  /** Stand still (the one still picture) whatever the settings; it moves by default unless {@link crystalStill}. */
  readonly still?: boolean;
}

/**
 * The crystal, sized by `className` (width and height): moving, or the still
 * picture (see the file's note). The one function for any window that shows
 * a crystal bigger than a button's icon.
 */
export const crystalArt = (className = "", options: CrystalArtOptions = {}): HTMLElement => {
  const still = options.still ?? crystalStill();
  const box = document.createElement("span");
  box.className = `crystal-art${still ? " crystal-art--still" : ""}${className ? ` ${className}` : ""}`;
  box.setAttribute("aria-hidden", "true");
  if (still) {
    box.append(crystalImage(CRYSTAL_ICON, "crystal-art__still"));
    return box;
  }
  const mists = document.createElement("span");
  mists.className = "crystal-art__mists";
  CRYSTAL_MIST_FRAMES.forEach((path, index) => mists.append(crystalImage(path, `crystal-art__mist crystal-art__mist--${index + 1}`)));
  box.append(mists);
  CRYSTAL_GEM_FRAMES.forEach((path, index) => box.append(crystalImage(path, `crystal-art__gem crystal-art__gem--${index + 1}`)));
  return box;
};

/** The crystal once given to champion type `t`: its mist in his colour (null for a champion without one). */
export const crystalShadeImage = (t: number, className = ""): HTMLImageElement | null => {
  const shade = crystalShade(t);
  return shade ? crystalImage(shade.picture, className) : null;
};
