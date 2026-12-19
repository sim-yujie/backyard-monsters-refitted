import { readdirSync } from "fs";
import { logger } from "./logger.js";
import { isPagePicturePath, pagePicturesDir } from "./pagePictures.js";

type StaticPaths = {
  prefixes: string[];
  files: Set<string>;
};

const PUBLIC_DIR = "public";

/**
 * Reads the top level of public/ once at boot.
 *
 * koa-static is mounted at the root, so its files are requested as /assets/...
 * rather than /public/assets/... Deriving the list from the directory keeps it
 * from drifting: a new folder in public/ is served without a code change, and
 * nothing here can claim a path that no longer exists.
 *
 * @returns {StaticPaths} Directory prefixes and exact filenames.
 */
const readPublicDir = (): StaticPaths => {
  const prefixes: string[] = [];

  const files = new Set(["/"]);

  try {
    for (const entry of readdirSync(PUBLIC_DIR, { withFileTypes: true })) {
      if (entry.isDirectory()) prefixes.push(`/${entry.name}/`);
      else files.add(`/${entry.name}`);
    }
  } catch (error) {
    logger.error(`Could not read ${PUBLIC_DIR}, no static files will be served: ${error}`);
  }

  return { prefixes, files };
};

const { prefixes, files } = readPublicDir();

/**
 * The folder the web page's own pictures are served from (`pagePictures.ts`),
 * or null when there is none: then their paths are not static files here.
 */
export const PAGE_PICTURES_DIR = pagePicturesDir();

if (PAGE_PICTURES_DIR === null) {
  logger.error("No page pictures (server/page-pictures or ../web/public): the art name cannot serve /ui, /avatars and the rest");
}

/**
 * Whether a request is for one of the page's pictures this server serves.
 *
 * @param {string} path - The request path.
 * @returns {boolean} True when the page-pictures folder exists and the path is in one of its folders.
 */
export const isServedPagePicture = (path: string) => PAGE_PICTURES_DIR !== null && isPagePicturePath(path);

/**
 * Whether a request is for a file in public/ (or one of the page's pictures)
 * rather than an API route.
 *
 * @param {string} path - The request path.
 * @returns {boolean} True when koa-static should handle the request.
 */
export const isStaticPath = (path: string) =>
  files.has(path) || prefixes.some((prefix) => path.startsWith(prefix)) || isServedPagePicture(path);
