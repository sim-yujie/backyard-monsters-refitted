import { describe, expect, test } from "bun:test";
import type { Context } from "koa";

import type { MouseCheckDeps, PressInput } from "../services/watch/mouseCheck.js";
import type { CountedNote } from "../services/watch/mouseCounts.js";
import { OLD_PAGE_GRACE_MS, PageSorter, type NoteSinceStore } from "../services/watch/noNote.js";
import { playerWatchTracker, type PlayerWatchHooks } from "./playerWatch.js";

/**
 * Player watch's middleware: a real action's press (`?pi=`) is counted, a
 * watched player's real action goes on the feed, the mouse check runs only
 * with its switch on, and anything else (no press, not a real action, a
 * failed one, signed out) costs nothing.
 */

const BUILD = "/api/:apiVersion/bm/yard/build";
const PC = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0";

const ctxOf = (over: Record<string, unknown> = {}): Context => {
  const querystring = (over.querystring as string | undefined) ?? "";
  const query = Object.fromEntries(new URLSearchParams(querystring));
  return {
    method: "POST",
    path: "/api/v1.0.0/bm/yard/build",
    ip: "203.0.113.9",
    status: 200,
    body: { error: 0 },
    authUser: { userid: 7 },
    _matchedRoute: BUILD,
    request: { body: {} },
    get: (name: string) => (name === "user-agent" ? PC : ""),
    ...over,
    querystring,
    query,
  } as unknown as Context;
};

const hooksWith = (over: Partial<PlayerWatchHooks> = {}) => {
  const mouse: [number, CountedNote][] = [];
  const learnt: (string | null)[] = [];
  const fed: [number, string, PressInput, string?][] = [];
  const maps: [number, string, string][] = [];
  const clicks: [number, boolean][] = [];
  const lines: [string, Record<string, unknown>][] = [];
  const raiseDeps: MouseCheckDeps = {
    send: async () => 1,
    pending: async () => false,
    raise: async () => undefined,
  };
  let checks = 0;
  const hooks: PlayerWatchHooks = {
    noteMouse: (userid, _at, input) => void mouse.push([userid, input]),
    learnBuild: (build) => void learnt.push(build),
    sortNoNote: (build) => (build === "old" ? "oldpage" : "unsigned"),
    noteWatched: (userid, route, _at, _ip, _ua, input, _into, map) =>
      void fed.push(map ? [userid, route, input, map.words] : [userid, route, input]),
    noteMap: (userid, route, map) => void maps.push([userid, route, map.words]),
    watched: () => false,
    mouseOn: () => false,
    logLine: (message, properties) => void lines.push([message, properties]),
    mouseCheck: async () => {
      checks++;
      return {
        ...raiseDeps,
        send: async (command, args) => {
          if (command === "HINCRBY" && args[1] === "c") clicks.push([7, true]);
          return 1;
        },
      };
    },
    ...over,
  };
  return { hooks, mouse, fed, maps, clicks, learnt, lines, checks: () => checks };
};

const run = async (hooks: PlayerWatchHooks, ctx: Context) => {
  await playerWatchTracker(hooks)(ctx, async () => {});
  // Let the mouse check's promise run.
  await new Promise((resolve) => setTimeout(resolve, 0));
};

