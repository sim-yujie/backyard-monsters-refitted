import { openDamageWindow } from "./DamageWindow";

/**
 * The layout check's and the pictures' way to "Call the repairman!"
 * (web/e2e/layout): the real window at its busiest count, with answers that
 * do nothing. Installed as `window.__damageWindow(count)` in a dev build
 * or one built with VITE_LAYOUT_CHECK=1, never in a release build. Returns
 * its close.
 */

/** A big yard after a bad night: every building but the walls. */
export const BUSY_COUNT = 137;

/** 75 Booby and 18 Heavy Traps. */
const BUSY_ARM = {
  ids: Array.from({ length: 93 }, (_, index) => index + 1),
  cost: { r1: 975_000, r2: 975_000, r3: 975_000, r4: 0 },
  short: false,
};

export const previewDamageWindow = (
  modal: HTMLElement,
  count: number = BUSY_COUNT,
): (() => void) => {
  const view = openDamageWindow({
    container: modal,
    count,
    // A full yard's traps, all used: the longest Arm all.
    arm: BUSY_ARM,
    onStart: () => undefined,
    onRepairNow: () => undefined,
  });
  return () => view.close();
};
