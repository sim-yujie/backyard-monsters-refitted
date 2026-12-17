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
 * same page takes 1.1 processors and its main thread has time to answer.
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
    if (waiting.size === 0) {
      scheduled = false;
      return;
    }
    // A frame's time can be a hair early: a 1 ms allowance keeps 60/fps frames apart, not one more.
    if (time - last < gap - 1) {
      nativeRequest(frame);
      return;
    }
    scheduled = false;
    last = time;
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
  window.requestAnimationFrame = (callback: FrameRequestCallback): number => {
    const id = nextId;
    nextId += 1;
    waiting.set(id, callback);
    if (!scheduled) {
      scheduled = true;
      nativeRequest(frame);
    }
    return id;
  };
  window.cancelAnimationFrame = (id: number): void => {
    waiting.delete(id);
  };
};
