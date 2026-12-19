import type { Context, Next } from "koa";
import serve from "koa-static";
import { isServedPagePicture, isStaticPath, PAGE_PICTURES_DIR } from "../utils/staticPaths.js";
import { byteRanges } from "./byteRanges.js";
import { notModified, tagFile } from "./notModified.js";

/**
 * The files sent from disk: the game's art in `public/` (`/assets`,
 * `/gamestage`, `/templates`) and the web page's own pictures (`/ui`,
 * `/avatars`, ..., `utils/pagePictures.ts`) from their own folder.
 *
 * Range requests get just the bytes asked for, which iPhone Safari needs to
 * play music; a file the browser already has gets an empty 304. Anything else
 * goes on to the routes.
 *
 * @param {string} publicDir - The game's art folder.
 * @param {string | null} pageDir - The page's pictures, or null when this server has none.
 * @returns The middleware.
 */
export const makeStaticFiles = (publicDir = "public/", pageDir: string | null = PAGE_PICTURES_DIR) => {
  const artFiles = serve(publicDir, { setHeaders: tagFile });
  const pageFiles = pageDir === null ? null : serve(pageDir, { setHeaders: tagFile });
  return (ctx: Context, next: Next) => {
    if (!isStaticPath(ctx.path)) return next();
    const files = pageFiles && isServedPagePicture(ctx.path) ? pageFiles : artFiles;
    return byteRanges(ctx, () => notModified(ctx, () => files(ctx, next)));
  };
};
