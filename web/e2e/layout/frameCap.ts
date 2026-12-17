/**
 * The yard drawn fewer times a second under the check (17 Dec 2026).
 *
 * The check's WebKit has no graphics card: Mesa draws every WebGL frame of the
 * yard on the processor. One frame of the desktop-large yard (1920x1080) costs
 * about 170 ms of processor time, so the page draws frame after frame as fast
 * as it can (8-12 a second on two processors) and its main thread is never
 * free. Measured on two processors, one idle desktop-large page: 1.9
 * processors with its frames, 0.4 with them held (the rest is CSS
 * animations). On a CI runner (4 processors, two pages) everything queued
 * behind the frames: `locator.count()` took 5 s, a screenshot 7 s, a 200 ms
 * wait in the test runner 3 s, and now and then a plain click ran out of its
 * 10 s while WebKit was still answering "scroll into view" (Shop's Shiny
 * button, Champion abilities, the Outpost bonus button, on the desktops, three
 * runs on 17 Dec 2026).
 *
 * The check measures windows, the page's own boxes, not the yard; so the
 * page's requestAnimationFrame (Pixi's ticker, and anything else on the page
 * that waits for a frame) is answered at most `fps` times a second. At 5 the
 * same page takes 1.1 processors and its main thread has time to answer; with
 * {@link plainEdges} too, each of those frames costs about half. (On CI the
 * slower processors already drew only a few frames a second, so there the
 * cheaper frame matters as much as the cap: PR #764's first run.)
 * Playwright's own frame waits run in its separate world and are not slowed;
 * CSS animations are the browser's own and keep their pace; battles run on
 * the wall clock (battleWallClock.ts). The yard's own animations run at half
 * speed (Pixi counts at most 100 ms a frame), as they already did on CI.
 * LAYOUT_FPS=0 turns it off, to compare.
 */
export const DEFAULT_LAYOUT_FPS = 5;

/** Runs in the page before its own scripts (an init script): keep it self-contained. */
export const capFrames = (fps: number): void => {
  if (!(fps > 0) || typeof window.requestAnimationFrame !== "function") return;
  const gap = 1000 / fps;
  const nativeRequest = window.requestAnimationFrame.bind(window);
  let waiting = new Map<number, FrameRequestCallback>();
  let nextId = 1;
  let scheduled = false;
  let last = Number.NEGATIVE_INFINITY;
  const frame = (time: number): void => {
    scheduled = false;
    if (waiting.size === 0) return;
    last = performance.now();
    const due = waiting;
    waiting = new Map();
    for (const callback of due.values()) {
      try {
        callback(time);
      } catch (error) {
        // As the browser does: one callback's error does not stop the others.
        setTimeout(() => {
          throw error;
        });
      }
    }
  };
  // Between two frames a timer waits, not a pending browser frame: a frame
  // asked for keeps WebKit updating the page's rendering every 60th of a second.
  const schedule = (): void => {
    scheduled = true;
    const wait = last + gap - performance.now();
    if (wait <= 0) nativeRequest(frame);
    else setTimeout(() => nativeRequest(frame), wait);
  };
  window.requestAnimationFrame = (callback: FrameRequestCallback): number => {
    const id = nextId;
    nextId += 1;
    waiting.set(id, callback);
    if (!scheduled) schedule();
    return id;
  };
  window.cancelAnimationFrame = (id: number): void => {
    waiting.delete(id);
  };
};

/**
 * The yard's WebGL drawn without antialiasing under the check (17 Dec 2026):
 * Mesa smooths every edge on the processor, which made a desktop-large frame
 * about 135 ms; without it, about 80 ms (measured on two processors, idle
 * page: 11 frames a second for 1.85 processors with it, 19 for 1.89 without).
 * Only the yard's edges change; the windows the check measures are the page's
 * own boxes. LAYOUT_ANTIALIAS=1 keeps it, to compare. An init script, like
 * {@link capFrames}.
 */
export const plainEdges = (): void => {
  const original = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function getContext(
    this: HTMLCanvasElement,
    type: string,
    options?: unknown,
  ): RenderingContext | null {
    const plain =
      type === "webgl" || type === "webgl2"
        ? { ...(options && typeof options === "object" ? options : {}), antialias: false }
        : options;
    return (original as (this: HTMLCanvasElement, type: string, options?: unknown) => RenderingContext | null).call(
      this,
      type,
      plain,
    );
  } as typeof HTMLCanvasElement.prototype.getContext;
};
