import { describe, expect, test } from "bun:test";
import { readdirSync } from "fs";
import { join } from "path";

import {
  CHECKOUT_DIR,
  DAILY_PICTURE_FOLDERS,
  isDailyPicturePath,
  isPagePicturePath,
  PAGE_PICTURE_FOLDERS,
  pagePicturesDir,
  RELEASED_DIR,
} from "./pagePictures.js";

describe("pagePicturesDir", () => {
  test("PAGE_PICTURES_DIR wins", () => {
    expect(pagePicturesDir("/somewhere", () => false)).toBe("/somewhere");
  });

  test("the released copy (server/page-pictures) before the checkout's web/public", () => {
    expect(pagePicturesDir(undefined, () => true)).toBe(RELEASED_DIR);
    expect(pagePicturesDir(undefined, (path) => path.startsWith(CHECKOUT_DIR))).toBe(CHECKOUT_DIR);
  });

  test("an empty page-pictures folder (only its .gitkeep) does not count", () => {
    expect(pagePicturesDir(undefined, (path) => path === RELEASED_DIR)).toBeNull();
  });

  test("in a checkout it finds ../web/public", () => {
    expect(pagePicturesDir("")).not.toBeNull();
  });
});

describe("the page's picture folders", () => {
  test("are every folder of web/public but fonts", () => {
    const folders = readdirSync(CHECKOUT_DIR, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && entry.name !== "fonts")
      .map((entry) => entry.name)
      .sort();
    expect([...PAGE_PICTURE_FOLDERS].sort() as string[]).toEqual(folders);
  });

  test("tell their paths from the API's and the game's art", () => {
    expect(isPagePicturePath("/ui/icons/addfriend-24.webp")).toBe(true);
    expect(isPagePicturePath("/status-icons/burn.webp")).toBe(true);
    expect(isPagePicturePath("/whats-new/beta11-yard.webp")).toBe(true);
    for (const path of ["/fonts/a.woff2", "/assets/ui/x.png", "/api/v1/events", "/uix/a.png", "/ui", "/alliance/x"]) {
      expect(isPagePicturePath(path), path).toBe(false);
    }
  });

  test("a day only for the folders changed in place", () => {
    expect([...DAILY_PICTURE_FOLDERS].every((folder) => (PAGE_PICTURE_FOLDERS as readonly string[]).includes(folder))).toBe(true);
    expect(isDailyPicturePath("/ui/skin/scrap/frame.webp")).toBe(true);
    expect(isDailyPicturePath("/avatars/owl.webp")).toBe(false);
    expect(isDailyPicturePath("/assets/ui/x.png")).toBe(false);
  });

  test("never claim an API route's first segment", () => {
    // app.routes.ts mounts /api, /base, /worldmapv2, /alliance, /connection and /public.
    for (const route of ["api", "base", "worldmapv2", "alliance", "connection", "public"]) {
      expect((PAGE_PICTURE_FOLDERS as readonly string[]).includes(route), route).toBe(false);
    }
    expect(join(CHECKOUT_DIR)).toBe(join("..", "web", "public"));
  });
});
