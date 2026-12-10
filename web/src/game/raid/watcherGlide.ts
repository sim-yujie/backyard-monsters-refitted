/**
 * The camera's one glide to the Frostmaw watcher (owner, desk card
 * frost-chain-r2, 8 Dec 2026: "Camera glides to it once when it appears,
 * then back"). When the watcher of the Christmas chain's step 2 begins to
 * appear, the camera eases from wherever the player left it to frame the
 * watcher, at the player's own zoom, holds there a few seconds while it
 * comes out of the storm, and eases back to where the player was.
 *
 * It never fights the player: any input (a press, a touch, the wheel, a
 * key) ends it at once and leaves the camera where it is, and so does
 * anything else that moves the camera (a drag's easing, a building panel
 * panning to its building) or a window opening. It plays once per
 * appearance; the plugin (`game/yard/plugins/frostChain.ts`) skips it when
 * a window or pop-up is already open as the watcher comes.
 */

/** A point in the camera's world px. */
export interface GlidePoint {
  readonly x: number;
  readonly y: number;
}

/** What the glide needs of the camera (`game/Camera.ts`). */
export interface GlideCamera {
  /** The world point drawn at the viewport's top left. */
  readonly position: GlidePoint;
  readonly zoom: number;
  setPosition(x: number, y: number): void;
  centreOn(world: GlidePoint): void;
  dirty: boolean;
}

/** Seconds out to the watcher (eased in and out). */
export const GLIDE_OUT_SECONDS = 1;
/** Seconds it holds on the watcher, from arriving: the watcher fades in over its first 2 (3 s from the start), then stands in full view. */
export const GLIDE_HOLD_SECONDS = 5;
/** Seconds back to where the player was. */
export const GLIDE_BACK_SECONDS = 1;
/** World px of drift the glide forgives before it takes the camera as moved by someone else. */
const MOVED_PX = 0.5;

/** Eased 0 to 1 (smootherstep: no jolt at either end). */
export const glideEase = (t: number): number => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * x * (x * (x * 6 - 15) + 10);
};

export type GlidePhase = "out" | "hold" | "back" | "done" | "cancelled";

/** The phase `seconds` after the glide began, holding `hold` seconds. */
export const glidePhaseAt = (seconds: number, hold: number = GLIDE_HOLD_SECONDS): Exclude<GlidePhase, "cancelled"> => {
  if (seconds < GLIDE_OUT_SECONDS) return "out";
  if (seconds < GLIDE_OUT_SECONDS + hold) return "hold";
  if (seconds < GLIDE_OUT_SECONDS + hold + GLIDE_BACK_SECONDS) return "back";
  return "done";
};

/** Inputs that end the glide at once, the player taking the camera. */
export const GLIDE_CANCEL_EVENTS = ["pointerdown", "touchstart", "wheel", "keydown"] as const;

export class CameraGlide {
  private readonly from: GlidePoint;
  private readonly to: GlidePoint;
  private readonly zoom: number;
  private started: number | null = null;
  /** Where the glide last put the camera: anything else moving it ends the glide. */
  private last: GlidePoint;
  private state: GlidePhase = "out";
  private unlisten: (() => void) | null = null;

  /**
   * From where the camera is now to frame `target` (world px) in the middle
   * of the screen, holding there `hold` seconds (a scene's watchers: until
   * they have walked off, the yard locked meanwhile).
   */
  constructor(
    private readonly camera: GlideCamera,
    target: GlidePoint,
    private readonly hold: number = GLIDE_HOLD_SECONDS,
  ) {
    this.from = { x: camera.position.x, y: camera.position.y };
    this.zoom = camera.zoom;
    // Where the camera stands framing it, inside the world's edges (the camera's own clamp).
    camera.centreOn(target);
    this.to = { x: camera.position.x, y: camera.position.y };
    camera.setPosition(this.from.x, this.from.y);
    this.last = { x: camera.position.x, y: camera.position.y };
  }

  get phase(): GlidePhase {
    return this.state;
  }

  /** Still moving or holding the camera. */
  get running(): boolean {
    return this.state !== "done" && this.state !== "cancelled";
  }

  /** Where it glides to (world px, the camera's top left). */
  get target(): GlidePoint {
    return this.to;
  }

  /**
   * Ends the glide on the player's first input on `target` (the page), in
   * the capture phase so nothing in the page sees the input first.
   */
  listen(target: Pick<EventTarget, "addEventListener" | "removeEventListener">): void {
    this.unlisten?.();
    const cancel = (): void => this.cancel();
    for (const name of GLIDE_CANCEL_EVENTS) target.addEventListener(name, cancel, { capture: true, passive: true });
    this.unlisten = () => {
      for (const name of GLIDE_CANCEL_EVENTS) target.removeEventListener(name, cancel, { capture: true });
    };
  }

  /** Stops it where the camera is now and never moves it again. */
  cancel(): void {
    if (!this.running) return;
    this.state = "cancelled";
    this.stopListening();
  }

  /**
   * One frame at `now` (ms): moves the camera along the glide. `blocked`
   * (a window open) ends it, as does a camera moved by anything else or a
   * zoom changed. Returns whether it still runs.
   */
  tick(now: number, blocked = false): boolean {
    if (!this.running) return false;
    const camera = this.camera;
    const moved =
      Math.abs(camera.position.x - this.last.x) > MOVED_PX ||
      Math.abs(camera.position.y - this.last.y) > MOVED_PX ||
      camera.zoom !== this.zoom;
    if (moved || blocked) {
      this.cancel();
      return false;
    }
    this.started ??= now;
    const seconds = (now - this.started) / 1000;
    const phase = glidePhaseAt(seconds, this.hold);
    this.state = phase;
    let at: GlidePoint;
    if (phase === "out") at = mix(this.from, this.to, glideEase(seconds / GLIDE_OUT_SECONDS));
    else if (phase === "hold") at = this.to;
    else if (phase === "back") at = mix(this.to, this.from, glideEase((seconds - GLIDE_OUT_SECONDS - this.hold) / GLIDE_BACK_SECONDS));
    else at = this.from;
    camera.setPosition(at.x, at.y);
    camera.dirty = true;
    this.last = { x: camera.position.x, y: camera.position.y };
    if (phase === "done") this.stopListening();
    return phase !== "done";
  }

  private stopListening(): void {
    this.unlisten?.();
    this.unlisten = null;
  }
}

const mix = (a: GlidePoint, b: GlidePoint, k: number): GlidePoint => ({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k });
