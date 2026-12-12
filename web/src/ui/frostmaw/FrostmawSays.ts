import { classicLook } from "@/game/classicLook";
import { frostmawPicture } from "@/game/raid/frostRaid";
import type { FrostmawSaying } from "@/game/raid/frostmawVoice";
import "@/ui/styles/frostmaw-says.css";

/**
 * Frostmaw's speaker box (owner, 12 Dec 2026: "he never talks to players"):
 * his bust beside a speech bubble with his name and one or two short lines,
 * the shape of Bob's bubble (`ui/guide/BobBubble.ts`) in the Frost Shaman's
 * cold colours. Before the reveal (the chain's steps 1 to 4) the bust is his
 * black silhouette with two lit eyes and the name "???", as the raid alert
 * shows him.
 *
 * It is no window: it covers nothing the player needs, takes no tap but its
 * own, and goes by itself after a few seconds (or on a tap). Bottom left,
 * above the dock, on the yard; in the Frozen Wasteland's map room the bubble
 * alone, its tail on his face in the dock (`WastelandRoomHud`).
 * Other pop-ups wait while it talks (`frostmawTalking`, `announcements.ts`
 * `screenTaken`), and it waits for them (its callers).
 */

/** Where the box stands: over the yard's dock, or over the map room's. */
export type SaysPlace = "yard" | "room";

/** How long the box stays, ms: long enough to read its words twice, at least 7 s. */
export const sayingMs = (lines: readonly string[]): number =>
  Math.max(7000, 3500 + 70 * lines.join(" ").length);

/**
 * Each painting's crop for his bust and his eyes (shares of the bust's
 * square), measured on `public/tribes/frostmaw-{modern,classic}.webp`: a
 * 250 px square round his head and shoulders.
 */
const CROP = {
  modern: { width: 385 / 250, left: -74 / 250, top: -10 / 250, eyes: [{ x: 0.436, y: 0.472 }, { x: 0.564, y: 0.452 }] },
  classic: { width: 371 / 250, left: -68 / 250, top: -10 / 250, eyes: [{ x: 0.44, y: 0.472 }, { x: 0.564, y: 0.456 }] },
} as const;

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

/**
 * His head and shoulders in a square (the box's bust, the map room's dock
 * button): his face, or, `hidden`, his black silhouette with two lit eyes.
 */
export const frostmawFace = (hidden: boolean, classic = classicLook()): HTMLElement => {
  const crop = CROP[classic ? "classic" : "modern"];
  const face = el("span", `frostmaw-face${hidden ? " frostmaw-face--hidden" : ""}`);
  const picture = el("img", "frostmaw-face__picture");
  picture.src = frostmawPicture(classic);
  picture.alt = "";
  picture.decoding = "async";
  picture.draggable = false;
  picture.style.width = `${(crop.width * 100).toFixed(2)}%`;
  picture.style.left = `${(crop.left * 100).toFixed(2)}%`;
  picture.style.top = `${(crop.top * 100).toFixed(2)}%`;
  face.append(picture);
  if (hidden) {
    for (const eye of crop.eyes) {
      const glint = el("span", "frostmaw-face__eye");
      glint.style.left = `${(eye.x * 100).toFixed(2)}%`;
      glint.style.top = `${(eye.y * 100).toFixed(2)}%`;
      glint.setAttribute("aria-hidden", "true");
      face.append(glint);
    }
  }
  return face;
};

/** Whether Frostmaw is talking on screen: other pop-ups wait for him. */
export const frostmawTalking = (): boolean =>
  [...document.querySelectorAll<HTMLElement>(".frostmaw-says")].some((box) => !box.hidden && box.isConnected);

export class FrostmawSays {
  readonly element: HTMLElement;
  private readonly bust: HTMLElement;
  private readonly name: HTMLElement;
  private readonly words: HTMLElement;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private last: FrostmawSaying | null = null;

  constructor(
    host: HTMLElement,
    place: SaysPlace,
    private readonly onHide: () => void = () => {},
  ) {
    this.element = el("section", `frostmaw-says frostmaw-says--${place}`);
    this.element.setAttribute("role", "status");
    this.element.setAttribute("aria-live", "polite");
    this.element.hidden = true;
    this.bust = el("span", "frostmaw-says__bust");
    const speech = el("div", "frostmaw-says__speech");
    this.name = el("p", "frostmaw-says__name");
    this.words = el("div", "frostmaw-says__words");
    const close = el("button", "frostmaw-says__close");
    close.type = "button";
    close.setAttribute("aria-label", "Close Frostmaw's words");
    close.textContent = "×";
    close.addEventListener("click", (event) => {
      event.stopPropagation();
      this.hide();
    });
    speech.append(this.name, this.words, close);
    // A tap on the words is read as "got it", as a tap on Bob's bubble is.
    speech.addEventListener("click", () => this.hide());
    this.element.append(this.bust, speech);
    host.append(this.element);
  }

  /** What he said last, for the map room's button to say again. */
  get said(): FrostmawSaying | null {
    return this.last;
  }

  get shown(): boolean {
    return !this.element.hidden;
  }

  /** Says `saying` now, over whatever he was saying; it goes by itself after `ms` (default {@link sayingMs}). */
  say(saying: FrostmawSaying, ms = sayingMs(saying.lines)): void {
    this.last = saying;
    this.element.classList.toggle("frostmaw-says--hidden", saying.hidden);
    this.element.setAttribute("aria-label", saying.speaker);
    this.bust.replaceChildren(frostmawFace(saying.hidden));
    this.name.textContent = saying.speaker;
    this.words.replaceChildren(...saying.lines.map((line) => el("p", "frostmaw-says__line", line)));
    this.element.hidden = false;
    // Played again from the start on each new saying.
    this.element.classList.remove("frostmaw-says--in");
    void this.element.offsetWidth;
    this.element.classList.add("frostmaw-says--in");
    if (this.timer) clearTimeout(this.timer);
    this.timer = ms > 0 ? setTimeout(() => this.hide(), ms) : null;
  }

  hide(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.element.hidden) return;
    this.element.hidden = true;
    this.onHide();
  }

  destroy(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.element.remove();
  }
}
