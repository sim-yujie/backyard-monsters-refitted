/**
 * Press and hold for a button whose steps belong to its owner, not to the
 * button: the Hatch tab's waiting stacks and the monster hatching now (owner,
 * 12 Nov 2026: "Holding the − sign will auto remove rather than requiring a
 * click for each monster").
 *
 * It repeats at {@link QuantityStepper}'s pace (`HOLD_*`, {@link holdInterval})
 * but differs from {@link holdToRepeat} in three ways:
 *
 * - The release is heard on the window, not on the button. The owner may
 *   redraw while the finger is down (a server answer arrives), and a button
 *   taken out of the page hears nothing more; the hold must still end.
 * - The owner hears the end, to send what the hold gathered in one request,
 *   and hears whether the browser took the touch away (`pointercancel`, a
 *   scroll that started on the button) before any repeat: a scroll is not a
 *   press, so what it stepped should be dropped.
 * - With `stepOnPress: false` nothing happens on the press itself: a tap
 *   steps on its release and a hold starts stepping after the delay. For a
 *   step that cannot be taken back (it reaches the server at once), so a
 *   finger that only meant to scroll the row costs nothing.
 *
 * A keyboard activation is a `click` with `detail` 0 and steps once, then
 * ends. A pointer's own click (`detail` ≥ 1) is ignored: its press already
 * did the work.
 *
 * The hold also ends when the window loses focus, the tab is hidden, or the
 * same pointer is seen moving with no button down (a release the page never
 * heard). `step` is told how long the press has lasted, so an owner can take
 * bigger steps the longer it is held (Map Room 2's Move monsters tray).
 */
import { HOLD_DELAY_MS, holdInterval } from "./QuantityStepper";

export interface HoldPressHandlers {
  /**
   * One step. False when there is nothing more to step: the repeat stops and
   * the hold waits for the release. `heldMs` is how long the press has lasted
   * (0 for a tap or a keyboard activation).
   */
  step(heldMs: number): boolean;
  /**
   * The press is over. `cancelled` when the browser took the pointer before
   * any repeat (or the press was torn down): drop what it stepped.
   */
  end(cancelled: boolean): void;
}

export interface HoldPressOptions {
  /** Step on the press itself (the default). False: a tap steps on release, a hold after the delay. */
  readonly stepOnPress?: boolean;
  /** Milliseconds before the first repeat. Defaults to {@link HOLD_DELAY_MS}. */
  readonly delayMs?: number;
  /** The wait before the next repeat after `heldMs` of holding. Defaults to {@link holdInterval}. */
  readonly interval?: (heldMs: number) => number;
  /**
   * Pixels the pointer may move before the first repeat and still be a press.
   * Past it the press is cancelled with nothing stepped (with `stepOnPress:
   * false`): a swipe across the button is not a tap. Unset: no limit.
   */
  readonly slopPx?: number;
}

/**
 * "Speeds up" (owner, 29 Nov 2026, for Map Room 2's Move monsters tray): how
 * far one repeat jumps after `heldMs` of holding. Ones at first, then tens,
 * then hundreds, so a stack of 1,818 is reached in about three seconds.
 */
export const SPEEDUP_DELAY_MS = 400;
/** Held this long, repeats jump by 10; this long, by 100. */
export const SPEEDUP_TENS_MS = 1_000;
export const SPEEDUP_HUNDREDS_MS = 1_800;
/** The wait between repeats: 100 ms while stepping ones, 80 ms after. */
export const SPEEDUP_SLOW_MS = 100;
export const SPEEDUP_FAST_MS = 80;

export const speedUpSize = (heldMs: number): number =>
  heldMs >= SPEEDUP_HUNDREDS_MS ? 100 : heldMs >= SPEEDUP_TENS_MS ? 10 : 1;

export const speedUpInterval = (heldMs: number): number =>
  heldMs >= SPEEDUP_TENS_MS ? SPEEDUP_FAST_MS : SPEEDUP_SLOW_MS;

/**
 * The next count from `now` going `dir` by `size`, landing on round numbers:
 * 7 up by 10 is 10, 1,818 down by 10 is 1,810, then 1,800. Not clamped: the
 * owner cuts it to its own 0 and most.
 */
