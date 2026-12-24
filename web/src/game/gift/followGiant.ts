import type { Point } from "@/game/yard/YardGrid";

/**
 * Keeps the view on the Christmas present's giant while it lives (beta 13):
 * it comes out far east of the yard and dies at its edge, further apart than
 * a phone's screen is wide. The player's first drag, wheel or key takes the
 * view back for good, and it rests where the giant burst.
 */
export interface GiantFollow {
  /** The giant's place now, world px; null before it lands and once it is dead. */
  readonly at: () => Point | null;
  readonly centreOn: (point: Point) => void;
  /** Where the player takes the view. */
  readonly canvas: EventTarget;
  readonly frame?: (run: () => void) => number;
  readonly cancel?: (id: number) => void;
}

/** The share of the way to the giant the view goes each frame. */
const EASE = 0.06;

/** Starts following from `from`; the answer stops it. */
export const followGiant = (deps: GiantFollow, from: Point): (() => void) => {
  const frame = deps.frame ?? ((run) => requestAnimationFrame(run));
  const cancel = deps.cancel ?? ((id) => cancelAnimationFrame(id));
  let view = from;
  let seen = false;
  let id = 0;
  const stop = (): void => {
    cancel(id);
    deps.canvas.removeEventListener("pointerdown", stop);
    deps.canvas.removeEventListener("wheel", stop);
    globalThis.removeEventListener?.("keydown", stop);
  };
  const step = (): void => {
    const at = deps.at();
    if (at) {
      seen = true;
      view = { x: view.x + (at.x - view.x) * EASE, y: view.y + (at.y - view.y) * EASE };
      deps.centreOn(view);
    } else if (seen) {
      stop();
      return;
    }
    id = frame(step);
  };
  deps.canvas.addEventListener("pointerdown", stop);
  deps.canvas.addEventListener("wheel", stop, { passive: true });
  globalThis.addEventListener?.("keydown", stop);
  id = frame(step);
  return stop;
};
