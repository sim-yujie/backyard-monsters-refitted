import { describe, expect, test } from "bun:test";
import type { EntityManager } from "@mikro-orm/postgresql";

import { noteWatchedAction, noteWatchedMap, type WatchFeedDeps } from "./watchFeed.js";
import { MAP_REPEAT_MS, MAP_TIMELINE_ROUTES, isRepeat, mapLineOf, targetWords, tribeOfWmid } from "./watchMap.js";
import { setWatchState } from "./watchState.js";
import { NOT_REAL_ACTION_ROUTES } from "../user/realActions.js";

/**
 * Player watch's map timeline (beta 12): the words each map request makes,
 * the target named from the database, repeats left out, and the lines a
 * watched player's map moves put on the feed. The map reads stay "not real
 * actions".
 */

/** An em whose one read answers `rows`, and which keeps what it was asked. */
const fakeEm = (rows: Record<string, unknown>[]) => {
  const asked: unknown[][] = [];
  const em = {
    execute: async (sql: string, params: unknown[]) => {
      asked.push(params);
      return sql.startsWith("INSERT") ? [] : rows;
    },
  } as unknown as EntityManager;
  return { em, asked };
};

const flush = () => new Promise((resolve) => setTimeout(resolve, 5));

describe("map lines", () => {
  test("each map request in words", () => {
    expect(mapLineOf("POST /worldmapv2/sight", {}, {})).toEqual({ kind: "map", words: "opened the world map" });
    expect(mapLineOf("POST /worldmapv2/getarea", { x: "120", y: "40" }, {})).toEqual({ kind: "map", words: "map area read at 120,40" });
    expect(mapLineOf("POST /worldmapv2/getareas", { zones: "0,0;10,0;20,0;30,0;40,0;50,0;60,0;70,0" }, {})?.words).toBe(
      "map areas read: (0,0) (10,0) (20,0) (30,0) (40,0) (50,0) +2",
    );
    expect(mapLineOf("POST /worldmapv2/takeoverquote", { baseid: "2291380212345" }, { eligible: true })).toEqual({
      kind: "map",
      words: "takeover price asked: can take it",
      baseid: "2291380212345",
    });
    expect(mapLineOf("POST /worldmapv2/takeoverquote", { baseid: "1" }, { eligible: false, reason: "outOfRange" })?.words).toBe(
      "takeover price asked: refused (out of range)",
    );
    expect(mapLineOf("POST /worldmapv2/takeoverCell", { baseid: "9" }, {})).toEqual({ kind: "action", words: "takeover taken", baseid: "9" });
    expect(mapLineOf("POST /worldmapv2/declinetakeover", { baseid: "9" }, {})?.words).toBe("takeover declined");
    expect(mapLineOf("POST /api/:apiVersion/bm/base/load", { type: "attack", baseid: "5" }, {})).toEqual({ kind: "action", words: "attack start", baseid: "5" });
    expect(mapLineOf("POST /base/load", { type: "wmview", baseid: "5" }, {})).toEqual({ kind: "map", words: "looked at a tribe camp", baseid: "5" });
    // The player's own yard loading is not a map move.
    expect(mapLineOf("POST /base/load", { type: "build", baseid: "5" }, {})).toBeNull();
    expect(mapLineOf("POST /api/:apiVersion/bm/yard/build", {}, {})).toBeNull();
  });

  test("the map reads stay not real actions", () => {
    for (const route of ["POST /worldmapv2/sight", "POST /worldmapv2/getarea", "POST /worldmapv2/getareas", "POST /worldmapv2/takeoverquote"]) {
      expect(MAP_TIMELINE_ROUTES.has(route)).toBe(true);
      expect(NOT_REAL_ACTION_ROUTES).toContain(route);
    }
  });

  test("a target in words: a camp, an outpost, a main yard, a camp never attacked", async () => {
    expect(await targetWords(fakeEm([{ x: 120, y: 45, base_type: 1, username: null, owner: 0, name: "", level: 22, type: "tribe", wmid: 11 }]).em, "1")).toBe(
      "cell 120,45, tribe camp Kozu L22",
    );
    expect(
      await targetWords(fakeEm([{ x: 98, y: 31, base_type: 3, username: "Bob", owner: 12, name: "", level: 30, type: "outpost", wmid: 0 }]).em, "1"),
    ).toBe("cell 98,31, outpost of Bob (#12)");
    expect(await targetWords(fakeEm([{ x: 5, y: 6, base_type: 2, username: "Ann", owner: 3, name: "", level: 40, type: "main", wmid: 0 }]).em, "1")).toBe(
      "cell 5,6, main yard of Ann (#3) L40",
    );
    expect(await targetWords(fakeEm([]).em, "22913802242208")).toBe("cell 242,208, tribe camp Abunakki L35");
    expect(await targetWords(fakeEm([]).em, "abc")).toBe("base abc");
    expect(tribeOfWmid(1)).toBe("Legionnaire");
    expect(tribeOfWmid(31)).toBe("Dreadnaut");
    expect(tribeOfWmid(99)).toBeNull();
  });

  test("the same look again within a minute is left out", () => {
    expect(isRepeat(9001, "map areas read: (0,0)", 1_000)).toBe(false);
    expect(isRepeat(9001, "map areas read: (0,0)", 30_000)).toBe(true);
    expect(isRepeat(9001, "map areas read: (10,0)", 31_000)).toBe(false);
    expect(isRepeat(9001, "map areas read: (10,0)", 31_000 + MAP_REPEAT_MS)).toBe(false);
  });
});

