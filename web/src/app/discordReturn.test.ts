// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { discordReturnIn, keepDiscordReturn, takeDiscordReturn } from "./discordReturn";

const at = (address: string) => new URL(address, "https://play.example.test");

describe("coming back from Discord", () => {
  beforeEach(() => {
    sessionStorage.clear();
    history.replaceState(null, "", "/");
  });

  it("reads an approval, a cancel and a failure off the return address only", () => {
    expect(discordReturnIn(at("/discord?code=abc&state=xyz"))).toEqual({ kind: "approved", code: "abc", state: "xyz" });
    expect(discordReturnIn(at("/discord/?code=abc&state=xyz"))).toMatchObject({ kind: "approved" });
    expect(discordReturnIn(at("/discord?error=access_denied&state=xyz"))).toEqual({ kind: "cancelled", state: "xyz" });
    expect(discordReturnIn(at("/discord?error=server_error"))).toEqual({ kind: "failed" });
    expect(discordReturnIn(at("/discord"))).toBeNull();
    expect(discordReturnIn(at("/?code=abc&state=xyz"))).toBeNull();
  });

  it("takes the code off the address, keeps it over a reload while signing in, and gives it once", () => {
    history.replaceState(null, "", "/discord?code=abc&state=xyz");
    keepDiscordReturn();
    expect(location.pathname + location.search).toBe("/");
    keepDiscordReturn();
    expect(takeDiscordReturn()).toEqual({ kind: "approved", code: "abc", state: "xyz" });
    expect(takeDiscordReturn()).toBeNull();
  });

  it("does not hand in a return older than the server keeps it", () => {
    history.replaceState(null, "", "/discord?code=abc&state=xyz");
    keepDiscordReturn();
    expect(takeDiscordReturn(Date.now() + 11 * 60_000)).toEqual({ kind: "failed", state: "xyz" });
  });
});
