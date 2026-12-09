import { damagePictureUrl, openDamageWindow, type ModernDamageArt } from "./DamageWindow";

/**
 * The layout check's and the pictures' way to "Call the repairman!"
 * (web/e2e/layout): the real window at its busiest count, with answers that
 * do nothing. Installed as `window.__damageWindow(count, art)` in a dev build
 * or one built with VITE_LAYOUT_CHECK=1, never in a release build. Returns
 * its close.
 */

/** A big yard after a bad night: every building but the walls. */
export const BUSY_COUNT = 137;

export const previewDamageWindow = (
  modal: HTMLElement,
  count: number = BUSY_COUNT,
  art?: ModernDamageArt,
): (() => void) => {
  const view = openDamageWindow({
    container: modal,
    count,
    onStart: () => undefined,
    onRepairNow: () => undefined,
    ...(art && { pictureUrl: damagePictureUrl(undefined, art) }),
  });
  return () => view.close();
};
