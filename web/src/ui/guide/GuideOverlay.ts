import { findTarget, type FoundTarget, type TargetRect } from "@/game/guide/targets";
import { BobBubble, type BobLine } from "./BobBubble";
import { GuideArrow, handBox, type ArrowSide } from "./GuideArrow";
import { Spotlight } from "./Spotlight";

/**
 * The Bob kit put together (issue #227, `docs/design/tutorial.md` §2.1, §7.1):
 * the bubble, the pointing hand and the blocker, on the overlay's `guide`
 * layer, following a named target as the screen and the camera move.
 *
 * The guided start and the tip runner each make one and call {@link show} per
 * step. While a step is up, the overlay re-finds its target on every frame
 * (`findTarget`): the hand and the hole follow it, and while it is missing
 * the hand hides and, when the step blocks, the whole screen is blocked but
 * the bubble. Nothing here knows what a step means.
 */

/** One step on screen. */
export interface GuideStep extends BobLine {
  /** The target name to point at (`targets.ts`); absent or null for none. */
  target?: string | null;
  /** Which side the hand comes from; chosen from the target's place when absent. */
  side?: ArrowSide;
  /**
   * Dim and block everything but the target and the bubble (Q16). Default:
   * true. The tips leave it off; placement leaves it off so the yard can pan.
   */
  block?: boolean;
  /** Called on the first frame the target is found, and again each time it comes back. */
  onTargetFound?: (rect: TargetRect) => void;
  /**
   * Starts the bubble at the bottom edge instead of its usual place: the
   * practice attack's drop on a short screen (a phone on its side), where the
   * middle of the screen is wanted for the camp and the box.
   */
  low?: boolean;
}

/** Whether two rectangles overlap. */
const overlaps = (a: TargetRect, b: DOMRect): boolean =>
  a.left < b.right && a.left + a.width > b.left && a.top < b.bottom && a.top + a.height > b.top;

/** Room left under a title row before the bubble starts, in px. */
const TITLE_GAP = 8;

/**
 * The lowest bottom edge of the title rows open in the top part of the
 * screen and under the bubble's width, so the bubble at the top can start
 * below them; null when there are none.
 */
export const clearOfTitleRows = (bubble: DOMRect, root: ParentNode = document): number | null => {
  let bottom: number | null = null;
  for (const row of root.querySelectorAll<HTMLElement>(".panel__titlebar")) {
    if (!row.isConnected || row.closest("[hidden]")) continue;
    const box = row.getBoundingClientRect();
    if (box.width === 0 || box.height === 0) continue;
    if (box.top > window.innerHeight * 0.4) continue;
    if (box.right <= bubble.left || box.left >= bubble.right) continue;
    bottom = Math.max(bottom ?? 0, box.bottom + TITLE_GAP);
  }
  return bottom;
};

/** What drives the per-frame follow; replaced in tests. */
export interface FrameClock {
  request(callback: () => void): number;
  cancel(handle: number): void;
  /** Milliseconds, for how long a target has been out of reach; `performance.now` when absent. */
  now?(): number;
}

const browserClock: FrameClock = {
  request: (callback) => requestAnimationFrame(callback),
  cancel: (handle) => cancelAnimationFrame(handle),
  now: () => performance.now(),
};

/**
 * How long a blocking step may wait for a target that is missing or wholly
 * off the screen before the blocker lifts, ms. A blocker with no hole and no
 * Skip (new accounts have none since 11 Dec 2026) is a dead end: on phones
 * the practice attack's Fill all sat in the closed sheet and its drop box
 * past the screen's edge, and players could tap nothing at all
 * (tutorial-mobile, 13 Dec 2026). Short waits (a menu opening) stay blocked.
 */
export const STRANDED_MS = 4000;

/**
 * Whether a window or anything else lies over a DOM target's middle, so a tap
 * there would not reach it (a Shop opened during the raid, over the Build
 * button). Bob's own bubble, hand and ring take no pointer there and do not
 * count. A canvas target, or one whose middle is off the screen, is never
 * covered.
 */
export const covered = (found: FoundTarget, root: Document = document): boolean => {
  if (!found.element || typeof root.elementFromPoint !== "function") return false;
  const hit = root.elementFromPoint(found.rect.left + found.rect.width / 2, found.rect.top + found.rect.height / 2);
  return hit !== null && !found.element.contains(hit) && !hit.contains(found.element);
};

