// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from "vitest";
import { mapBookmarks } from "./mapBookmarks";

const account = vi.hoisted(() => ({ userId: 7 }));
vi.mock("@/api/auth", () => ({ getSession: () => account }));

const season = { startsAt: 100, size: 32 };
beforeEach(() => { localStorage.clear(); account.userId = 7; });

it("keeps the map's bookmarks for this account, season and mode only", () => {
  const spot = { x: 4, y: 5, name: "Goo camp" };
  mapBookmarks(season, false).write([spot]);
  expect(mapBookmarks(season, false).read()).toEqual([spot]);
  expect(mapBookmarks(season, true).read()).toEqual([]);
  expect(mapBookmarks({ ...season, startsAt: 200 }, false).read()).toEqual([]);
  account.userId = 8;
  expect(mapBookmarks(season, false).read()).toEqual([]);
});

it("drops anything unreadable or off the map", () => {
  const store = mapBookmarks(season, false);
  store.write([{ x: 40, y: 1, name: "Off" }, null, { x: 1, y: 1, name: "On" }] as never);
  expect(store.read()).toEqual([{ x: 1, y: 1, name: "On" }]);
  localStorage.setItem(localStorage.key(0)!, "{");
  expect(store.read()).toEqual([]);
});
