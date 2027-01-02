import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import Koa from "koa";
import type { Server } from "node:http";

import { DISCORD_INTERACTIONS_PATH, discordLinkSetup, interactionsUrl } from "../config/DiscordLinkConfig.js";
import { readCode } from "../services/discordLink/code.js";
import { enteredWords } from "../services/discordLink/interactions.js";
import type { LinkDeps } from "../services/discordLink/link.js";
import { FakeDiscordLink, FAKE_KEYS } from "../testing/fakeDiscordLink.js";
import { discordInteractionsRoute, INTERACTION_BODY_MAX } from "./discordInteractions.js";

/**
 * `POST /api/discord/interactions`: nothing Discord did not sign gets past
 * it. What a code does is `services/discordLink/code.db.test.ts`.
 */

const discord = new FakeDiscordLink();
const stranger = new FakeDiscordLink();
let server: Server;
let base = "";
let passedOn = 0;
let reads = 0;
let stored: object | null;

const deps: LinkDeps = {
  em: () =>
    ({
      execute: async () => {
        reads += 1;
        return stored ? [{ value: stored }] : [];
      },
    }) as never,
  redis: { send: async () => { throw new Error("no code may be looked at"); } },
  setup: () => discordLinkSetup({ ...FAKE_KEYS, WEB_URL: "https://play.example.test" }),
};

beforeAll(async () => {
  const app = new Koa();
  app.use(discordInteractionsRoute(deps));
  app.use((ctx) => {
    passedOn += 1;
    ctx.body = "next";
  });
  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const at = server.address();
  base = `http://127.0.0.1:${typeof at === "object" && at ? at.port : 0}`;
});
beforeEach(() => {
  stored = { appId: FAKE_KEYS.DISCORD_LINK_CLIENT_ID, guildId: FAKE_KEYS.DISCORD_LINK_GUILD_ID, publicKey: discord.publicKey, channelId: null, messageId: null };
});
afterAll(async () => {
  server.close();
  await Promise.all([discord.stop(), stranger.stop()]);
});

const post = (body: string, headers: Record<string, string>) => fetch(base + DISCORD_INTERACTIONS_PATH, { method: "POST", headers, body });
const ping = JSON.stringify({ type: 1 });
const someone = { id: "200000000000000001", username: "swamp_tester" };

describe("the address Discord sends presses to", () => {
  test("answers a signed PING and a press; every other request goes on", async () => {
    const answer = await post(ping, discord.signed(ping));
    expect([answer.status, await answer.json()]).toEqual([200, { type: 1 }]);
    expect(answer.headers.get("content-type")).toContain("application/json");
    const press = JSON.stringify(discord.interaction(someone));
    expect(await (await post(press, discord.signed(press))).json()).toMatchObject({ type: 9, data: { title: "Connect my game" } });
    expect(passedOn).toBe(0);
    await fetch(base + DISCORD_INTERACTIONS_PATH);
    await fetch(`${base}/api/v1/other`, { method: "POST" });
    expect(passedOn).toBe(2);
  });

  test("a wrong, missing, borrowed or old signature is a 401", async () => {
    const code = JSON.stringify(discord.interaction(someone, "ABCD-2345"));
    const now = Math.floor(Date.now() / 1000);
    const right = discord.signed(code);
    const attempts: [string, Record<string, string>][] = [
      [code, {}],
      [code, { ...right, "X-Signature-Ed25519": "00".repeat(64) }],
      [code, { ...right, "X-Signature-Ed25519": "zz" }],
      [code, { ...right, "X-Signature-Timestamp": String(now + 1) }],
      [code.replace("ABCD", "ABCE"), right],
      [`${code} `, right],
      [code, stranger.signed(code)],
      [code, discord.signed(code, now - 301)],
      [code, discord.signed(code, now + 400)],
    ];
    for (const [body, headers] of attempts) expect((await post(body, headers)).status).toBe(401);
    expect((await post(code, discord.signed(code, now - 200))).status).toBe(200);
  });

  test("a body that is too long is not read to its end", async () => {
    const long = JSON.stringify({ type: 1, pad: "x".repeat(INTERACTION_BODY_MAX) });
    expect((await post(long, discord.signed(long))).status).toBe(401);
  });

  test("forged requests ask the database once a second at most, and a key of another application counts for nothing", async () => {
    await new Promise((resolve) => setTimeout(resolve, 1_050));
    reads = 0;
    await Promise.all(Array.from({ length: 40 }, () => post(ping, stranger.signed(ping))));
    expect(reads).toBeLessThanOrEqual(1);
    stored = { ...stored, appId: "900000000000000102", publicKey: stranger.publicKey };
    await new Promise((resolve) => setTimeout(resolve, 1_050));
    expect((await post(ping, stranger.signed(ping))).status).toBe(401);
  });
});

describe("the words around a code", () => {
  test("a code is read however it was typed or pasted", () => {
    for (const typed of ["K7PM-3XQD", "k7pm3xqd", " K7PM 3XQD ", "K7PM – 3XQD"]) expect(readCode(typed)).toBe("K7PM3XQD");
    for (const typed of ["", "K7PM-3XQ", "K7PM-3XQDA", "K7PM-3XQ0", "K7PM-3XQI", null, 7, {}, "K".repeat(500)]) expect(readCode(typed)).toBeNull();
  });

  test("a player's name cannot write anything into the bot's answer", () => {
    expect(enteredWords({ ok: true, player: "`@everyone` **x**\nhttps://a.example", waiting: 100 })).toBe(
      "Connected to the game account `@everyone **x**https://a.example`. Go back to the game and collect your 100 Shiny in Goals.",
    );
  });

  test("our address is the game server's own", () => {
    expect(interactionsUrl({ BASE_URL: "https://api.example.test/" })).toBe("https://api.example.test/api/discord/interactions");
    for (const BASE_URL of [undefined, "", "api.example.test"]) expect(interactionsUrl({ BASE_URL })).toBeNull();
  });
});
