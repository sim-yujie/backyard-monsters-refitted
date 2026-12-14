import { describe, expect, test } from "bun:test";
import type { EntityManager } from "@mikro-orm/postgresql";

import { MOUSE_CHECK, mouseDayKey, observeMouseClick, pastMouseLine, pressInputOf, type MouseCheckDeps } from "./mouseCheck.js";
import { MouseCounter, flushMouseCounts, mouseWhy, noteMousePress, startMouseCounts } from "./mouseCounts.js";
import { noteWatchedAction, noteWatchedAttack, watchHash, type WatchFeedDeps } from "./watchFeed.js";
import { WATCH_FEED_CHANNEL, setWatchState, watchIdOf } from "./watchState.js";
import { mintWatchTicket, redeemWatchTicket } from "./watchTicket.js";

/**
 * Player watch and the mouse signal, without a database or Redis: the
 * counts, the check's line (and its once-a-day raise), the feed lines a
 * watched player makes, and the socket tickets.
 */

/** A Redis stand-in for the commands these use. */
const memoryRedis = () => {
  const hashes = new Map<string, Map<string, string>>();
  const strings = new Map<string, string>();
  const send = async (command: string, args: string[]): Promise<unknown> => {
    const [key = "", field = "", value = ""] = args;
    const hash = hashes.get(key) ?? new Map<string, string>();
    hashes.set(key, hash);
    switch (command) {
      case "HINCRBY": {
        const next = Number(hash.get(field) ?? 0) + Number(value);
        hash.set(field, String(next));
        return next;
      }
      case "HGET":
        return hash.get(field) ?? null;
      case "HSETNX":
        if (hash.has(field)) return 0;
        hash.set(field, value);
        return 1;
      case "EXPIRE":
        return 1;
      case "SET":
        strings.set(key, field);
        return "OK";
      case "GETDEL": {
        const got = strings.get(key) ?? null;
        strings.delete(key);
        return got;
      }
      default:
        throw new Error(`unexpected ${command}`);
    }
  };
  return { send, hashes };
};

describe("the press a request carries", () => {
  test("only m1, m0 and t are read", () => {
    expect(pressInputOf("m1")).toBe("m1");
    expect(pressInputOf("m0")).toBe("m0");
    expect(pressInputOf("t")).toBe("t");
    expect(pressInputOf("x")).toBe("");
    expect(pressInputOf(["m1", "m0"])).toBe("");
    expect(pressInputOf(undefined)).toBe("");
  });
});

describe("the mouse counts", () => {
  test("add clicks, still clicks and taps per account and day", () => {
    const counter = new MouseCounter();
    const day1 = Date.parse("2031-03-10T10:00:00Z");
    const day2 = Date.parse("2031-03-11T00:00:01Z");
    counter.note(7, day1, "m1");
    counter.note(7, day1, "m0");
    counter.note(7, day1, "m0");
    counter.note(7, day1, "t");
    counter.note(7, day1, "");
    counter.note(7, day2, "m0");
    counter.note(8, day1, "t");
    const rows = counter.take();
    const none = { unsigned: 0, oldpage: 0, nopress: 0 };
    expect(rows).toContainEqual({ day: "2031-03-10", userid: 7, clicks: 3, still: 2, taps: 1, ...none });
    expect(rows).toContainEqual({ day: "2031-03-11", userid: 7, clicks: 1, still: 1, taps: 0, ...none });
    expect(rows).toContainEqual({ day: "2031-03-10", userid: 8, clicks: 0, still: 0, taps: 1, ...none });
    expect(counter.take()).toEqual([]);
  });

  test("add no-note actions (and old tabs' apart) and the game's no-press writes, never as clicks", () => {
    const counter = new MouseCounter();
    const day = Date.parse("2031-03-10T10:00:00Z");
    for (let i = 0; i < 25; i++) counter.note(9, day, "unsigned");
    counter.note(9, day, "oldpage");
    counter.note(9, day, "n");
    counter.note(9, day, "n");
    expect(counter.take()).toEqual([{ day: "2031-03-10", userid: 9, clicks: 0, still: 0, taps: 0, unsigned: 25, oldpage: 1, nopress: 2 }]);
  });

  test("the server's counter flushes after an empty flush too (an empty one ends at once)", async () => {
    const written: unknown[] = [];
    const em = { getConnection: () => ({ execute: async (_sql: string, params: unknown[]) => void written.push(params) }) } as unknown as EntityManager;
    const stop = startMouseCounts(() => em);
    await flushMouseCounts();
    noteMousePress(7, Date.parse("2031-03-10T10:00:00Z"), "m0");
    await flushMouseCounts();
    expect(written.length).toBe(1);
    noteMousePress(7, Date.parse("2031-03-10T10:00:00Z"), "m1");
    await stop();
    expect(written.length).toBe(2);
    // Stopped: nothing counted any more.
    noteMousePress(7, 1, "m0");
    await flushMouseCounts();
    expect(written.length).toBe(2);
  });

  test("say the day in words", () => {
    expect(mouseWhy({ userid: 1, clicks: 1200, still: 1140, taps: 0 })).toBe(
      "1,200 PC clicks, 95% with no mouse movement just before",
    );
    expect(mouseWhy({ userid: 1, clicks: 40, still: 2, taps: 9 })).toContain("9 touch taps, not judged");
  });
});

