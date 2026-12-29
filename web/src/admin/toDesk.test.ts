// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { readRoute } from "../desk/route";
import { deskAddress, linkedDesk } from "./toDesk";
import { routeNames } from "./views";

describe("old dashboard links", () => {
  it("lead to the matching page of the new one", () => {
    const pairs: [string, string, string | null][] = [
      ["?bug=12", "", "/desk#/case/report-12"],
      ["", "#moderation?player=12", "/desk#/case/chat-12"],
      ["", "#bugs?bug=12", "/desk#/case/report-12"],
      ["", "#health", "/desk#/more/server"],
      ["", "#backups", "/desk#/more/server"],
      ["", "#errors", "/desk#/more/errors"],
      ["", "#moderators", "/desk#/more/moderators"],
      ["", "#suggestions", "/desk#/cases?show=ideas"],
      ["", "#attacks?player=12", "/desk#/player/12"],
      ["", "#attacks?player=1%2F..%2F2", "/desk#/players"],
      ["", "", null],
      ["", "#home", null],
      ["", "#nothing", null],
    ];
    for (const [search, hash, to] of pairs) expect([search, hash, deskAddress(search, hash)]).toEqual([search, hash, to]);
  });

  it("every old address names a place the new dashboard has", () => {
    for (const name of routeNames().filter((one) => one !== "home")) {
      const to = deskAddress("", `#${name}`)!;
      const hash = to.slice(to.indexOf("#"));
      const route = readRoute(hash);
      expect([name, route.place]).not.toEqual([name, "now"]);
      if (hash.startsWith("#/more/")) expect([name, "page" in route && route.page]).not.toEqual([name, null]);
    }
  });

  describe("only when followed", () => {
    afterEach(() => vi.restoreAllMocks());
    it("a reload keeps the old page", () => {
      history.replaceState(null, "", "/admin#events");
      const spy = vi.spyOn(performance, "getEntriesByType");
      spy.mockReturnValue([{ type: "navigate" }] as never);
      expect(linkedDesk()).toBe("/desk#/more/events");
      spy.mockReturnValue([{ type: "reload" }] as never);
      expect(linkedDesk()).toBeNull();
    });
  });
});
