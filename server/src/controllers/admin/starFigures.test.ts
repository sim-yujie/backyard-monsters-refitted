import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import Router from "@koa/router";
import type { EntityManager } from "@mikro-orm/postgresql";
import type { Server } from "node:http";
import Koa, { type Context, type Next } from "koa";

import { canEditStars, starEditorEnabled } from "../../config/StarEditorConfig.js";
import { getGameVersion } from "../../config/VersionManifestConfig.js";
import { bodyParsers } from "../../middleware/bodyLimits.js";
import { jsonBodyCompat } from "../../middleware/jsonBody.js";
import { mountAdminStarFigureRoutes } from "./starFigures.js";

/**
 * The star editor is on the local test game only (owner, 4 Dec 2026): on the
 * live server nobody gets the Stars button and its routes answer 404.
 */

const OWNER = 996201;
const LIVE = { ENV: "production", NODE_ENV: "production", ADMIN_USER_IDS: String(OWNER) };
const LOCAL = { ENV: "local", ADMIN_USER_IDS: String(OWNER) };

describe("starEditorEnabled / canEditStars (config/StarEditorConfig.ts)", () => {
  test("on for a local server, without a .env line", () => {
    expect(starEditorEnabled({ ENV: "local" })).toBe(true);
    expect(starEditorEnabled({ ENV: "local", NODE_ENV: "development" })).toBe(true);
    expect(starEditorEnabled({ ENV: "local", STAR_EDITOR: "on" })).toBe(true);
  });

  test("off on the live server, whatever STAR_EDITOR says", () => {
    expect(starEditorEnabled(LIVE)).toBe(false);
    expect(starEditorEnabled({ ...LIVE, STAR_EDITOR: "on" })).toBe(false);
    expect(starEditorEnabled({ ENV: "production" })).toBe(false);
    expect(starEditorEnabled({ ENV: "local", NODE_ENV: "production", STAR_EDITOR: "on" })).toBe(false);
    expect(starEditorEnabled({})).toBe(false);
  });

  test("STAR_EDITOR=off hides it on a local server too", () => {
    expect(starEditorEnabled({ ENV: "local", STAR_EDITOR: "off" })).toBe(false);
    expect(starEditorEnabled({ ENV: "local", STAR_EDITOR: " FALSE " })).toBe(false);
  });

  test("can_edit_stars: the admin on the test game only; never a player, never on live", () => {
    expect(canEditStars(OWNER, LOCAL)).toBe(true);
    expect(canEditStars(12345, LOCAL)).toBe(false);
    expect(canEditStars(OWNER, LIVE)).toBe(false);
    expect(canEditStars(12345, LIVE)).toBe(false);
  });
});

describe("/admin/star-figures", () => {
  const saved = { ENV: process.env.ENV, NODE_ENV: process.env.NODE_ENV, STAR_EDITOR: process.env.STAR_EDITOR };
  const writes: string[] = [];
  const fakeEm = {
    execute: async (sql: string) => {
      if (!/^\s*SELECT/i.test(sql)) writes.push(sql);
      return [];
    },
  } as unknown as EntityManager;
  const fakeOwner = async (ctx: Context, next: Next) => {
    ctx.authUser = { userid: OWNER } as Context["authUser"];
    await next();
  };
  const servers: Server[] = [];

  /** A server with the routes mounted (or not), and a caller for it. */
  const serve = async (enabled: boolean) => {
    const app = new Koa();
    const router = new Router();
    const mounted = mountAdminStarFigureRoutes(router, "/api/:apiVersion/admin", fakeOwner as never, () => fakeEm, enabled);
    app.use(bodyParsers());
    app.use(jsonBodyCompat);
    app.use(router.routes());
    const server = await new Promise<Server>((resolve) => {
      const s = app.listen(0, () => resolve(s));
    });
    servers.push(server);
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;
    const url = `http://127.0.0.1:${port}/api/${getGameVersion() ?? "v"}/admin/star-figures`;
    const call = async (body?: unknown) => {
      const response = await fetch(url, {
        method: body ? "POST" : "GET",
        headers: { "Content-Type": "application/json" },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      return response.status;
    };
    return { mounted, call };
  };

  const setEnv = (env: Record<string, string | undefined>) => {
    for (const [key, value] of Object.entries(env)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };

  beforeAll(() => writes.splice(0));
  afterEach(() => setEnv(saved));
  afterAll(() => {
    for (const server of servers) server.close();
  });

  test("live: not mounted, so GET and POST answer 404 and nothing is saved", async () => {
    setEnv({ ENV: "production", NODE_ENV: "production", STAR_EDITOR: undefined });
    const { mounted, call } = await serve(starEditorEnabled());
    expect(mounted).toBe(false);
    expect(await call()).toBe(404);
    expect(await call({ id: "pokey", reset: true })).toBe(404);
    expect(writes).toEqual([]);
  });

  test("mounted but the switch is off when called: still 404 and nothing saved", async () => {
    const { mounted, call } = await serve(true);
    expect(mounted).toBe(true);
    setEnv({ ENV: "production", NODE_ENV: "production" });
    expect(await call()).toBe(404);
    expect(await call({ id: "pokey", reset: true })).toBe(404);
    expect(writes).toEqual([]);
  });

  test("local test game: works as before", async () => {
    setEnv({ ENV: "local", NODE_ENV: undefined, STAR_EDITOR: undefined });
    const { mounted, call } = await serve(starEditorEnabled());
    expect(mounted).toBe(true);
    expect(await call()).toBe(200);
    expect(await call({ nonsense: true })).toBe(400);
  });
});
