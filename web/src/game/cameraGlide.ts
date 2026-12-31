import type { Camera } from "./Camera";
import type { Point } from "./yard/YardGrid";

/** How long a glide takes, seconds. */
const GLIDE_SECONDS = 0.28;

/**
 * A short slide of the camera to a spot, one step per frame. The player's own
 * hand wins: a drag, a pinch, a zoom or any other move of the camera ends it
 * where it is.
 */
export class CameraGlide {
  private from: Point | null = null;
  private to: Point = { x: 0, y: 0 };
  private last: Point = { x: 0, y: 0 };
  private zoom = 1;
  private clock = 0;
  private done: (() => void) | null = null;

  constructor(private readonly camera: Camera) {}

  get running(): boolean {
    return this.from !== null;
  }

  /** Slides to `to` (a camera position); `now`: at once, for less motion. `done` runs at the end, reached or not. */
  start(to: Point, now = false, done: (() => void) | null = null): void {
    this.done = null;
    this.from = { ...this.camera.position };
    this.to = to;
    this.last = this.from;
    this.zoom = this.camera.zoom;
    this.clock = now ? GLIDE_SECONDS : 0;
    this.done = done;
    if (now) this.step(0);
  }

  /** One frame. */
  step(deltaSeconds: number): void {
    const { camera, from } = this;
    if (!from) return;
    const at = camera.position;
    if (camera.isInteracting || camera.zoom !== this.zoom || at.x !== this.last.x || at.y !== this.last.y) {
      this.end();
      return;
    }
    this.clock += Math.min(deltaSeconds, 0.1);
    const t = Math.min(1, this.clock / GLIDE_SECONDS);
    const eased = 1 - (1 - t) ** 3;
    camera.setPosition(from.x + (this.to.x - from.x) * eased, from.y + (this.to.y - from.y) * eased);
    this.last = { ...camera.position };
    if (t === 1) this.end();
  }

  private end(): void {
    this.from = null;
    const done = this.done;
    this.done = null;
    done?.();
  }
}
