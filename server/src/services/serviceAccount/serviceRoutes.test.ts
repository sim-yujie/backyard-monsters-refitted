import { afterAll, beforeAll, describe, expect, mock, test } from "bun:test";
import Koa from "koa";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";

import { hashKey, isServiceKey, SERVICE_KEY_HEADER } from "./serviceKey.js";

/**
 * What the limited key opens, asked of the game's real router: every route in
 * `app.routes.ts` is called over HTTP with a good key and nothing else.
 */

const calls: string[] = [];
const em = {
  fork: () => em,
  execute: async (sql: string) => {
    calls.push(sql);
    return [];
  },
};
mock.module("../../server.js", () => ({
  postgres: { em, orm: { em } },
  redis: new Proxy({}, { get: () => async () => null }),
  BASE_URL: "http://127.0.0.1",
  PORT: 0,
}));

const quiet = { trace() {}, debug() {}, info() {}, warn() {}, error() {}, fatal() {} };
const realLogger = await import("../../utils/logger.js");
mock.module("../../utils/logger.js", () => ({ ...realLogger, logger: quiet }));

const KEY = "test-key-that-is-not-real";
const before = process.env.SERVICE_ACCOUNT_KEY_SHA256;

describe("the limited key's reach", () => {
  let server: Server;
  let base = "";
  let routes: { method: string; path: string }[] = [];

  beforeAll(async () => {
    process.env.SERVICE_ACCOUNT_KEY_SHA256 = hashKey(KEY).toString("hex");
    const { default: router } = await import("../../app.routes.js");
    routes = router.stack.flatMap((layer) =>
      layer.methods.filter((method) => method !== "HEAD").map((method) => ({ method, path: String(layer.path) }))
    );
    const app = new Koa();
    app.silent = true;
    app.use(router.routes());
    server = app.listen(0, "127.0.0.1");
    await new Promise((resolve) => server.once("listening", resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(() => {
    server?.close();
    if (before === undefined) delete process.env.SERVICE_ACCOUNT_KEY_SHA256;
    else process.env.SERVICE_ACCOUNT_KEY_SHA256 = before;
  });

  const ask = (route: { method: string; path: string }, headers: Record<string, string>) =>
    fetch(base + route.path.replace(":apiVersion", "v1").replace(/:kind/, "ban").replace(/:[a-zA-Z]+/g, "1"), { method: route.method, headers });

  test("is exactly these addresses", () => {
    const service = routes.filter((route) => route.path.includes("/service")).map(({ method, path }) => `${method} ${path}`);
    expect(service.filter((route) => !route.includes("/admin/")).sort()).toEqual(
      [
        "GET /api/:apiVersion/service/bugreports",
        "GET /api/:apiVersion/service/bugreports/:id",
        "GET /api/:apiVersion/service/bugreports/:id/picture",
        "GET /api/:apiVersion/service/bugreports/:id/screenshot",
        "GET /api/:apiVersion/service/cases",
        "GET /api/:apiVersion/service/cases/:key",
        "GET /api/:apiVersion/service/discord/ideas",
        "GET /api/:apiVersion/service/discord/records",
        "GET /api/:apiVersion/service/discord/records/summary",
        "GET /api/:apiVersion/service/discord/release-check",
        "GET /api/:apiVersion/service/discord/tickets",
        "GET /api/:apiVersion/service/state",
        "POST /api/:apiVersion/service/bugreports/:id/fixed",
        "POST /api/:apiVersion/service/bugreports/:id/reply",
        "POST /api/:apiVersion/service/bugreports/:id/ticket",
        "POST /api/:apiVersion/service/cases/:key/back",
        "POST /api/:apiVersion/service/cases/:key/finding",
        "POST /api/:apiVersion/service/discord/records/:id",
        "POST /api/:apiVersion/service/discord/tickets/:id/critical",
        "POST /api/:apiVersion/service/discord/tickets/:id/finding",
        "POST /api/:apiVersion/service/maintenance",
      ].sort()
    );
  });

  test("the key opens its own address, so the refusals below are about the route", async () => {
    const answer = await ask({ method: "GET", path: "/api/:apiVersion/service/state" }, { [SERVICE_KEY_HEADER]: KEY });
    expect(answer.status).toBe(200);
  });

  test("every dashboard route answers the key with the plain 404, as a header, a session or both", async () => {
    const admin = routes.filter((route) => route.path.includes("/admin"));
    expect(admin.length).toBeGreaterThan(80);
    const wrong: string[] = [];
    for (const route of admin) {
      const tries: Record<string, string>[] = [
        { [SERVICE_KEY_HEADER]: KEY },
        { Authorization: `Bearer ${KEY}` },
        { [SERVICE_KEY_HEADER]: KEY, Authorization: `Bearer ${KEY}` },
      ];
      for (const headers of tries) {
        const answer = await ask(route, headers);
        if (answer.status !== 404 || (await answer.text()) !== "Not Found") wrong.push(`${route.method} ${route.path}: ${answer.status}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  test("its own addresses answer a wrong, missing or unset key with the plain 404, before reading anything", async () => {
    const service = routes.filter((route) => route.path.startsWith("/api/:apiVersion/service"));
    const refused = async (headers: Record<string, string>) => {
      calls.length = 0;
      for (const route of service) {
        const answer = await ask(route, headers);
        expect(`${route.path} ${answer.status} ${await answer.text()}`).toBe(`${route.path} 404 Not Found`);
      }
      expect(calls).toEqual([]);
    };
    await refused({});
    await refused({ [SERVICE_KEY_HEADER]: `${KEY}x` });
    await refused({ Authorization: `Bearer ${KEY}` });
    delete process.env.SERVICE_ACCOUNT_KEY_SHA256;
    await refused({ [SERVICE_KEY_HEADER]: KEY });
    process.env.SERVICE_ACCOUNT_KEY_SHA256 = "not-a-hash";
    await refused({ [SERVICE_KEY_HEADER]: KEY });
  });
});

test("isServiceKey: only the exact key, and never without a hash", () => {
  const hash = hashKey(KEY);
  expect(isServiceKey(KEY, hash)).toBe(true);
  for (const sent of ["", "x", hash.toString("hex"), undefined, [KEY]]) expect(isServiceKey(sent, hash)).toBe(false);
  expect(isServiceKey(KEY, null)).toBe(false);
});
