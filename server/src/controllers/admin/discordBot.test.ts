import Router from "@koa/router";
import { describe, expect, mock, test } from "bun:test";

/** The Discord bot's dashboard addresses: owner only, and what they refuse. The rest is `services/discordBot/bot.db.test.ts`. */

mock.module("../../server.js", () => ({ postgres: {}, redis: {} }));

const { mountAdminDiscordBotRoutes } = await import("./discordBot.js");

const off = { config: null, off: "not set up (DISCORD_BOT_TOKEN is empty)" } as const;

const mounted = () => {
  const guard = Object.assign(async () => undefined, { theGuard: true });
  const router = new Router();
  const em = { execute: async () => [], transactional: async (run: (tx: unknown) => unknown) => run(em) };
  mountAdminDiscordBotRoutes(router, "/admin", guard as never, {
    em: () => em as never,
    redis: { send: async () => null },
    announce: async () => undefined,
    setup: () => off,
  });
  return { router, guard };
};

const call = async (method: string, path: string, id: string | undefined, body: unknown) => {
  const { router } = mounted();
  const layer = router.stack.find((one) => one.methods.includes(method) && one.path === path)!;
  const ctx = { params: { id }, query: {}, request: { body }, set: () => undefined, authUser: { userid: 1 } } as any;
  await layer.stack.at(-1)!(ctx, async () => undefined);
  return ctx as { status: number; body: { reason?: string } };
};

describe("the Discord bot's dashboard addresses", () => {
  test("every one passes the owner's guard first", () => {
    const { router, guard } = mounted();
    expect(router.stack).toHaveLength(7);
    for (const layer of router.stack) expect(layer.stack).toContain(guard as never);
  });

  test("refuses anything but on or off, a known tag, and a Discord id", async () => {
    expect(await call("POST", "/admin/discordbot", undefined, { on: "maybe" })).toMatchObject({ status: 400 });
    const tag = "/admin/discordbot/suggestions/:id/tag";
    expect(await call("POST", tag, "../1", { status: "planned" })).toMatchObject({ status: 404 });
    expect(await call("POST", tag, "1", { status: "Chat" })).toMatchObject({ status: 400, body: { reason: "badStatus" } });
    expect(await call("POST", tag, "1", { status: "planned" })).toMatchObject({ status: 409, body: { reason: "notSetUp" } });
    expect(await call("POST", "/admin/discordbot/suggestions/:id/apart", "1", {})).toMatchObject({ status: 409, body: { reason: "alone" } });
  });

  test("the record of ideas answers with its figures and one page, whatever was asked", async () => {
    const path = "/admin/discordbot/records";
    const { router, guard } = mounted();
    const layer = router.stack.find((one) => one.path === path)!;
    expect(layer.stack.indexOf(guard as never)).toBeLessThan(layer.stack.length - 1);
    for (const query of [{}, { outcome: "built", offset: "100" }, { outcome: "'; DROP", offset: "-1" }]) {
      const ctx = { params: {}, query, set: () => undefined, authUser: { userid: 1 } } as any;
      await layer.stack.at(-1)!(ctx, async () => undefined);
      expect(ctx).toMatchObject({ status: 200, body: { error: 0, records: [], more: false } });
    }
  });
});
