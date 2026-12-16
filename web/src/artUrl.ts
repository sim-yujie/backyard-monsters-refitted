import { ART_URL } from "./config";
import { artBase, joinArtUrl } from "./artFolders";

export { artBase, joinArtUrl } from "./artFolders";

/**
 * The address of a piece of game art (Cloudflare plan, 18 Nov 2026; the
 * page's pictures too since the Vercel request cut, 16 Dec 2026).
 *
 * Every picture, sound and language file is written in the code as a path on
 * the page's own address: the game server's art (`/assets/...`, which Vercel
 * passes on to the server, `web/vercel.json` rewrites) and the page's own
 * pictures in `web/public` (`/ui/...`, `/avatars/...`, `/tribes/...`, every
 * folder in `PAGE_ART_FOLDERS`, `artFolders.ts`). With `VITE_ART_URL` set, for
 * example to `https://cdn.bymrevamped.com`, those paths are asked of that
 * address instead, so Cloudflare's cache answers them and Vercel no longer
 * counts each one (the game server serves both kinds there).
 *
 * Anything else comes back unchanged: the page's fonts (`/fonts/...`) and its
 * scripts, an address that is already whole (`https://...`, `//...`), `data:`
 * and `blob:` pictures. So passing an address through twice changes nothing.
 * The pictures CSS names in `url(...)` are sent the same way by the build
 * (`vite.config.ts`, `pageArtBuiltUrl`).
 */

const BASE = artBase(ART_URL);

/**
 * Where to ask for a piece of game art: `/assets/x.png` becomes
 * `https://cdn.bymrevamped.com/assets/x.png` when `VITE_ART_URL` says so, and
 * stays `/assets/x.png` when it is not set.
 *
 * @param {string} path - The art's path on the page's own address.
 * @returns {string} The address to ask for.
 */
export const artUrl = (path: string): string => joinArtUrl(BASE, path);

/**
 * The path of an art address on the page's own address: the opposite of
 * {@link artUrl}, for code that tells pictures apart by folder.
 *
 * @param {string} url - An address {@link artUrl} may have made.
 * @returns {string} The path, e.g. `/assets/buildings/flinger/top.1.png`.
 */
export const artPath = (url: string): string =>
  BASE && url.startsWith(`${BASE}/`) ? url.slice(BASE.length) : url;

/**
 * Whether `origin` is the art address's origin (`VITE_ART_URL`), so a picture
 * from there may be read like one of the page's own (it is served to any page,
 * `Access-Control-Allow-Origin: *`).
 *
 * @param {string} origin - An origin, e.g. `https://cdn.bymrevamped.com`.
 * @returns {boolean} True only when `VITE_ART_URL` is set and names it.
 */
export const isArtOrigin = (origin: string): boolean => BASE !== "" && new URL(BASE).origin === origin;
