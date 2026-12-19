import { reportCaughtError } from "@/game/bugReport/errorReporter";
import { bootButton, bootWindow } from "@/app/scenes/bootWindow";
import type { Scene, SceneContext } from "./SceneManager";

/** Where a lazy scene's code comes from: in hand already, or on its way. */
export interface LazySource<T> {
  /** The loaded code, or null while it is still being fetched. */
  ready(): T | null;
  load(): Promise<T>;
}

export const GAME_LOADING_TEXT = "Loading…";
export const GAME_LOAD_FAILED_TEXT = "The game could not load. Check your connection.";

/**
 * A scene whose code is fetched on demand (`gameLoader.ts`): it waits for the
 * code, makes the real scene and hands every hook on to it, so the scene
 * manager and the wrappers around it (presence, idle, music) see one scene as
 * before.
 *
 * The code is usually in hand by the time the player leaves the sign-in screen.
 * When it is not (a very quick sign-in on a slow line), the loading window the
 * boot screen shows stands in until it is; if it cannot be fetched at all the
 * window says so (the page has already been asked to reload once).
 */
export const lazyScene = <T>(source: LazySource<T>, make: (loaded: T) => Scene): Scene => {
  let inner: Scene | null = null;
  let left = false;

  const waitingWindow = (context: SceneContext) => {
    const waiting = bootWindow({ title: "Backyard Monsters", words: GAME_LOADING_TEXT, family: "win-boot" });
    context.overlay.content.append(waiting.wrapper);
    return waiting;
  };

  return {
    async enter(context) {
      let loaded = source.ready();
      if (loaded === null) {
        const waiting = waitingWindow(context);
        try {
          loaded = await source.load();
        } catch (error) {
          reportCaughtError(error);
          // The words, and the reload they ask for as the window's one button (batch 9).
          if (!left) waiting.failed(GAME_LOAD_FAILED_TEXT, bootButton("Reload", () => window.location.reload()));
          return;
        }
        waiting.remove();
      }
      if (left) return;
      inner = make(loaded);
      return inner.enter?.(context);
    },
    exit() {
      left = true;
      inner?.exit?.();
    },
    update(deltaSeconds) {
      inner?.update?.(deltaSeconds);
    },
    resize(width, height) {
      inner?.resize?.(width, height);
    },
  };
};
