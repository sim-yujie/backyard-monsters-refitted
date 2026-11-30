/**
 * "Graphics stopped" (patch 9.3, bug report 72 follow-up): the browser took the game's graphics
 * away (its WebGL context was lost) and did not give them back. The game is drawn on one canvas,
 * so the yard or the map went blank, with nothing to say why; the HTML top bar and dock stayed and
 * did nothing. The only fix the player has is to load the page again.
 *
 * So when the context is not back within {@link GRAPHICS_STOPPED_MS}, a message says so with a
 * Reload button (`ui/GraphicsStoppedNotice.ts`). If the graphics come back by themselves, it goes
 * by itself. The wait counts only while the page is on screen: a phone drops a background tab's
 * graphics to save memory and gives them back when the tab returns. WebGPU's lost device never
 * comes back, so that shows at once.
 *
 * The lost context's report (`graphicsLog.ts` watchGraphics) waits 10 s; a player who reloads
 * before that would take it with the page, so Reload sends it first, at once.
 */

/** How long a lost context may take to come back before the message shows. Live: nearly all were back within 2 s. */
export const GRAPHICS_STOPPED_MS = 5_000;

/** The message, as the watcher sees it. */
export interface StoppedNotice {
  show(): void;
  hide(): void;
}

/** Timers and the page's visibility, swapped in tests. */
export interface StoppedTimers {
  readonly set: (run: () => void, ms: number) => unknown;
  readonly clear: (timer: unknown) => void;
  /** Whether the page is hidden now. */
  readonly hidden: () => boolean;
  /** Calls `run` each time the page is shown again; returns the unsubscribe. */
  readonly onShown: (run: () => void) => () => void;
}

const defaultTimers: StoppedTimers = {
  set: (run, ms) => setTimeout(run, ms),
  clear: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>),
  hidden: () => typeof document !== "undefined" && document.visibilityState === "hidden",
  onShown: (run) => {
    if (typeof document === "undefined") return () => undefined;
    const listener = (): void => {
      if (document.visibilityState === "visible") run();
    };
    document.addEventListener("visibilitychange", listener);
    return () => document.removeEventListener("visibilitychange", listener);
  },
};

/**
 * Watches the game canvas: shows the message once a lost context has stayed lost for
 * {@link GRAPHICS_STOPPED_MS} of the page being on screen, and hides it when the context comes
 * back. `deviceLost` is WebGPU's device-lost promise, where the game draws with WebGPU. Returns the
 * function that stops watching (and hides the message).
 */
export const watchGraphicsStopped = (
  canvas: EventTarget | null,
  notice: StoppedNotice,
  timers: StoppedTimers = defaultTimers,
  deviceLost?: Promise<{ reason?: string } | undefined>,
): (() => void) => {
  let lost = false;
  let shown = false;
  let timer: unknown = null;
  let watching = true;

  const show = (): void => {
    if (shown || !watching) return;
    shown = true;
    notice.show();
  };
  const startWait = (): void => {
    if (timer !== null || shown || !lost || timers.hidden()) return;
    timer = timers.set(() => {
      timer = null;
      // Hidden meanwhile: the wait starts again when the page is back on screen.
      if (timers.hidden()) return;
      if (lost) show();
    }, GRAPHICS_STOPPED_MS);
  };
  const stopWait = (): void => {
    if (timer !== null) timers.clear(timer);
    timer = null;
  };

  const onLost = (): void => {
    lost = true;
    startWait();
  };
  const onRestored = (): void => {
    lost = false;
    stopWait();
    if (shown) {
      shown = false;
      notice.hide();
    }
  };
  const stopShown = timers.onShown(() => {
    if (!lost || shown) return;
    stopWait();
    startWait();
  });

  canvas?.addEventListener("webglcontextlost", onLost);
  canvas?.addEventListener("webglcontextrestored", onRestored);
  void deviceLost?.then((info) => {
    if (info?.reason !== "destroyed") show();
  });

  return () => {
    watching = false;
    stopWait();
    stopShown();
    canvas?.removeEventListener("webglcontextlost", onLost);
    canvas?.removeEventListener("webglcontextrestored", onRestored);
    if (shown) notice.hide();
    shown = false;
  };
};
