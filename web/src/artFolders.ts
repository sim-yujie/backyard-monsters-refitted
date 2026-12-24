/**
 * Which folders of art may come from the art address (`VITE_ART_URL`, the
 * Cloudflare cache at `https://cdn.bymrevamped.com`), and how an address is
 * put together. Plain code with no `import.meta.env`, so `vite.config.ts`
 * can use it too (it sends the pictures named in CSS `url(...)` to the same
 * place, `pageArtBuiltUrl`). The game's code uses `artUrl()` (`artUrl.ts`).
 */

/** The game server's own art folders (`server/public/`): the paths Vercel rewrites to the server. */
export const SERVER_ART_FOLDERS = ["assets", "gamestage", "templates"] as const;

/**
 * The page's own picture folders in `web/public/` (Vercel request cut, 16 Dec
 * 2026). Vercel serves them from the page's address; the game server serves
 * the same files too (`server/src/utils/pagePictures.ts`, copied to the
 * server at release), so with `VITE_ART_URL` set they come through
 * Cloudflare's cache instead and Vercel no longer counts each one.
 *
 * Every folder of `web/public/` but `fonts/`: fonts read from another address
 * need their own CORS and Content-Security-Policy rules, and are few and kept
 * a month already (`web/vercel.json`). A test holds this list to the folders
 * in `web/public/`, to the server's list and to the Caddyfile's.
 */
export const PAGE_ART_FOLDERS = [
  "achievements",
  "avatars",
  "emoji",
  "events",
  "flags",
  "friends",
  "guide",
  "maproom",
  "noticeboard",
  "popups",
  "portraits",
  "quests",
  "status-icons",
  "tribes",
  "ui",
  "whats-new",
] as const;

/** Every folder that moves to the art address: the server's art and the page's pictures. */
export const ART_FOLDERS: readonly string[] = [...SERVER_ART_FOLDERS, ...PAGE_ART_FOLDERS];

/** A path in one of {@link ART_FOLDERS}, e.g. `/assets/x.png` or `/ui/icons/gold-24.webp`. */
export const ART_PATH = new RegExp(`^/(?:${ART_FOLDERS.join("|")})/`);

/**
 * The origin to put in front of the art, from `VITE_ART_URL`: no trailing
 * slash, and empty unless it is a whole `http(s)://` address. A value without
 * one (`cdn.example.com`) would turn every picture into a broken relative
 * path, so it is ignored and the art stays where it was.
 *
 * @param {string | undefined} raw - The setting as given.
 * @returns {string} The origin, or "" for the page's own address.
 */
export const artBase = (raw: string | undefined): string => {
  const value = (raw ?? "").trim().replace(/\/+$/, "");
  return /^https?:\/\/[^/]+/i.test(value) ? value : "";
};

/**
 * The address of `path` on `base` (see `artUrl()`); the pure part, for tests.
 *
 * @param {string} base - From {@link artBase}; "" leaves every path as it is.
 * @param {string} path - The art's path, e.g. `/assets/buildings/flinger/top.1.png`.
 * @returns {string} The address to ask for.
 */
export const joinArtUrl = (base: string, path: string): string =>
  base && ART_PATH.test(path) ? `${base}${path}` : path;

/**
 * Where the built CSS asks for a picture of `web/public/` that it names in a
 * `url(...)` (Vite's `experimental.renderBuiltUrl`, for its "public" files):
 * the art address for the page's picture folders, the page's own address
 * (`undefined`, Vite's own choice) for the rest, fonts included, and for
 * everything when `base` is "".
 *
 * @param {string} base - From {@link artBase}.
 * @param {string} filename - The file as Vite names it, e.g. `ui/skin/scrap/frame.webp`.
 * @returns {string | undefined} The whole address, or undefined to leave it to Vite.
 */
export const pageArtBuiltUrl = (base: string, filename: string): string | undefined => {
  const path = `/${filename.replace(/^\/+/, "")}`;
  return base && ART_PATH.test(path) ? `${base}${path}` : undefined;
};
