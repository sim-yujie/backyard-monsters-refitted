import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { configure, reset, type LogRecord } from "@logtape/logtape";
import type { Context } from "koa";
import { requestLogLine, requestLogging } from "./requestLogging.js";

/**
 * The http request log line (`bymr.http`, "{method} {url} {status} -
 * {responseTime} ms") carries the signed-in player's `userid` (17 Dec 2026),
 * read after the response from what `verifyUserAuth` set; a request without
 * one logs no `userid`. The other fields are LogTape's "structured-common".
 */

const ctxOf = (over: Record<string, unknown> = {}) =>
  ({
    method: "POST",
    url: "/api/V/bm/yard/hatchery/outposts?x=1",
    path: "/api/V/bm/yard/hatchery/outposts",
    status: 200,
    ip: "10.0.0.5",
    response: { length: 42 },
    get: () => "",
    set: () => {},
    ...over,
  }) as unknown as Context;

describe("requestLogLine", () => {
  test("a signed-in request names its player", () => {
    expect(requestLogLine(ctxOf({ authUser: { userid: 2503 } }), 12)).toEqual({
      method: "POST",
      url: "/api/V/bm/yard/hatchery/outposts?x=1",
      path: "/api/V/bm/yard/hatchery/outposts",
      status: 200,
      responseTime: 12,
      contentLength: 42,
      remoteAddr: "10.0.0.5",
      userid: 2503,
    });
  });

  test("a request without a player logs no userid", () => {
    const line = requestLogLine(ctxOf(), 3);
    expect("userid" in line).toBe(false);
    expect(line.status).toBe(200);
  });
});

describe("the request logger", () => {
  const records: LogRecord[] = [];
  beforeAll(async () => {
    await configure({
      reset: true,
      sinks: { memory: (record) => records.push(record) },
      loggers: [
        { category: ["bymr", "http"], lowestLevel: "debug", sinks: ["memory"] },
        { category: ["logtape", "meta"], lowestLevel: "error", sinks: [] },
      ],
    });
  });
  afterAll(async () => {
    await reset();
  });

  test("writes the userid the auth step set while the request ran", async () => {
    const ctx = ctxOf() as Context & { authUser?: { userid: number } };
    await requestLogging(ctx as never, async () => {
      // `verifyUserAuth`, further down the chain.
      ctx.authUser = { userid: 2503 } as never;
    });
    const line = records.at(-1)!;
    expect(line.category).toEqual(["bymr", "http"]);
    expect(line.properties).toMatchObject({ method: "POST", status: 200, userid: 2503 });
    expect(line.rawMessage).toBe("{method} {url} {status} - {responseTime} ms");
  });
});
