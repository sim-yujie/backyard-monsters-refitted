/**
 * The HUD size choice in Settings (owner, 20 Dec 2026, desk hudfb1: players on
 * big screens and phones found the HUD small): 100, 115 or 130 %. It grows the
 * own yard's HUD only (the new arrangement, `hudLayout.ts`): the top bar, the
 * box under the profile chip, the right-hand column, the bottom-right cluster
 * with its More fan, and the folded chat. Windows keep their size.
 *
 * The choice sets `data-hud-size` on <html> (none at 100 %, where nothing
 * changes at all). `HudArranger` then sets how much each piece really grows
 * ({@link HUD_ZOOMS}): the whole size where the screen has room for it, less
 * where it has not, so no piece covers another. `hud-new.css` does the rest.
 *
 * Kept in this browser, like the font (`fontChoice.ts`): a phone and a PC want
 * different sizes.
 */
export const HUD_SIZES = [100, 115, 130] as const;
export type HudSize = (typeof HUD_SIZES)[number];

/** Where this browser keeps the choice: "115" or "130"; unset is 100 %. */
export const HUD_SIZE_KEY = "bymr.hudSize";
export const HUD_SIZE_ATTRIBUTE = "data-hud-size";

/** How much each piece grows, on <html>: the top bar and the box under the chip, the dock and its fan, the column, and the letters. */
export const HUD_ZOOMS = {
  top: "--hud-top-zoom",
  dock: "--hud-dock-zoom",
  column: "--hud-column-zoom",
  text: "--hud-text-zoom",
} as const;

const storage = (): Storage | null => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};

export const isHudSize = (value: number): value is HudSize => (HUD_SIZES as readonly number[]).includes(value);

/** The saved choice; 100 when nothing (or something unknown) is saved, or site data is blocked. */
export const savedHudSize = (store: Storage | null = storage()): HudSize => {
  try {
    const value = Number(store?.getItem(HUD_SIZE_KEY));
    return isHudSize(value) ? value : 100;
  } catch {
    return 100;
  }
};

/** The size on the page now, as a factor (1, 1.15 or 1.3). */
export const shownHudZoom = (root: HTMLElement = document.documentElement): number => {
  const value = Number(root.getAttribute(HUD_SIZE_ATTRIBUTE));
  return isHudSize(value) ? value / 100 : 1;
};

const listeners = new Set<() => void>();

/** Calls `listener` whenever the size changes (an open yard fits its HUD again); returns the undo. */
export const onHudSize = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** Shows `size` on the page. */
export const showHudSize = (size: HudSize, root: HTMLElement = document.documentElement): void => {
  if (size === 100) root.removeAttribute(HUD_SIZE_ATTRIBUTE);
  else root.setAttribute(HUD_SIZE_ATTRIBUTE, String(size));
  for (const listener of [...listeners]) listener();
};

/** Saves the size and shows it at once. True if it was saved for the next visit. */
export const setHudSize = (size: HudSize, store: Storage | null = storage()): boolean => {
  showHudSize(size);
  try {
    if (size === 100) store?.removeItem(HUD_SIZE_KEY);
    else store?.setItem(HUD_SIZE_KEY, String(size));
    return store !== null;
  } catch {
    return false;
  }
};

/** Shows the saved size; called once when the game loads. */
export const applyHudSize = (): void => showHudSize(savedHudSize());

/** The folded chat keeps at least this much beside the bottom-right cluster. */
const CHAT_MIN = 300;

/**
 * How much the top bar and the dock may grow on a screen of `width` by
 * `height`, for a wanted `zoom`. The top bar is drawn as on a screen `zoom`
 * times narrower, so it grows until that screen would fall under the narrowest
 * its arrangement is made for (hud-new.css's own widths). An upright phone's
 * top bar runs edge to edge already: only its letters grow.
 */
export const hudZooms = (zoom: number, width: number, height: number): { top: number; dock: number } => {
  if (zoom <= 1) return { top: 1, dock: 1 };
  if (width <= 620) return { top: 1, dock: zoom };
  const short = height <= 500;
  const narrowest = short ? (width >= 740 ? 740 : 667) : width >= 1120 ? 1120 : width >= 901 ? 901 : 768;
  // The cluster's own width at 100 %: with Collect all in the row on a short screen.
  const cluster = short ? 380 : height < 700 ? 512 : 386;
  // On a phone on its side the row's badges and rings would touch any bigger.
  const most = short ? Math.min(zoom, 1.15) : zoom;
  return {
    top: Math.max(1, Math.min(zoom, width / narrowest)),
    dock: Math.max(1, Math.min(most, (width - CHAT_MIN) / cluster)),
  };
};