describe("player watch's middleware", () => {
  test("counts a real action's mouse press", async () => {
    const t = hooksWith();
    await run(t.hooks, ctxOf({ querystring: "pb=abc&pi=m0" }));
    expect(t.mouse).toEqual([[7, "m0"]]);
    expect(t.fed).toEqual([]);
    expect(t.checks()).toBe(0);
  });

  test("counts a touch, and never sends it to the mouse check", async () => {
    const t = hooksWith({ mouseOn: () => true });
    await run(t.hooks, ctxOf({ querystring: "pi=t" }));
    expect(t.mouse).toEqual([[7, "t"]]);
    expect(t.checks()).toBe(0);
  });

  test("runs the mouse check only while its switch is on", async () => {
    const t = hooksWith({ mouseOn: () => true });
    await run(t.hooks, ctxOf({ querystring: "pi=m1" }));
    expect(t.checks()).toBe(1);
    expect(t.clicks.length).toBe(1);
  });

  test("puts a watched player's real action on the feed, with its press", async () => {
    const t = hooksWith({ watched: (userid) => userid === 7 });
    await run(t.hooks, ctxOf({ querystring: "pi=m1" }));
    expect(t.fed).toEqual([[7, `POST ${BUILD}`, "m1"]]);
    // Without a press too (a keyboard, or a client before this one).
    await run(t.hooks, ctxOf({ querystring: "pi=n" }));
    expect(t.fed[1]).toEqual([7, `POST ${BUILD}`, ""]);
    await run(t.hooks, ctxOf());
    expect(t.fed[2]).toEqual([7, `POST ${BUILD}`, ""]);
  });

  test("leaves alone what is not a real action, a failed one, a signed-out request and an unknown press", async () => {
    const t = hooksWith({ watched: () => true });
    await run(t.hooks, ctxOf({ querystring: "pi=m0", _matchedRoute: "/api/:apiVersion/bm/yard/state" }));
    await run(t.hooks, ctxOf({ querystring: "pi=m0", body: { error: "Not enough goo" } }));
    await run(t.hooks, ctxOf({ querystring: "pi=m0", authUser: undefined }));
    expect(t.mouse).toEqual([]);
    expect(t.fed).toEqual([]);
  });

  test("counts a real action with no note, sorted by its page build; a note the game never sends is no note", async () => {
    const t = hooksWith();
    await run(t.hooks, ctxOf({ querystring: "pb=new1" }));
    await run(t.hooks, ctxOf({ querystring: "pb=old" }));
    await run(t.hooks, ctxOf());
    await run(t.hooks, ctxOf({ querystring: "pi=zz" }));
    expect(t.mouse).toEqual([
      [7, "unsigned"],
      [7, "oldpage"],
      [7, "unsigned"],
      [7, "unsigned"],
    ]);
  });

  test("counts the game's own no-press writes (keys, timers) apart, and learns their build", async () => {
    const t = hooksWith({ mouseOn: () => true });
    await run(t.hooks, ctxOf({ querystring: "pb=new1&pi=n" }));
    expect(t.mouse).toEqual([[7, "n"]]);
    expect(t.learnt).toEqual(["new1"]);
    // Never judged by the mouse check.
    expect(t.checks()).toBe(0);
    // A write that is not a real action still teaches the build.
    await run(t.hooks, ctxOf({ querystring: "pb=new2&pi=n", _matchedRoute: "/api/:apiVersion/bm/yard/state" }));
    expect(t.learnt).toEqual(["new1", "new2"]);
    expect(t.mouse.length).toBe(1);
  });

  test("a read (GET) is never a no-note action", async () => {
    const t = hooksWith();
    await run(t.hooks, ctxOf({ method: "GET" }));
    expect(t.mouse).toEqual([]);
  });

  test("a watched player's map looks go on the feed as map lines, never as real actions", async () => {
    const t = hooksWith({ watched: () => true });
    await run(t.hooks, ctxOf({ _matchedRoute: "/worldmapv2/getarea", path: "/worldmapv2/getarea", request: { body: { x: "120", y: "40" } } }));
    await run(t.hooks, ctxOf({ _matchedRoute: "/worldmapv2/takeoverquote", request: { body: { baseid: "2291380212345" } }, body: { error: 0, eligible: false, reason: "notDestroyed" } }));
    expect(t.maps).toEqual([
      [7, "POST /worldmapv2/getarea", "map area read at 120,40"],
      [7, "POST /worldmapv2/takeoverquote", "takeover price asked: refused (not destroyed yet)"],
    ]);
    expect(t.fed).toEqual([]);
  });

  test("an attack start and a takeover carry their target words on the action line", async () => {
    const t = hooksWith({ watched: () => true });
    await run(t.hooks, ctxOf({ _matchedRoute: "/api/:apiVersion/bm/base/load", querystring: "pi=m1", request: { body: { type: "wmattack", baseid: "2291380212345" } } }));
    await run(t.hooks, ctxOf({ _matchedRoute: "/worldmapv2/takeoverCell", querystring: "pi=m1", request: { body: { baseid: "2291380212345" } } }));
    expect(t.fed).toEqual([
      [7, "POST /api/:apiVersion/bm/base/load", "m1", "attack start on a tribe"],
      [7, "POST /worldmapv2/takeoverCell", "m1", "takeover taken"],
    ]);
    expect(t.maps).toEqual([]);
  });

  test("an unwatched player's map looks cost nothing and go nowhere", async () => {
    const t = hooksWith();
    await run(t.hooks, ctxOf({ _matchedRoute: "/worldmapv2/getarea", request: { body: { x: "1", y: "2" } } }));
    await run(t.hooks, ctxOf({ _matchedRoute: "/worldmapv2/sight" }));
    expect(t.maps).toEqual([]);
    expect(t.fed).toEqual([]);
  });

  test("a refused map read is not on the timeline", async () => {
    const t = hooksWith({ watched: () => true });
    await run(t.hooks, ctxOf({ _matchedRoute: "/worldmapv2/sight", status: 429, body: { error: "slow down" } }));
    expect(t.maps).toEqual([]);
  });

  test("never throws", async () => {
    const t = hooksWith({
      noteMouse: () => {
        throw new Error("boom");
      },
    });
    await run(t.hooks, ctxOf({ querystring: "pi=m0" }));
  });
});