describe("the mouse check (switch on)", () => {
  const line = { minClicks: 4, stillShare: 0.75 };
  const depsWith = (pending = false) => {
    const redis = memoryRedis();
    const raised: string[] = [];
    const deps: MouseCheckDeps = {
      send: redis.send,
      pending: async () => pending,
      raise: async (_userid, trigger) => void raised.push(`${trigger.rule}: ${trigger.detail}`),
    };
    return { deps, raised, redis };
  };
  const at = Date.parse("2031-03-10T10:00:00Z");

  test("the placeholder line is a real line", () => {
    expect(MOUSE_CHECK.minClicks).toBeGreaterThan(0);
    expect(MOUSE_CHECK.stillShare).toBeGreaterThan(0);
    expect(MOUSE_CHECK.stillShare).toBeLessThanOrEqual(1);
    expect(pastMouseLine(4, 3, line)).toBe(true);
    expect(pastMouseLine(4, 2, line)).toBe(false);
    expect(pastMouseLine(3, 3, line)).toBe(false);
  });

  test("raises the picture check once a day past the line", async () => {
    const { deps, raised, redis } = depsWith();
    const results: boolean[] = [];
    for (const moved of [false, false, true, false, false, false]) results.push(await observeMouseClick(deps, 7, moved, at, line));
    expect(results).toEqual([false, false, false, true, false, false]);
    expect(raised).toEqual(["mouse: 3 of 4 PC clicks today with no mouse movement just before"]);
    expect(redis.hashes.get(mouseDayKey("2031-03-10", 7))?.get("r")).toBe("1");
  });

  test("not while a check already waits, and never for a player who moves the mouse", async () => {
    const waiting = depsWith(true);
    for (let i = 0; i < 6; i++) await observeMouseClick(waiting.deps, 7, false, at, line);
    expect(waiting.raised).toEqual([]);
    const mover = depsWith();
    for (let i = 0; i < 50; i++) await observeMouseClick(mover.deps, 7, true, at, line);
    expect(mover.raised).toEqual([]);
  });
});

describe("a watched player's feed", () => {
  const capture = () => {
    const published: [string, string][] = [];
    const stored: unknown[][] = [];
    const em = { execute: async (_sql: string, params: unknown[]) => void stored.push(params) } as unknown as EntityManager;
    const deps: WatchFeedDeps = {
      em: () => em,
      publish: async (channel, message) => void published.push([channel, message]),
      secret: "s",
    };
    return { deps, published, stored };
  };

  test("nobody watched: nothing", () => {
    setWatchState(new Map(), false);
    const t = capture();
    noteWatchedAction(7, "POST /x", 1, "203.0.113.9", "Mozilla/5.0 (Windows NT 10.0)", "m1", t.deps);
    noteWatchedAttack(7, "Raider", 1, t.deps);
    expect(t.published).toEqual([]);
    expect(t.stored).toEqual([]);
  });

  test("a watched player's action is pushed and stored, with hashed device and network", async () => {
    setWatchState(new Map([[7, 41]]), false);
    expect(watchIdOf(7)).toBe(41);
    const t = capture();
    noteWatchedAction(7, "POST /api/:apiVersion/bm/yard/build", 1000, "203.0.113.9", "Mozilla/5.0 (iPhone; Mobile)", "t", t.deps);
    noteWatchedAttack(7, "Raider", 2000, t.deps);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(t.published.map(([channel]) => channel)).toEqual([WATCH_FEED_CHANNEL, WATCH_FEED_CHANNEL]);
    const first = JSON.parse(t.published[0]![1]);
    expect(first).toMatchObject({ u: 7, w: 41, e: { at: 1000, kind: "action", device: "phone", input: "t", detail: "yard build" } });
    expect(first.e.dev).toBe(watchHash("s", 41, "d", "203.0.113.9|Mozilla/5.0 (iPhone; Mobile)"));
    expect(first.e.net).toBe(watchHash("s", 41, "n", "203.0.113.9"));
    expect(first.e.dev).toMatch(/^[0-9a-f]{12}$/);
    expect(JSON.stringify(first)).not.toContain("203.0.113.9");
    expect(JSON.parse(t.published[1]![1])).toMatchObject({ e: { kind: "attacked", detail: "Raider" } });
    expect(t.stored.length).toBe(2);
    // Another watch gives other hashes.
    expect(watchHash("s", 42, "n", "203.0.113.9")).not.toBe(first.e.net);
    setWatchState(new Map(), false);
  });
});

describe("the socket tickets", () => {
  test("work once, and refuse anything else", async () => {
    const { send } = memoryRedis();
    const ticket = await mintWatchTicket(send, 1, 7);
    expect(await redeemWatchTicket(send, ticket)).toEqual({ admin: 1, userid: 7 });
    expect(await redeemWatchTicket(send, ticket)).toBeNull();
    expect(await redeemWatchTicket(send, "short")).toBeNull();
    expect(await redeemWatchTicket(send, "a".repeat(30))).toBeNull();
  });
});
