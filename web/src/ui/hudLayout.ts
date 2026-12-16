/**
 * The own yard's new HUD arrangement (owner's grilling, 16 Dec 2026), behind a
 * dev switch while the owner reviews it: `?hud=new` turns it on for this
 * browser and remembers it, `?hud=old` (or `?hud=auto`) goes back to today's
 * HUD. Nothing else changes with it: the game's own skin, Modern and Classic,
 * and every button's own rules for when it shows.
 *
 * Only the player's own yards wear it (the home yard, outposts and the
 * Inferno yard, one shared HUD): the yard scene marks `<html>` with
 * `data-hud="new"` while one is open (`markHudNew`), and `hud-new.css` places
 * the pieces from there. The Map Room, attacks, a visit and the Wasteland keep
 * their own HUD.
 */

/** Where this browser keeps a tester's `?hud=` choice. */
export const HUD_KEY = "bymr.hud";

/** The default while the owner reviews: today's HUD. */
export const HUD_NEW_DEFAULT = false;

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
 * The top bar's and top-left box's surface proposals (owner, 16 Dec 2026:
 * "the resource bar just feels 'plain', and so does the box at the top
 * left"), behind a second dev switch while the owner compares them:
 * `?hudbg=a` … `?hudbg=d` picks one and remembers it on this browser,
 * `?hudbg=off` (or `auto`) goes back to today's plate. Only with the new HUD
 * (`hud-new-surface.css`).
 */
export const HUD_STYLES = ["a", "b", "c", "d"] as const;
export type HudStyle = (typeof HUD_STYLES)[number];

/** Where this browser keeps a tester's `?hudbg=` choice. */
export const HUD_STYLE_KEY = "bymr.hudbg";

/** The attribute on `<html>` naming the surface proposal. */
export const HUD_STYLE_ATTRIBUTE = "data-hudbg";

const isHudStyle = (value: string | null): value is HudStyle => HUD_STYLES.includes(value as HudStyle);

/** The asked (`?hudbg=`) or remembered surface proposal; none means today's plate. */
export const hudStyle = (
  search: string = typeof location === "undefined" ? "" : location.search,
  store: Storage | null = storage(),
): HudStyle | null => {
  const asked = new URLSearchParams(search).get("hudbg")?.toLowerCase() ?? null;
  try {
    if (isHudStyle(asked)) store?.setItem(HUD_STYLE_KEY, asked);
    else if (asked !== null) store?.removeItem(HUD_STYLE_KEY);
    const saved = store?.getItem(HUD_STYLE_KEY) ?? null;
    return isHudStyle(saved) ? saved : null;
  } catch {
    return isHudStyle(asked) ? asked : null;
  }
};

/** Marks (or unmarks) `<html>` for `hud-new.css` (and the surface proposal, if one is picked); returns the undo. */
export const markHudNew = (
  on: boolean,
  root: HTMLElement = document.documentElement,
  style: HudStyle | null = on ? hudStyle() : null,
): (() => void) => {
  if (!on) {
    root.removeAttribute(HUD_ATTRIBUTE);
    root.removeAttribute(HUD_STYLE_ATTRIBUTE);
    return () => undefined;
  }
  root.setAttribute(HUD_ATTRIBUTE, "new");
  if (style) root.setAttribute(HUD_STYLE_ATTRIBUTE, style);
  else root.removeAttribute(HUD_STYLE_ATTRIBUTE);
  return () => {
    root.removeAttribute(HUD_ATTRIBUTE);
    root.removeAttribute(HUD_STYLE_ATTRIBUTE);
  };
};