describe("sorting a no-note action by its page (an old tab is never counted against anyone)", () => {
  const store = (stored: number | null = null): NoteSinceStore & { value: () => number | null } => {
    let value = stored;
    return {
      claim: async (now) => (value ??= now),
      read: async () => value,
      value: () => value,
    };
  };
  const T = Date.parse("2031-03-10T10:00:00Z");
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

  test("before any page sends notes, every named build is an old tab; no build at all is not", () => {
    const sorter = new PageSorter(store());
    expect(sorter.sort("abc", T)).toBe("oldpage");
    expect(sorter.sort(null, T)).toBe("unsigned");
  });

  test("a build seen with the game's n note is a new page: its no-note actions count", async () => {
    const s = store();
    const sorter = new PageSorter(s);
    sorter.learn("new1", T);
    await settle();
    expect(s.value()).toBe(T);
    expect(sorter.noteSince).toBe(T);
    expect(sorter.sort("new1", T + 1)).toBe("unsigned");
    // Another build in the two weeks after: an old tab.
    expect(sorter.sort("old1", T + OLD_PAGE_GRACE_MS - 1)).toBe("oldpage");
    // After them, no old tab is left: it counts.
    expect(sorter.sort("old1", T + OLD_PAGE_GRACE_MS)).toBe("unsigned");
  });

  test("a restarted server reads when notes started, and keeps the first", async () => {
    const s = store(T - OLD_PAGE_GRACE_MS);
    const sorter = new PageSorter(s);
    await sorter.load();
    expect(sorter.sort("whatever", T)).toBe("unsigned");
    sorter.learn("new2", T);
    await settle();
    expect(s.value()).toBe(T - OLD_PAGE_GRACE_MS);
  });

  test("a store that fails leaves every unknown build an old tab", async () => {
    const sorter = new PageSorter({
      claim: async () => {
        throw new Error("down");
      },
      read: async () => {
        throw new Error("down");
      },
    });
    await sorter.load();
    sorter.learn("new1", T);
    await settle();
    expect(sorter.sort("other", T + 100 * OLD_PAGE_GRACE_MS)).toBe("oldpage");
    expect(sorter.sort("new1", T)).toBe("unsigned");
  });

  test("the no-press log (patch 11.8): an unpressed real action or camp open is one line, every Repeat one more", async () => {
    const t = hooksWith();
    // A pressed build and a read cost nothing; an unpressed build is one line with its trail.
    await run(t.hooks, ctxOf({ querystring: "pi=m1" }));
    await run(t.hooks, ctxOf({ method: "GET", querystring: "" }));
    await run(t.hooks, ctxOf({ querystring: "pi=n&pa=15000&ph=15002&pk=m0&ka=40" }));
    // A camp's card opened by the minimap's keys asks for its Repeat plan (not a real action, logged all the same).
    const PLAN = "/worldmapv2/autoattackplan";
    await run(t.hooks, ctxOf({ _matchedRoute: PLAN, querystring: "pi=n&ka=12&os=minimap&ov=k&oa=30" }));
    // An unpressed map read is not logged.
    await run(t.hooks, ctxOf({ _matchedRoute: "/worldmapv2/getarea", querystring: "pi=n" }));
    expect(t.lines.map(([message]) => message)).toEqual(["no-press", "no-press"]);
    expect(t.lines[0]![1]).toMatchObject({ userid: 7, route: BUILD, note: "n", ok: true, pressAgeMs: 15000, pressHeardMs: 15002, pressKind: "m0", keyAgeMs: 40, openSource: null });
    expect(t.lines[1]![1]).toMatchObject({ route: PLAN, openSource: "minimap", openVia: "k", openAgeMs: 30, pressAgeMs: null });

    // A pressed Repeat: its start only; an unpressed one: its start and a no-press line.
    t.lines.length = 0;
    const REPEAT = "/worldmapv2/autoattack";
    const repeat = { _matchedRoute: REPEAT, request: { body: { baseid: "123" } } };
    await run(t.hooks, ctxOf({ ...repeat, querystring: "pi=m1&pa=200&ph=201&pk=m1&os=bookmark&ov=p&oa=4000" }));
    await run(t.hooks, ctxOf({ ...repeat, querystring: "pi=n&os=bookmark&ov=k&oa=9000", status: 409, body: { error: "x" } }));
    expect(t.lines.map(([message]) => message)).toEqual(["repeat-start", "repeat-start", "no-press"]);
    expect(t.lines[0]![1]).toMatchObject({ userid: 7, note: "m1", ok: true, status: 200, baseid: "123", pressAgeMs: 200, openSource: "bookmark", openVia: "p" });
    expect(typeof t.lines[0]![1].startedAt).toBe("string");
    expect(t.lines[0]![1].tookMs).toBeGreaterThanOrEqual(0);
    expect(t.lines[1]![1]).toMatchObject({ note: "n", ok: false, status: 409, openVia: "k", openAgeMs: 9000 });
    expect(t.lines[2]![1]).toMatchObject({ route: REPEAT, note: "n", ok: false });
  });
});
