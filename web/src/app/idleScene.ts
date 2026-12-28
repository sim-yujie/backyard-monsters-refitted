import { IdleState, type IdleWatch } from "@/game/presence/idleWatch";
import type { Scene, SceneFactory } from "./SceneManager";

export interface IdleSceneOptions {
  /**
   * An attack or a replay (#271): the disconnect waits until the screen is
   * left, then lands at once if the player is still idle.
   */
  readonly defer?: boolean;
  /**
   * Tells when the battle on a deferring screen is over (`battleOver.ts`). The
   * ten minutes then count from that moment (owner, 28 Dec 2026), so a result
   * nobody answers does not keep the player in the game for ever.
   */
  readonly over?: (listener: () => void) => () => void;
}

/** The result stays up at least this long, also for a player whose protection ran out during the battle. */
export const RESULT_MS = 2 * 60_000;

/**
 * A game screen the idle disconnect watches (#271, `game/presence/idleWatch.ts`).
 *
 * Every screen past sign-in holds the watch, as every one holds the presence
 * ping (`presenceScene.ts`); the hold is taken before the scene's own `enter`
 * and given back after its `exit`, so it passes from one screen to the next.
 * An attack or replay screen also defers the disconnect, and gives the
 * deferral back before the hold: a player still idle as it closes is
 * disconnected then, while a screen holds the watch, and the scene manager
 * opens the disconnect screen in place of the one that was coming.
 *
 * A screen opened after the disconnect (its hold found the player ten minutes
 * idle) is never started, so it loads nothing.
 */
export const withIdle =
  (
    factory: SceneFactory,
    idle: Pick<IdleWatch, "hold" | "defer" | "activity" | "state">,
    options: IdleSceneOptions = {},
  ): SceneFactory =>
  () => {
    const scene = factory();
    let release: (() => void) | null = null;
    let undefer: (() => void) | null = null;
    let stopHearing: (() => void) | null = null;
    let resultTimer: ReturnType<typeof setTimeout> | undefined;
    let entered = false;
    const giveBack = (): void => {
      clearTimeout(resultTimer);
      stopHearing?.();
      stopHearing = null;
      undefer?.();
      undefer = null;
    };
    const battleOver = (): void => {
      stopHearing?.();
      stopHearing = null;
      idle.activity();
      resultTimer = setTimeout(giveBack, RESULT_MS);
    };
    const wrapped: Scene = {
      enter: (context) => {
        release ??= idle.hold();
        if (options.defer) undefer ??= idle.defer();
        if (idle.state === IdleState.DISCONNECTED) return;
        entered = true;
        if (undefer && options.over) stopHearing ??= options.over(battleOver);
        return scene.enter?.(context);
      },
      exit: () => {
        try {
          if (entered) scene.exit?.();
        } finally {
          giveBack();
          release?.();
          release = null;
        }
      },
      update: (deltaSeconds) => {
        if (entered) scene.update?.(deltaSeconds);
      },
      resize: (width, height) => {
        if (entered) scene.resize?.(width, height);
      },
    };
    return wrapped;
  };