/** Whether any of a rectangle shows inside a `width` x `height` screen. */
const onScreen = (rect: TargetRect, width: number, height: number): boolean =>
  rect.left + rect.width > 0 && rect.top + rect.height > 0 && rect.left < width && rect.top < height;

export class GuideOverlay {
  private readonly spotlight = new Spotlight();
  private readonly arrow = new GuideArrow();
  private readonly bubble = new BobBubble();
  private readonly clock: FrameClock;
  private step: GuideStep | null = null;
  private frame: number | null = null;
  private found = false;
  /** The bubble moved up for this step; it stays up until the next one, so it never flickers. */
  private alternate = false;
  /** When the step's target went out of reach, or null while it is in reach. */
  private missingSince: number | null = null;

  /**
   * @param layer - The overlay's `guide` layer (`overlay.ts`), above the modals.
   */
  constructor(layer: HTMLElement, clock: FrameClock = browserClock) {
    this.clock = clock;
    // Bottom to top: the blocker, the bubble, the hand (which never takes the pointer).
    this.spotlight.mount(layer);
    this.bubble.mount(layer);
    this.arrow.mount(layer);
  }

  /** The step on screen, or null. */
  get current(): GuideStep | null {
    return this.step;
  }

  /** Shows a step, replacing the last. */
  show(step: GuideStep): void {
    this.step = step;
    this.found = false;
    this.alternate = false;
    this.missingSince = null;
    this.bubble.setAlternate(false);
    this.bubble.setLow(step.low === true);
    this.alternate = step.low === true;
    this.bubble.show(step);
    this.follow();
    if (this.frame === null) this.loop();
  }

  /** Takes everything down; `show` brings it back. */
  hide(): void {
    this.step = null;
    this.stop();
    this.spotlight.hide();
    this.arrow.hide();
    this.bubble.hide();
  }

  destroy(): void {
    this.hide();
    this.spotlight.destroy();
    this.arrow.destroy();
    this.bubble.destroy();
  }

  /** One frame's work: find the target, and put the hand, the hole and the bubble round it. */
  follow(): void {
    const step = this.step;
    if (!step) return;
    const found = step.target ? findTarget(step.target) : null;
    const rect = found?.rect ?? null;

    const place = this.arrow.pointAt(rect, step.side);
    const now = this.clock.now?.() ?? performance.now();
    const reachable =
      found !== null && rect !== null && onScreen(rect, window.innerWidth, window.innerHeight) && !covered(found);
    if (!step.target || reachable) this.missingSince = null;
    else this.missingSince ??= now;
    const stranded = this.missingSince !== null && now - this.missingSince >= STRANDED_MS;
    if (step.block === false || stranded) this.spotlight.hide();
    else this.spotlight.show(rect);

    // The bubble moves up out of the way when it would sit on the target or
    // the hand: below the title row of a panel open at the top, so its "?"
    // and close stay in reach. When the top would cover them just as much (a
    // target as tall as the screen), it stays where it was.
    const covers = (box: DOMRect): boolean =>
      rect !== null && (overlaps(rect, box) || (place !== null && overlaps(handBox(place), box)));
    if (rect && !this.alternate && covers(this.bubble.element.getBoundingClientRect())) {
      const box = this.bubble.element.getBoundingClientRect();
      this.bubble.setAlternate(true, clearOfTitleRows(box));
      if (covers(this.bubble.element.getBoundingClientRect())) {
        // The top covers it too (a phone on its side): try the bottom edge.
        this.bubble.setAlternate(false);
        this.bubble.setLow(true);
        if (covers(this.bubble.element.getBoundingClientRect())) this.bubble.setLow(false);
        else this.alternate = true;
      } else this.alternate = true;
    }
    // Wherever it ends up, a bubble on the target lets the tap through to it.
    this.bubble.setThrough(rect !== null && overlaps(rect, this.bubble.element.getBoundingClientRect()));

    if (rect && !this.found) step.onTargetFound?.(rect);
    this.found = rect !== null;
  }

  private loop(): void {
    this.frame = this.clock.request(() => {
      this.frame = null;
      if (!this.step) return;
      this.follow();
      this.loop();
    });
  }

  private stop(): void {
    if (this.frame !== null) this.clock.cancel(this.frame);
    this.frame = null;
  }
}
