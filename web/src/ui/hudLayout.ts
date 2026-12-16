/**
 * The own yard's new HUD arrangement (owner's grilling, 16 Dec 2026), the
 * default since the owner approved it (16 Dec 2026: "merge all of it with the
 * new HUD as the default"). `?hud=old` still shows the HUD before it, for
 * comparison, and remembers that on this browser until `?hud=new` or
 * `?hud=auto`; it costs nothing, as a visit, the tribe editor and the
 * Wasteland wear that HUD anyway. Nothing else changes with it: the game's
 * own skin, Modern and Classic, and every button's own rules for when it shows.
 *
 * Only the player's own yards wear it (the home yard, outposts and the
 * Inferno yard, one shared HUD): the yard scene marks `<html>` with
 * `data-hud="new"` while one is open (`markHudNew`), and `hud-new.css` places
 * the pieces from there. The Map Room, attacks, a visit and the Wasteland keep
 * their own HUD.
 */

/** Where this browser keeps a tester's `?hud=` choice. */
export const HUD_KEY = "bymr.hud";

/** The default: the new HUD (owner, 16 Dec 2026). */
export const HUD_NEW_DEFAULT = true;

const storage = (): Storage | null => {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
};

/** Whether the asked (`?hud=`) or saved choice turns the new HUD on; the default otherwise. */
export const pickHudNew = (asked: string | null, saved: string | null, fallback: boolean = HUD_NEW_DEFAULT): boolean => {
  if (asked === "new") return true;
  if (asked === "old") return false;
  if (asked === "auto") return fallback;
  if (saved === "new") return true;
  if (saved === "old") return false;
  return fallback;
};

/**
 * Whether the own yard uses the new HUD: `?hud=new` / `?hud=old` on this page
 * (remembered on this browser; `?hud=auto` forgets), else what was remembered,
 * else {@link HUD_NEW_DEFAULT}.
 */
export const hudNewOn = (
  search: string = typeof location === "undefined" ? "" : location.search,
  store: Storage | null = storage(),
): boolean => {
  const asked = new URLSearchParams(search).get("hud");
  let saved: string | null = null;
  try {
    if (asked === "auto") store?.removeItem(HUD_KEY);
    else if (asked === "new" || asked === "old") store?.setItem(HUD_KEY, asked);
    saved = store?.getItem(HUD_KEY) ?? null;
  } catch {
    saved = null;
  }
  return pickHudNew(asked, saved);
};

/** The attribute on `<html>` while an own yard wears the new HUD. */
export const HUD_ATTRIBUTE = "data-hud";

/**
 * Marks (or unmarks) `<html>` for `hud-new.css` and its surface,
 * `hud-new-surface.css` (look B, "Resource pills", owner's pick 16 Dec 2026);
 * returns the undo.
 */
export const markHudNew = (on: boolean, root: HTMLElement = document.documentElement): (() => void) => {
  if (!on) {
    root.removeAttribute(HUD_ATTRIBUTE);
    return () => undefined;
  }
  root.setAttribute(HUD_ATTRIBUTE, "new");
  return () => root.removeAttribute(HUD_ATTRIBUTE);
};