export const speedUpNext = (now: number, dir: 1 | -1, size: number): number =>
  dir > 0 ? (Math.floor(now / size) + 1) * size : (Math.ceil(now / size) - 1) * size;

/** Hooks press and hold onto `element`. Returns the teardown, which cancels a hold in progress. */
export const holdPress = (
  element: HTMLButtonElement,
  handlers: HoldPressHandlers,
  options: HoldPressOptions = {},
): (() => void) => {
  const stepOnPress = options.stepOnPress ?? true;
  const delayMs = options.delayMs ?? HOLD_DELAY_MS;
  const interval = options.interval ?? holdInterval;
  let holding = false;
  let pointerId: number | null = null;
  let startX = 0;
  let startY = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let startedAt = 0;
  let stepped = 0;
  let repeating = false;
  let exhausted = false;

  const clearTimer = (): void => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const doStep = (heldMs: number): void => {
    stepped += 1;
    if (!handlers.step(heldMs)) {
      exhausted = true;
      clearTimer();
    }
  };

  const finish = (cancelled: boolean): void => {
    if (!holding) return;
    holding = false;
    clearTimer();
    window.removeEventListener("pointerup", onUp, true);
    window.removeEventListener("pointercancel", onCancel, true);
    window.removeEventListener("blur", onCancel);
    window.removeEventListener("pointermove", onMove, true);
    document.removeEventListener("visibilitychange", onHidden);
    pointerId = null;
    handlers.end(cancelled);
  };

  const tick = (): void => {
    timer = null;
    if (!holding || exhausted) return;
    repeating = true;
    doStep(Date.now() - startedAt);
    if (holding && !exhausted) timer = setTimeout(tick, interval(Date.now() - startedAt));
  };

  function onUp(event: PointerEvent): void {
    if (pointerId !== null && event.pointerId !== pointerId) return;
    if (!stepOnPress && stepped === 0) doStep(0);
    finish(false);
  }

  function onCancel(event?: Event): void {
    if (event instanceof PointerEvent && pointerId !== null && event.pointerId !== pointerId) return;
    finish(!repeating);
  }

  function onHidden(): void {
    if (document.visibilityState === "hidden") onCancel();
  }

  // The pointer moving with no button down: its release went somewhere the page never heard.
  function onMove(event: PointerEvent): void {
    if (event.pointerId !== pointerId) return;
    if (event.buttons === 0) {
      onCancel();
      return;
    }
    const slop = options.slopPx;
    if (slop !== undefined && !repeating && Math.hypot(event.clientX - startX, event.clientY - startY) > slop) {
      finish(true);
    }
  }

  const onDown = (event: PointerEvent): void => {
    if (event.button !== 0 || element.disabled || holding) return;
    holding = true;
    pointerId = event.pointerId;
    startX = event.clientX;
    startY = event.clientY;
    stepped = 0;
    repeating = false;
    exhausted = false;
    startedAt = Date.now();
    try {
      element.setPointerCapture?.(event.pointerId);
    } catch {
      // A synthetic event with no pointer to capture; the window still hears the release.
    }
    window.addEventListener("pointerup", onUp, true);
    window.addEventListener("pointercancel", onCancel, true);
    window.addEventListener("blur", onCancel);
    window.addEventListener("pointermove", onMove, true);
    document.addEventListener("visibilitychange", onHidden);
    if (stepOnPress) doStep(0);
    if (holding && !exhausted) timer = setTimeout(tick, delayMs);
  };

  const onClick = (event: MouseEvent): void => {
    if (event.detail !== 0 || holding || element.disabled) return;
    handlers.step(0);
    handlers.end(false);
  };

  // A long press on a touchscreen would otherwise open the context menu.
  const onMenu = (event: Event): void => event.preventDefault();

  element.addEventListener("pointerdown", onDown);
  element.addEventListener("click", onClick);
  element.addEventListener("contextmenu", onMenu);

  return () => {
    finish(true);
    element.removeEventListener("pointerdown", onDown);
    element.removeEventListener("click", onClick);
    element.removeEventListener("contextmenu", onMenu);
  };
};
