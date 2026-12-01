import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as BookmarksApi from "@/api/bookmarks";

const saved = vi.hoisted(() => ({ calls: [] as unknown[], fail: false }));

vi.mock("@/api/bookmarks", async (importOriginal) => {
  const actual = await importOriginal<typeof BookmarksApi>();
  return {
    ...actual,
    saveBookmarks: vi.fn(async (list: unknown) => {
      saved.calls.push(structuredClone(list));
      if (saved.fail) throw new Error("offline");
    }),
  };
});

import { setStoredBookmarks } from "@/api/auth";
import { Bookmarks } from "./Bookmarks";

/** A Map Room 2 visit: the scene makes a fresh store each time it is entered. */
const visit = (): Bookmarks => new Bookmarks({ onError: () => {}, onChange: () => {} });
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe("Bookmarks across map visits", () => {
  beforeEach(() => {
    saved.calls = [];
    saved.fail = false;
    // As the login response left it: one bookmark from an earlier session.
    setStoredBookmarks({ mbms: 1, mbm0: 2410205, mbmn0: "Seeded" });
  });

  it("a bookmark added on one visit is still listed on the next", async () => {
    visit().add(239, 208, "Home");
    await settle();
    expect(visit().all).toEqual([
      { x: 241, y: 205, name: "Seeded" },
      { x: 239, y: 208, name: "Home" },
    ]);
  });

  it("the next visit's save keeps the bookmarks added before it", async () => {
    visit().add(239, 208, "Home");
    await settle();
    visit().add(237, 208, "Camp");
    await settle();
    expect(saved.calls.at(-1)).toEqual([
      { x: 241, y: 205, name: "Seeded" },
      { x: 239, y: 208, name: "Home" },
      { x: 237, y: 208, name: "Camp" },
    ]);
  });

  it("a removal carries over to the next visit", async () => {
    const first = visit();
    first.add(239, 208, "Home");
    first.remove(0);
    await settle();
    expect(visit().all).toEqual([{ x: 239, y: 208, name: "Home" }]);
  });

  it("is in place before the save returns, so leaving the map at once keeps it", () => {
    visit().add(239, 208, "Home");
    expect(visit().has(239, 208)).toBe(true);
  });

  it("a save that fails leaves the next visit with the old list", async () => {
    saved.fail = true;
    visit().add(239, 208, "Home");
    await settle();
    expect(visit().all).toEqual([{ x: 241, y: 205, name: "Seeded" }]);
  });
});