describe("a watched player's map moves on the feed", () => {
  const capture = (rows: Record<string, unknown>[] = []) => {
    const published: string[] = [];
    const { em, asked } = fakeEm(rows);
    const deps: WatchFeedDeps = { em: () => em, publish: async (_channel, message) => void published.push(message), secret: "s" };
    return { deps, published, asked };
  };
  const PC = "Mozilla/5.0 (Windows NT 10.0)";

  test("nobody watched: no line and no read", async () => {
    setWatchState(new Map(), false);
    const t = capture();
    noteWatchedMap(7, "POST /worldmapv2/getarea", { kind: "map", words: "map area read at 1,2" }, 1, "203.0.113.9", PC, t.deps);
    await flush();
    expect(t.published).toEqual([]);
    expect(t.asked).toEqual([]);
  });

  test("a look is a map line; an attack start's action line names its target", async () => {
    setWatchState(new Map([[7, 51]]), false);
    const t = capture([{ x: 120, y: 45, base_type: 1, username: null, owner: 0, name: "", level: 22, type: "tribe", wmid: 11 }]);
    noteWatchedMap(7, "POST /worldmapv2/sight", { kind: "map", words: "opened the world map" }, 1_000, "203.0.113.9", PC, t.deps);
    noteWatchedMap(7, "POST /worldmapv2/takeoverquote", { kind: "map", words: "takeover price asked: can take it", baseid: "1" }, 2_000, "203.0.113.9", PC, t.deps);
    noteWatchedAction(7, "POST /api/:apiVersion/bm/base/load", 9_000, "203.0.113.9", PC, "m1", t.deps, {
      kind: "action",
      words: "attack start on a tribe",
      baseid: "1",
    });
    await flush();
    const lines = t.published.map((m) => JSON.parse(m).e);
    expect(lines.map((e: { kind: string; detail: string; at: number }) => [e.at, e.kind, e.detail])).toEqual([
      [1_000, "map", "opened the world map"],
      [2_000, "map", "takeover price asked: can take it: cell 120,45, tribe camp Kozu L22"],
      [9_000, "action", "attack start on a tribe: cell 120,45, tribe camp Kozu L22"],
    ]);
    expect(lines[2].input).toBe("m1");
    setWatchState(new Map(), false);
  });
});
