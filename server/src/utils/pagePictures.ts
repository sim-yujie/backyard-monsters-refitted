import { existsSync } from "fs";
import { join } from "path";

/**
 * The web page's own pictures (`web/public/`), served here too for
 * Cloudflare's cache (Vercel request cut, owner 16 Dec 2026).
 *
 * Vercel serves them from the page's address, and every showing counted as a
 * Vercel request. The game server now serves the same files, and the page
 * asks the art name (`VITE_ART_URL`, `cdn.bymrevamped.com`, Caddyfile
 * CDN_DOMAIN) for them through `artUrl()` (`web/src/artUrl.ts`), so
 * Cloudflare's cache answers them.
 *
 * One copy in git: the files stay in `web/public/`. A release copies that
 * folder into `server/page-pictures/` on the live server before the image is
 * built (release.sh step 4), and the Dockerfile puts it in the image. A local
 * server with nothing copied there serves `../web/public` itself.
 *
 * Every folder of `web/public/` but `fonts/` (fonts read from another address
 * need their own CORS and Content-Security-Policy rules; they stay on the
 * page). A web test holds this list to `PAGE_ART_FOLDERS` (`web/src/artFolders.ts`),
 * and the Caddyfile's art matcher.
 */
export const PAGE_PICTURE_FOLDERS = ["achievements", "avatars", "emoji", "events", "flags", "friends", "guide", "maproom", "noticeboard", "popups", "portraits", "quests", "status-icons", "tribes", "ui", "whats-new"] as const;

/**
 * Folders whose pictures are changed in place under the same name (the UI's
 * skins and icons, the painted portraits, the map's sheets, event and What's
 * new pictures, seen in git since September): they are kept a day, so a
 * change shows the next day. The others get new names for new art and are
 * kept a week (`corsCacheControlSetup.ts`; `web/vercel.json` gives the same
 * times on the page's address).
 */
export const DAILY_PICTURE_FOLDERS: ReadonlySet<string> = new Set(["events", "maproom", "portraits", "ui", "whats-new"]);

/** Where a release copies `web/public/` (relative to the server's folder, as `public/` is). */
export const RELEASED_DIR = "page-pictures";

/** The web page's own folder, beside the server in a checkout. */
export const CHECKOUT_DIR = join("..", "web", "public");

/**
 * The folder the page's pictures are served from: `PAGE_PICTURES_DIR` when
 * set, else `page-pictures/` once a release has copied pictures into it, else
 * the checkout's `../web/public`, else null (none are served).
 *
 * @param {string | undefined} env - `PAGE_PICTURES_DIR`.
 * @param {(path: string) => boolean} exists - `fs.existsSync`, replaceable in tests.
 * @returns {string | null} The folder, or null.
 */
export const pagePicturesDir = (env: string | undefined = process.env.PAGE_PICTURES_DIR, exists: (path: string) => boolean = existsSync): string | null => {
  if (env) return env;
  for (const dir of [RELEASED_DIR, CHECKOUT_DIR]) {
    if (exists(join(dir, "avatars"))) return dir;
  }
  return null;
};

const PAGE_PICTURE_PATH = new RegExp(`^/(?:${PAGE_PICTURE_FOLDERS.join("|")})/`);

/**
 * Whether a request is for one of the page's pictures (`/ui/...`, `/avatars/...`).
 *
 * @param {string} path - The request path.
 * @returns {boolean} True for a path in one of {@link PAGE_PICTURE_FOLDERS}.
 */
export const isPagePicturePath = (path: string): boolean => PAGE_PICTURE_PATH.test(path);

/**
 * Whether a page picture is kept only a day (see {@link DAILY_PICTURE_FOLDERS}).
 *
 * @param {string} path - The request path, e.g. `/ui/icons/gold-24.webp`.
 * @returns {boolean} True for a picture in a folder changed in place.
 */
export const isDailyPicturePath = (path: string): boolean => DAILY_PICTURE_FOLDERS.has(path.split("/")[1] ?? "");
