import { describe, expect, mock, test } from "bun:test";
import { readFileSync } from "node:fs";
import type { Context } from "koa";

/**
 * The one list of routes that count as a real game action (#271): it names
 * only routes that exist, every yard route is placed on one side or the
 * other, and nothing a client sends while it sits still is on it.
 */

mock.module("../../server.js", () => ({ postgres: { em: {} }, redis: {} }));

const { yardRoutes } = await import("../../controllers/yard/index.js");
const {
  NOT_REAL_ACTION_ROUTES,
  NOT_REAL_ACTION_YARD_PATHS,
  REAL_ACTION_ROUTES,
  REAL_ACTION_YARD_PATHS,
  YARD_ROUTE_PREFIX,
  answeredOk,
  isRealActionRequest,
} = await import("./realActions.js");

const routesFile = readFileSync(new URL("../../app.routes.ts", import.meta.url), "utf8");
const friendsFile = readFileSync(new URL("../../controllers/friends/routes.ts", import.meta.url), "utf8");
/** Every POST, PUT and DELETE route mounted, as "METHOD pattern". */
const written = [
  ...[...routesFile.matchAll(/router\.(post|put|delete)\(\s*[`"]([^`"]+)[`"]/g)].map(
    ([, m, p]) => `${m!.toUpperCase()} ${p!.replace("${path}", "")}`
  ),
  ...[...friendsFile.matchAll(/router\.(post|put|delete)\(\s*`\$\{api\}([^`]+)`/g)].map(
    ([, m, p]) => `${m!.toUpperCase()} /api/:apiVersion${p}`
  ),
];
const ctxOf = (method: string, body: unknown = {}) => ({ method, request: { body } }) as unknown as Context;

describe("REAL_ACTION_ROUTES", () => {
  test("every yard route is either a real action or listed as not one, never both", () => {
    const real = new Set(REAL_ACTION_YARD_PATHS);
    const notReal = new Set(NOT_REAL_ACTION_YARD_PATHS);
    for (const { path } of yardRoutes) {
      expect([path, real.has(path) !== notReal.has(path)]).toEqual([path, true]);
    }
    const mounted = new Set(yardRoutes.map(({ path }) => path));
    for (const path of [...real, ...notReal]) expect([path, mounted.has(path)]).toEqual([path, true]);
  });

  test("every other route on it is mounted by app.routes.ts with that method", () => {
    const mounted = new Set(written);
    for (const { method, path } of REAL_ACTION_ROUTES) {
      if (path.startsWith(YARD_ROUTE_PREFIX)) continue;
      const registered = `${method} ${path}`;
      expect([registered, mounted.has(registered)]).toEqual([registered, true]);
    }
  });

  // 3 Nov: players were disconnected while playing, because routes added
  // after #271 (the Inferno, Layout saves, friends) never joined the list.
  test("every write route is either a real action or listed as not one, never both", () => {
    expect(written.length).toBeGreaterThan(60);
    const real = new Set(REAL_ACTION_ROUTES.map(({ method, path }) => `${method} ${path}`));
    const notReal = new Set(NOT_REAL_ACTION_ROUTES);
    for (const route of written) {
      if (route.startsWith(`POST ${YARD_ROUTE_PREFIX}`)) continue;
      expect([route, real.has(route) !== notReal.has(route)]).toEqual([route, true]);
    }
    const mounted = new Set(written);
    for (const route of notReal) expect([route, mounted.has(route)]).toEqual([route, true]);
  });

  test.each([
    ["POST", "/api/:apiVersion/bm/inferno/attack/start"],
    ["POST", "/api/:apiVersion/bm/inferno/transfer"],
    ["POST", "/api/:apiVersion/player/requesttruce"],
    ["POST", "/api/:apiVersion/bm/friends/help"],
    ["POST", "/api/:apiVersion/bm/friends/help/all"],
    ["POST", "/api/:apiVersion/bm/friends/gifts/collect"],
  ])("%s %s is a real action (3 Nov)", (method, route) => {
    expect(isRealActionRequest(ctxOf(method), route)).toBe(true);
  });

  test("mail is like chat; only a truce proposed in a thread counts (owner, 3 Nov)", () => {
    const route = "/api/:apiVersion/player/sendmessage";
    expect(isRealActionRequest(ctxOf("POST", { type: "message" }), route)).toBe(false);
    expect(isRealActionRequest(ctxOf("POST", {}), route)).toBe(false);
    expect(isRealActionRequest(ctxOf("POST", { type: "trucerequest" }), route)).toBe(true);
  });

  // Security review, 3 Nov: writes that change no game state could be
  // repeated by a script to keep a yard safe; they keep the player connected
  // (they are input) but do not renew the protection.
  test.each([
    ["PUT", "/api/:apiVersion/bm/yardplanner/layouts/:slot"],
    ["DELETE", "/api/:apiVersion/bm/yardplanner/layouts/:slot"],
    ["POST", "/api/:apiVersion/bm/yardplanner/savetemplate"],
    ["POST", "/api/:apiVersion/bm/yardplanner/deletetemplate"],
    ["POST", "/api/:apiVersion/player/savebookmarks"],
    ["POST", "/api/:apiVersion/bm/friends/request"],
    ["POST", "/alliance/requestjoin"],
    ["POST", "/alliance/editalliance"],
  ])("%s %s does not renew the protection", (method, route) => {
    expect(isRealActionRequest(ctxOf(method), route)).toBe(false);
  });

  test.each([
    ["POST", "/api/:apiVersion/bm/presence"],
    ["GET", "/api/:apiVersion/bm/maproom1"],
    ["POST", "/worldmapv3/getcells"],
    ["POST", "/worldmapv2/getarea"],
    ["POST", "/worldmapv2/takeoverquote"],
    ["POST", "/base/checkpoint"],
    ["POST", "/base/leave"],
    ["POST", "/base/updatesaved"],
    ["GET", "/api/:apiVersion/bm/notifications/unread"],
    ["POST", "/api/:apiVersion/bm/yard/state"],
    ["POST", "/api/:apiVersion/player/getmessagethread"],
  ])("%s %s is not a real action", (method, route) => {
    expect(isRealActionRequest(ctxOf(method), route)).toBe(false);
  });

  test("a load is one only when it starts an attack", () => {
    for (const route of ["/base/load", "/api/:apiVersion/bm/base/load"]) {
      expect(isRealActionRequest(ctxOf("POST", { type: "build" }), route)).toBe(false);
      expect(isRealActionRequest(ctxOf("POST", { type: "view" }), route)).toBe(false);
      expect(isRealActionRequest(ctxOf("POST", { type: "wmview" }), route)).toBe(false);
      expect(isRealActionRequest(ctxOf("POST", { type: "attack" }), route)).toBe(true);
      expect(isRealActionRequest(ctxOf("POST", { type: "wmattack" }), route)).toBe(true);
    }
  });

  test("an in-game check's answer is one only when it was right (#273)", () => {
    const route = "/api/:apiVersion/bm/presence/check/answer";
    const answered = (body: unknown) => ({ method: "POST", request: { body: {} }, body }) as unknown as Context;
    expect(isRealActionRequest(answered({ error: 0, solved: true }), route)).toBe(true);
    expect(isRealActionRequest(answered({ error: 0, solved: false }), route)).toBe(false);
    expect(isRealActionRequest(answered(undefined), route)).toBe(false);
    expect(isRealActionRequest(ctxOf("POST"), "/api/:apiVersion/bm/presence/check")).toBe(false);
  });

  test("Claim All counts as its single claims do: a quest, bonus or tier, not turning up", () => {
    const answered = (claimed: string[]) =>
      ({ method: "POST", request: { body: {} }, body: { error: 0, report: { claimed } } }) as unknown as Context;
    const quests = `${YARD_ROUTE_PREFIX}quests/claim-all`;
    expect(isRealActionRequest(answered(["login"]), quests)).toBe(false);
    expect(isRealActionRequest(answered(["login", "daily:0"]), quests)).toBe(true);
    const events = `${YARD_ROUTE_PREFIX}events/claim-all`;
    expect(isRealActionRequest(answered(["calendar:x", "weekend", "rookie"]), events)).toBe(false);
    expect(isRealActionRequest(answered(["calendar:x", "tier:x:0"]), events)).toBe(true);
    expect(isRealActionRequest(ctxOf("POST"), events)).toBe(false);
  });

  test("matches the method as well as the route", () => {
    expect(isRealActionRequest(ctxOf("POST"), "/api/:apiVersion/bm/yard/build")).toBe(true);
    expect(isRealActionRequest(ctxOf("GET"), "/api/:apiVersion/bm/yard/build")).toBe(false);
    expect(isRealActionRequest(ctxOf("POST"), undefined)).toBe(false);
  });
});

describe("answeredOk", () => {
  const answer = (status: number, body: unknown) => ({ status, body }) as unknown as Context;

  test("a 2xx answer with no error", () => {
    expect(answeredOk(answer(200, { error: 0 }))).toBe(true);
    expect(answeredOk(answer(200, { ok: true }))).toBe(true);
    expect(answeredOk(answer(204, undefined))).toBe(true);
  });

  test("not a refusal or a failure", () => {
    expect(answeredOk(answer(400, { error: "No" }))).toBe(false);
    expect(answeredOk(answer(500, undefined))).toBe(false);
    expect(answeredOk(answer(200, { error: "Not enough resources" }))).toBe(false);
    expect(answeredOk(answer(200, { error: 1 }))).toBe(false);
  });
});
