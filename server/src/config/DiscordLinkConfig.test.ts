import { describe, expect, test } from "bun:test";

import { FAKE_KEYS } from "../testing/fakeDiscordLink.js";
import { parseReturn } from "../services/discordLink/link.js";
import { discordLinkSetup } from "./DiscordLinkConfig.js";

const env = { ...FAKE_KEYS, WEB_URL: "https://play.bymrevamped.com" };

describe("Connect Discord's settings", () => {
  test("off while any is missing or wrong, saying which and never a value", () => {
    expect(discordLinkSetup({}).off).toBe("DISCORD_LINK_CLIENT_ID is empty");
    for (const name of Object.keys(env)) expect(discordLinkSetup({ ...env, [name]: " " }).off).toBe(`${name} is empty`);
    expect(discordLinkSetup({ ...env, DISCORD_LINK_GUILD_ID: "my server" }).off).toBe("DISCORD_LINK_GUILD_ID is not an id");
    expect(discordLinkSetup({ ...env, DISCORD_LINK_HASH_KEY: "short" }).off).toBe("DISCORD_LINK_HASH_KEY is shorter than 32 characters");
  });

  test("the live return address is the one in docs/discord-link-setup.md", async () => {
    const { config } = discordLinkSetup(env);
    expect(config).toMatchObject({ redirectUrl: "https://play.bymrevamped.com/discord", authorizeUrl: "https://discord.com/oauth2/authorize", apiUrl: "https://discord.com/api/v10" });
    expect(await Bun.file(new URL("../../../docs/discord-link-setup.md", import.meta.url)).text()).toContain(config!.redirectUrl);
  });

  test("only a plain code and state are taken from the page", () => {
    expect(parseReturn({ code: "abc", state: "x-_9" })).toEqual({ code: "abc", state: "x-_9" });
    for (const bad of [null, {}, { code: "a" }, { code: "a b", state: "x" }, { code: ["a"], state: "x" }, { code: "a".repeat(513), state: "x" }]) expect(parseReturn(bad)).toBeNull();
  });
});
