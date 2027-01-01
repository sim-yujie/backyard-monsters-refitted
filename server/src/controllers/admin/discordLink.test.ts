import Router from "@koa/router";
import { describe, expect, mock, test } from "bun:test";

import { FAKE_KEYS } from "../../testing/fakeDiscordLink.js";

/** "Connect Discord" on the dashboard: owner only, and never a key. The flow is `services/discordLink/link.db.test.ts`. */

mock.module("../../server.js", () => ({ postgres: {}, redis: { publish: async () => 0 } }));

const { discordLinkPanel, mountAdminDiscordLinkRoutes } = await import("./discordLink.js");
const { discordLinkSetup } = await import("../../config/DiscordLinkConfig.js");

const em = { execute: async () => [{ on: null, updated_at: null, linked: "2", paid: "3", shiny: "300" }] } as never;

describe("Connect Discord's dashboard addresses", () => {
  test("all pass the owner's guard first, and only on or off is taken", async () => {
    const guard = Object.assign(async () => undefined, { theGuard: true });
    const router = new Router();
    mountAdminDiscordLinkRoutes(router, "/admin", guard as never, () => em);
    expect(router.stack).toHaveLength(3);
    for (const layer of router.stack) expect(layer.stack).toContain(guard as never);
    const ctx = { request: { body: { on: "maybe" } }, set: () => undefined, authUser: { userid: 1 } } as any;
    await router.stack[1]!.stack.at(-1)!(ctx, async () => undefined);
    expect(ctx).toMatchObject({ status: 400, body: { reason: "badChange" } });
  });

  test("the panel starts off and holds no key", async () => {
    const panel = await discordLinkPanel(em, discordLinkSetup({ ...FAKE_KEYS, WEB_URL: "https://play.example.test" }));
    expect(panel).toMatchObject({ on: false, notSetUp: null, linked: 2, paid: 3, shiny: 300, redirectUrl: "https://play.example.test/discord", code: { channel: null, link: null } });
    for (const name of ["DISCORD_LINK_CLIENT_SECRET", "DISCORD_LINK_BOT_TOKEN", "DISCORD_LINK_HASH_KEY"] as const) expect(JSON.stringify(panel)).not.toContain(FAKE_KEYS[name]);
  });
});
