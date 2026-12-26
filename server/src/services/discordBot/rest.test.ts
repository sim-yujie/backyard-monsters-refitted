import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";

import { fastClock } from "../../testing/fakeDiscord.js";
import { checkCall, DiscordError, makeDiscordRest, type RestFetch } from "./rest.js";

const answers = (...list: { status?: number; body?: unknown; headers?: Record<string, string> }[]) => {
  const sent: { url: string; method: string; body?: string; headers: Record<string, string> }[] = [];
  const fetch: RestFetch = async (url, init) => {
    sent.push({ url, method: init.method, headers: init.headers, ...(init.body !== undefined && { body: init.body }) });
    const { status = 200, body = {}, headers = {} } = list[Math.min(sent.length, list.length) - 1] ?? {};
    return new Response(JSON.stringify(body), { status, headers });
  };
  return { sent, rest: makeDiscordRest({ token: "secret-key", apiUrl: "https://discord.com/api/v10", fetch, clock: fastClock(1000) }) };
};

describe("the bot can only read, and set a suggestion's tags", () => {
  test("every way to post, answer, react, message or edit is refused", () => {
    for (const [method, path] of [
      ["POST", "/channels/1/messages"],
      ["PATCH", "/channels/1/messages/2"],
      ["DELETE", "/channels/1/messages/2"],
      ["DELETE", "/channels/1"],
      ["PUT", "/channels/1/messages/2/reactions/x/@me"],
      ["PUT", "/channels/1/pins/2"],
      ["POST", "/channels/1/threads"],
      ["POST", "/channels/1/typing"],
      ["POST", "/channels/1/webhooks"],
      ["POST", "/users/@me/channels"],
      ["PATCH", "/users/@me"],
      ["PATCH", "/guilds/1"],
      ["PATCH", "/guilds/1/members/2"],
      ["PUT", "/guilds/1/bans/2"],
      ["GET", "/users/2"],
      ["GET", "/guilds/1/members"],
      ["GET", "/channels/1/../../users/@me"],
      ["GET", "/channels/1/messages?limit=100&x=/../"],
    ] as const) {
      expect(() => checkCall(method, path, method === "GET" ? undefined : { applied_tags: [] })).toThrow("refused");
    }
  });

  test("the one write holds tags and nothing else", () => {
    checkCall("PATCH", "/channels/1", { applied_tags: ["2"] });
    checkCall("PATCH", "/channels/1", { applied_tags: ["2"], archived: false });
    for (const body of [
      undefined,
      {},
      [],
      { name: "x" },
      { applied_tags: ["2"], name: "x" },
      { applied_tags: ["2"], locked: true },
      { applied_tags: ["a tag"] },
      { applied_tags: "2" },
      { applied_tags: ["1", "2", "3", "4", "5", "6"] },
      { archived: "yes" },
    ]) {
      expect(() => checkCall("PATCH", "/channels/1", body)).toThrow("refused");
    }
  });

  test("the client has these calls and no others", async () => {
    const { rest, sent } = answers({ body: { threads: [] } });
    expect(Object.keys(rest).sort()).toEqual(["activeThreads", "archivedThreads", "channel", "channels", "gateway", "message", "messages", "setTags"]);
    await rest.gateway();
    await rest.channels("1");
    await rest.activeThreads("1");
    await rest.channel("1");
    await rest.archivedThreads("1", "2026-12-01T00:00:00.000000+00:00");
    await rest.messages("1");
    await rest.message("1", "2");
    expect(new Set(sent.map(({ method }) => method))).toEqual(new Set(["GET"]));
    await rest.setTags("1", ["2"], true);
    expect(sent.slice(-2).map(({ method, body }) => [method, JSON.parse(body!)])).toEqual([
      ["PATCH", { applied_tags: ["2"], archived: false }],
      ["PATCH", { archived: true }],
    ]);
  });

  test("no other file of the bot talks to Discord's web address", () => {
    const own = readdirSync(import.meta.dir).filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts"));
    const calling = own.filter((file) => /\bfetch\(|doFetch\(|method:\s*"/.test(readFileSync(join(import.meta.dir, file), "utf8")));
    expect(calling.sort()).toEqual(["pictures.ts", "rest.ts"]);
    expect(readFileSync(join(import.meta.dir, "pictures.ts"), "utf8")).not.toMatch(/method:|body:|Authorization/);
  });
});

describe("limits and faults", () => {
  test("waits when Discord says so, then goes on", async () => {
    const { rest, sent } = answers({ status: 429, body: { retry_after: 1 } }, { status: 502 }, { body: { id: "1", type: 0 } });
    expect(await rest.channel("1")).toEqual({ id: "1", type: 0 });
    expect(sent).toHaveLength(3);
  });

  test("a refusal is told by its number, without the key", async () => {
    const { rest } = answers({ status: 403, body: { code: 50001, message: "Missing Access" } });
    const error = await rest.channel("1").catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(DiscordError);
    expect(error).toMatchObject({ status: 403, code: 50001 });
    expect(String(error)).not.toContain("secret-key");
  });

  test("a used-up limit holds back the next call of its kind, not the answer", async () => {
    const { rest, sent } = answers({ headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset-after": "60" } });
    await rest.channel("1");
    const next = rest.channel("1");
    await rest.channel("2");
    expect(sent).toHaveLength(2);
    await next;
    expect(sent).toHaveLength(3);
  });
});
