/**
 * The yard's one startup queue (Notice Board, beta 12; owner 14 Dec 2026):
 * the board goes first, and the pop-ups that stay (the repair window, the
 * country picker, a team notice, "Slow internet?", safe mode, the support
 * reminder, and any login pop-up the board does not take over yet) wait until
 * it has closed, one at a time.
 *
 * The pop-ups already take turns through `screenBusy`
 * (`game/yard/plugins/announcements.ts`), each polling with its own delay;
 * the board joins that check here. It holds the screen:
 *
 * - from the own yard's mount until it knows whether it opens by itself
 *   ({@link holdForBoard}), so the repair window's quicker first look cannot
 *   come before it, at most {@link HOLD_MAX_MS};
 * - and while it is open ({@link setBoardOpen}).
 *
 * During Bob's guided start the board never holds (it never opens then).
 */

/** The longest the board may hold the screen before it has decided (a slow or failed read). */
export const HOLD_MAX_MS = 8_000;

let open = false;
let holdUntil = 0;

/** Whether the board has the screen: open, or deciding whether to open by itself. */
export const boardHoldsScreen = (now: number = Date.now()): boolean => open || now < holdUntil;

/** The board is deciding: the other pop-ups wait, at most {@link HOLD_MAX_MS}. */
export const holdForBoard = (now: number = Date.now()): void => {
  holdUntil = now + HOLD_MAX_MS;
};

/** The board has decided (it opens now, or not at all this visit). */
export const releaseBoardHold = (): void => {
  holdUntil = 0;
};

/** The board opened or closed. */
export const setBoardOpen = (on: boolean): void => {
  open = on;
};

/** Forgets everything, for tests. */
export const resetStartupGate = (): void => {
  open = false;
  holdUntil = 0;
};

/**
 * Runs `run` once `busy` says the screen is free, checking every `everyMs`
 * (the first look too, so a pop-up asked for while the yard is still mounting
 * lets the board take its hold first); returns the call that stops waiting.
 * For the pop-ups that used to open without asking ("What's new", the
 * country picker).
 */
export const whenScreenFree = (busy: () => boolean, run: () => void, everyMs = 1_000): (() => void) => {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;
  const look = (): void => {
    timer = null;
    if (stopped) return;
    if (busy()) {
      timer = setTimeout(look, everyMs);
      return;
    }
    stopped = true;
    run();
  };
  timer = setTimeout(look, everyMs);
  return () => {
    stopped = true;
    if (timer !== null) clearTimeout(timer);
  };
};
