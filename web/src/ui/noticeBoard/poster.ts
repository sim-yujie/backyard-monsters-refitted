import { showPortrait, type Portrait } from "@/game/portraits";
import { el } from "@/ui/dom";
import { gameIcon, type GameIconName } from "@/ui/gameIcon";
import { resourceIcon, type ResourceKey } from "@/ui/resourceIcon";
import type { BoardContext, PosterSpec } from "./contract";
import { artUrl } from "@/artUrl";

/**
 * The Notice Board's poster (look A, owner pick 14 Dec 2026): a sheet of
 * paper pinned to the cork, slightly tilted, with a red push pin (two on a
 * wide or big poster), a hand-lettered title and a red NEW rosette. The
 * same paper in both looks (owner, 17 Dec 2026: one interface); only a
 * poster's painted picture follows the Classic/Modern switch.
 *
 * {@link posterCard} is what the board pins; the rest are the small pieces a
 * tab builds its posters from, so every poster speaks the same language:
 * pictures and numbers before words (owner: "It's a game. Make it immersive").
 */

/** The small tilts the posters take in turn, so the board looks pinned by hand. */
export const POSTER_TILTS: readonly number[] = [-1.6, 1.2, -0.8, 1.8, -1.2];

/** A file under `public/noticeboard/`. */
export const boardArt = (file: string): string => artUrl(`${import.meta.env.BASE_URL}noticeboard/${file}`);

/** The NEW rosette. */
export const newRosette = (): HTMLElement => {
  const mark = el("span", "nb-new", "NEW");
  mark.setAttribute("aria-label", "New");
  return mark;
};

/**
 * One poster as the board pins it: the paper (or the painted frame), its pin
 * or pins, its tilt and, when `isNew`, the rosette, around `spec.build(ctx)`.
 *
 * @param index - Its place on the tab, which picks its tilt.
 */
export const posterCard = (spec: PosterSpec, ctx: BoardContext, index: number, isNew: boolean): HTMLElement => {
  const card = el("article", `nb-poster nb-poster--${spec.kind}${spec.painted ? " nb-poster--painted" : ""}`);
  card.setAttribute("aria-label", isNew ? `${spec.title}. New` : spec.title);
  card.style.setProperty("--nb-tilt", `${POSTER_TILTS[index % POSTER_TILTS.length]}deg`);
  card.dataset["poster"] = spec.id;
  card.append(el("span", "nb-pin nb-pin--l"), el("span", "nb-pin nb-pin--r"));
  let body: HTMLElement;
  try {
    body = spec.build(ctx);
  } catch (error) {
    // One poster that fails must not take the board down with it.
    console.error(`Notice Board: the "${spec.id}" poster failed to build:`, error);
    body = posterBody();
    body.append(posterHead(spec.title), el("p", "nb-poster__line", "This poster could not be drawn."));
  }
  card.append(body);
  if (isNew) card.append(newRosette());
  return card;
};

/** A poster's content box: a column that scrolls on its own if it must. */
export const posterBody = (extraClass = ""): HTMLElement => el("div", `nb-poster__body${extraClass ? ` ${extraClass}` : ""}`);

/** The poster's lettered title and its small line under it. */
export const posterHead = (title: string, sub?: string): HTMLElement => {
  const head = el("header", "nb-poster__head");
  head.append(el("h3", "nb-poster__title", title));
  if (sub) head.append(el("p", "nb-poster__sub", sub));
  return head;
};

/** A picture: a painted portrait (with its Flash fallback) or a plain URL. */
export const posterPicture = (src: Portrait | string, className: string): HTMLImageElement => {
  const image = el("img", className);
  image.alt = "";
  image.decoding = "async";
  image.draggable = false;
  if (typeof src === "string") image.src = src;
  else showPortrait(image, src);
  return image;
};

/** A painted game icon. */
export const posterIcon = (name: GameIconName, size: 16 | 24 | 32 = 24): HTMLImageElement =>
  gameIcon(name, { size, decorative: true, className: "nb-icon" });

/**
 * A resource with its amount: `lost` red with "−", `gain` green with "+"
 * (owner, 28 Oct 2026); the caller writes the sign.
 */
export const resourceChip = (key: ResourceKey, amount: string, tone: "" | "lost" | "gain" = ""): HTMLElement => {
  const chip = el("span", `nb-res${tone ? ` nb-res--${tone}` : ""}`);
  // The board's rewards are the main yard's: the surface's pictures in the Inferno too.
  chip.append(resourceIcon(key, { decorative: true, tooltip: false, realm: "surface" }), el("span", "nb-res__n", amount));
  return chip;
};

/** A poster's button: the game's own, `primary` orange or `ghost` outlined. */
export const posterButton = (
  label: string,
  onClick: (() => void) | null,
  kind: "primary" | "ghost" = "primary",
  extra?: HTMLElement,
): HTMLButtonElement => {
  const button = el("button", `btn btn--${kind} nb-btn`);
  button.type = "button";
  if (extra) button.append(extra);
  button.append(el("span", "nb-btn__word", label));
  if (onClick) button.addEventListener("click", onClick);
  return button;
};

/** A green progress bar. */
export const progressBar = (value: number, max: number): HTMLElement => {
  const track = el("span", "nb-bar");
  const fill = el("span", "nb-bar__fill");
  fill.style.width = `${max > 0 ? Math.round((Math.min(value, max) / max) * 100) : 0}%`;
  track.append(fill);
  return track;
};

/** A dark chip with the clock icon: "6d 4h". */
export const timeChip = (words: string): HTMLElement => {
  const chip = el("span", "nb-time");
  chip.append(posterIcon("time", 16), el("span", "", words));
  return chip;
};

/** A green tick in a circle. */
export const tick = (): HTMLElement => {
  const mark = el("span", "nb-tick", "✓");
  mark.setAttribute("aria-hidden", "true");
  return mark;
};

/** A short refusal line under a poster's button. */
export const refusalLine = (words: string): HTMLElement => {
  const line = el("p", "nb-poster__refusal", words);
  line.setAttribute("role", "alert");
  return line;
};
