import { describe, expect, test } from "bun:test";
import type { Context } from "koa";

import { PlayRecorder } from "../services/suspicious/recorder.js";
import { playTracker } from "./playTracker.js";

/**
 * The Suspicious play middleware: a signed-in request and its real action
 * are counted, a signed-out 401 is counted as signed out, and CORS
 * preflights and the `/connection` health check are never counted.
 */

const ctxOf = (over: Record<string, unknown>): Context =>
  ({
    method: "GET",
    path: "/api/v1.0.0/bm/yard/state",
    ip: "203.0.113.9",
    status: 200,
    body: { error: 0 },
    get: (name: string) => (name === "user-agent" ? "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0" : ""),
    ...over,
  }) as unknown as Context;

const run = async (recorder: PlayRecorder, ctx: Context) => {
  await playTracker(() => recorder)(ctx, async () => {});
};

describe("the Suspicious play middleware", () => {
  test("counts a signed-in request and its real action", async () => {
    const recorder = new PlayRecorder("s");
    await run(
      recorder,
      ctxOf({ method: "POST", path: "/api/v1.0.0/bm/yard/bank", authUser: { userid: 7 }, _matchedRoute: "/api/:apiVersion/bm/yard/bank" }),
    );
    const [row] = recorder.take().accounts;
    expect(row).toMatchObject({ userid: 7, requests: 1, actions: 1 });
  });

  test("a refused action is a request but not an action", async () => {
    const recorder = new PlayRecorder("s");
    await run(
      recorder,
      ctxOf({ method: "POST", authUser: { userid: 7 }, _matchedRoute: "/api/:apiVersion/bm/yard/bank", body: { error: "no" } }),
    );
    expect(recorder.take().accounts[0]).toMatchObject({ requests: 1, actions: 0 });
  });

  test("counts a signed-out 401 in the day's signed-out totals", async () => {
    const recorder = new PlayRecorder("s");
    await run(recorder, ctxOf({ status: 401, path: "/api/v1.0.0/bm/yard/quests/state" }));
    const batch = recorder.take();
    expect(batch.accounts).toHaveLength(0);
    expect(batch.signedOut[0]).toMatchObject({ client: "(all)", requests: 1, unauth: 1 });
  });

  test("never counts a CORS preflight or the health check", async () => {
    const recorder = new PlayRecorder("s");
    await run(recorder, ctxOf({ method: "OPTIONS", status: 204 }));
    await run(recorder, ctxOf({ path: "/connection" }));
    const batch = recorder.take();
    expect(batch.accounts).toHaveLength(0);
    expect(batch.signedOut).toHaveLength(0);
  });
});
