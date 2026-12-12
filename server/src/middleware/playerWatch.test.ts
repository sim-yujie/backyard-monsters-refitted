import { describe, expect, test } from "bun:test";
import type { Context } from "koa";

import type { MouseCheckDeps, PressInput } from "../services/watch/mouseCheck.js";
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
  const mouse: [number, PressInput][] = [];
  const fed: [number, string, PressInput][] = [];
  const clicks: [number, boolean][] = [];
  const raiseDeps: MouseCheckDeps = {
    send: async () => 1,
    pending: async () => false,
    raise: async () => undefined,
  };
  let checks = 0;
  const hooks: PlayerWatchHooks = {
    noteMouse: (userid, _at, input) => void mouse.push([userid, input]),
    noteWatched: (userid, route, _at, _ip, _ua, input) => void fed.push([userid, route, input]),
    watched: () => false,
    mouseOn: () => false,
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
  return { hooks, mouse, fed, clicks, checks: () => checks };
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
    await run(t.hooks, ctxOf());
    expect(t.fed[1]).toEqual([7, `POST ${BUILD}`, ""]);
  });

  test("leaves alone what is not a real action, a failed one, a signed-out request and an unknown press", async () => {
    const t = hooksWith({ watched: () => true });
    await run(t.hooks, ctxOf({ querystring: "pi=m0", _matchedRoute: "/api/:apiVersion/bm/yard/state" }));
    await run(t.hooks, ctxOf({ querystring: "pi=m0", body: { error: "Not enough goo" } }));
    await run(t.hooks, ctxOf({ querystring: "pi=m0", authUser: undefined }));
    expect(t.mouse).toEqual([]);
    expect(t.fed).toEqual([]);
    const u = hooksWith();
    await run(u.hooks, ctxOf({ querystring: "pi=zz" }));
    expect(u.mouse).toEqual([]);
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
