import type { Context, Next } from "koa";
import { Env } from "../enums/Env.js";
import { Status } from "../enums/StatusCodes.js";
import { isStaticPath } from "../utils/staticPaths.js";
import { isDailyPicturePath } from "../utils/pagePictures.js";
import { type CorsSettings, corsSettings, isAllowedOrigin } from "../config/CorsConfig.js";

const STATIC_MAX_AGE = 3600;

/**
 * Pictures are kept a week (owner, 28 Oct 2026, the Quality setting): on a
 * slow, laggy link the hourly "is this still the same?" check for every
 * picture on screen was itself slow. A repainted monster sheet is asked for
 * with a new `?v=` (`web/src/game/attack/sheetVersions.ts`), so it is fetched
 * afresh; other changed art shows within the week, or at once if renamed.
 */
const PICTURE_MAX_AGE = 7 * 24 * 3600;

const PICTURE = /\.(png|jpe?g|gif|webp|svg)$/i;

/**
 * The web page's pictures that are changed in place under the same name
 * (`DAILY_PICTURE_FOLDERS`, `utils/pagePictures.ts`: the UI's skins and
 * icons, portraits, the map's sheets, event and What's new pictures) are kept
 * a day, as on the page's own address (`web/vercel.json`), so a change shows
 * the next day; Cloudflare keeps them as long.
 */
const DAILY_PICTURE_MAX_AGE = 24 * 3600;

/**
 * Sounds and music are kept a week too (beta 9, owner 21 Nov 2026, card
 * b9-speed-picks): the yard tune is about 1 MB, and an hour meant fetching
 * it again on most visits. Like an unversioned picture, a changed sound shows
 * within the week, or at once under a new name.
 */
const SOUND = /\.(mp3|ogg|wav|m4a)$/i;

const NO_STORE = "no-cache, no-store, must-revalidate";

/**
 * A local server's files are kept but checked every time: an artist's new
 * picture shows on the next reload, while one that has not changed comes back
 * as an empty 304 (`notModified.ts`) instead of the whole file again.
 */
const REVALIDATE = "no-cache";

const STATIC_CACHE_CONTROL = `public, max-age=${STATIC_MAX_AGE}`;

const PICTURE_CACHE_CONTROL = `public, max-age=${PICTURE_MAX_AGE}`;

const DAILY_PICTURE_CACHE_CONTROL = `public, max-age=${DAILY_PICTURE_MAX_AGE}`;

const cacheStaticAssets = process.env.ENV !== Env.LOCAL;

/**
 * The Cache-Control for a request: a week for a picture or a sound in public/
 * or the page's pictures (a day for those changed in place), an hour
 * for any other file there, checked every time on a local server, and nothing
 * kept for the API.
 *
 * @param {string} path - The request path.
 * @param {boolean} [cacheable] - Whether static files may be kept without asking (not on a local server).
 * @returns {string} The header's value.
 */
export const cacheControlFor = (path: string, cacheable = cacheStaticAssets): string => {
  if (!isStaticPath(path)) return NO_STORE;
  if (!cacheable) return REVALIDATE;
  if (PICTURE.test(path) && isDailyPicturePath(path)) return DAILY_PICTURE_CACHE_CONTROL;
  return PICTURE.test(path) || SOUND.test(path) ? PICTURE_CACHE_CONTROL : STATIC_CACHE_CONTROL;
};

/**
 * Middleware to set CORS headers and apply cache control.
 *
 * - The art (any file in public/, `isStaticPath`) may be read by any page:
 *   `Access-Control-Allow-Origin: *`, with no `Vary: Origin`. It is public and
 *   fetched without cookies, and Cloudflare's cache in front of
 *   `cdn.bymrevamped.com` ignores `Vary`, so one cached copy is handed to
 *   everyone: it must carry the same header whoever asked first (and asks
 *   with no Origin at all, as a plain `<img>` or `<audio>` does).
 * - Everything else (the API): only an allowed page (`config/CorsConfig.ts`)
 *   is told it may read the answer; its own origin is echoed back, with
 *   `Vary: Origin` so a cache does not hand one page's answer to another.
 * - A file that is not there (404) or fails is never kept (`no-store`): a
 *   week-long 404 at Cloudflare would hide a picture that arrives a moment
 *   after the client that asks for it.
 *
 * @param {CorsSettings} settings - The allowed origins, read once at start-up.
 * @returns The middleware.
 */
export const makeCorsCacheControl = (settings: CorsSettings) => async (ctx: Context, next: Next) => {
  const art = isStaticPath(ctx.path);
  const origin = ctx.get("Origin");
  if (art) {
    ctx.set("Access-Control-Allow-Origin", "*");
    ctx.set("Timing-Allow-Origin", "*");
  } else {
    if (isAllowedOrigin(origin, settings)) {
      ctx.set("Access-Control-Allow-Origin", origin);
      // Lets the same page read the answers' sizes (PerformanceResourceTiming.transferSize), which a
      // browser reports as 0 across origins otherwise: Map Room 2's open timing counted the getarea
      // answers as 0 kB on the live game (`web/src/game/maproom/openMarks.ts`).
      ctx.set("Timing-Allow-Origin", origin);
    }
    ctx.vary("Origin");
  }

  ctx.set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
  ctx.set("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Bym-Client");

  ctx.set("Cache-Control", cacheControlFor(ctx.path));

  if (ctx.method === "OPTIONS") {
    ctx.status = Status.NO_CONTENT;
    return;
  }

  await next();

  if (art && ctx.status >= 400) ctx.set("Cache-Control", NO_STORE);
};

export const corsCacheControl = makeCorsCacheControl(corsSettings());
