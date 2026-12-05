import { enterYardView, onYardViewAvailable, yardViewAvailable } from "@/game/yard/ambient/yardView";
import { dockButton } from "./YardDock";
import "./daydream-button.css";

/**
 * Daydream's round button (owner, 5 Dec 2026): a bubble in the More fan
 * (`BubbleMenu`, `data-dock="daydream"`) that leaves the own Modern main yard
 * on screen, offline and alive, with no buttons (`game/yard/ambient/yardView.ts`;
 * the code keeps the mode's first name, Yard view). It shows only while
 * Daydream can open ({@link yardViewAvailable}): the own Modern main yard is
 * up, not the planner or a compare. With the bubble menu off it stands with
 * the other round buttons: the bottom row on a computer, the phone's Menu.
 *
 * Its picture is painted (Codex, `art-samples/daydream-icon`); three takes
 * are shipped and {@link DAYDREAM_TAKE} picks one.
 */

/**
 * The three painted takes (Codex, 5 Dec 2026): a golden crescent moon on a
 * cloud with two stars, a green monster daydreaming on a cloud with a star in
 * its thought bubble, a tree at dusk in a round evening sky with fireflies.
 */
export const DAYDREAM_TAKES = ["moon", "dreamer", "dusk"] as const;
export type DaydreamTake = (typeof DAYDREAM_TAKES)[number];

/** The take on the button. Swap the picture here. */
export const DAYDREAM_TAKE: DaydreamTake = "moon";

/** Each take's files, square WebP: 1x, 2x and 3x of the dock picture's 45 px. */
export const DAYDREAM_SIDES = [48, 96, 144] as const;

export const daydreamArtUrl = (take: DaydreamTake, side: (typeof DAYDREAM_SIDES)[number]): string =>
  `${import.meta.env.BASE_URL}ui/daydream/daydream-${take}-${side}.webp`;

export const DAYDREAM_TEXT = {
  label: "Daydream",
  title: "Daydream: your yard alive on screen, offline, with no buttons",
} as const;

const picture = (take: DaydreamTake): HTMLImageElement => {
  const image = document.createElement("img");
  image.className = "yard-dock__picture daydream-button__art";
  image.alt = "";
  image.decoding = "async";
  image.draggable = false;
  image.src = daydreamArtUrl(take, 96);
  image.srcset = DAYDREAM_SIDES.map((side) => `${daydreamArtUrl(take, side)} ${side}w`).join(", ");
  image.sizes = "45px";
  return image;
};

export class DaydreamButton {
  readonly element: HTMLButtonElement;
  private readonly stop: () => void;

  constructor(take: DaydreamTake = DAYDREAM_TAKE, enter: () => unknown = enterYardView) {
    const { element } = dockButton("daydream", DAYDREAM_TEXT.label, picture(take), () => void enter());
    this.element = element;
    element.title = DAYDREAM_TEXT.title;
    element.hidden = !yardViewAvailable();
    this.stop = onYardViewAvailable((available) => (element.hidden = !available));
  }

  destroy(): void {
    this.stop();
    this.element.remove();
  }
}
