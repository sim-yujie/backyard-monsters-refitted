/**
 * Window style (owner, 28 Oct 2026; one look for everyone, owner 17 Dec 2026,
 * desk win-one-ui1): every panel and pop-up is dressed in painted game art
 * (skin.css), "scrap": blue-grey riveted steel with a mustard tin title sign
 * and orange plate buttons. The Classic/Modern switch (`game/classicLook.ts`)
 * changes only the yard art (buildings, monsters, yard, effects), never the
 * windows, so there is no Classic window style any more.
 *
 * For testing, `?skin=glass` (the plain slate glass from before) takes the
 * painted frames off on this device and remembers it; `?skin=scrap` or
 * `?skin=auto` puts them back.
 */

export const SKINS = ["scrap", "glass"] as const;
export type Skin = (typeof SKINS)[number];

/** Where this browser keeps a tester's `?skin=` choice. */
export const SKIN_KEY = "bymr.skin";

const isSkin = (value: string | null): value is Skin => (SKINS as readonly (string | null)[]).includes(value);

/** The style for this page: a tester's choice if there is one, else scrap. A saved name no longer known (the old Classic "flash") counts as none. */
export const pickSkin = (asked: string | null, saved: string | null): Skin => {
  if (asked === "auto") return "scrap";
  if (isSkin(asked)) return asked;
  if (isSkin(saved)) return saved;
  return "scrap";
};

const storage = (): Storage | null => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};

/** Sets `data-skin` on <html>; read once when the game loads. */
export const applySkin = (root: HTMLElement = document.documentElement, store: Storage | null = storage()): Skin => {
  const asked = new URLSearchParams(location.search).get("skin");
  let saved: string | null = null;
  try {
    if (asked === "auto" || (asked !== null && !isSkin(asked))) store?.removeItem(SKIN_KEY);
    else if (isSkin(asked)) store?.setItem(SKIN_KEY, asked);
    saved = store?.getItem(SKIN_KEY) ?? null;
    if (saved !== null && !isSkin(saved)) {
      store?.removeItem(SKIN_KEY);
      saved = null;
    }
  } catch {
    saved = null;
  }
  const skin = pickSkin(asked, saved);
  if (skin === "glass") delete root.dataset.skin;
  else root.dataset.skin = skin;
  return skin;
};
