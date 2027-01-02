// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { DiscordLinkView, linkState, type DiscordLinkPanel } from "./discordLink";

const panel = (extra: Partial<DiscordLinkPanel> = {}): DiscordLinkPanel => ({
  on: false,
  updatedAt: null,
  notSetUp: null,
  redirectUrl: "https://play.example.test/discord",
  linked: 12,
  paid: 14,
  shiny: 1400,
  each: 100,
  problem: null,
  code: { channel: null, link: null, address: null },
  ...extra,
});

describe("Connect Discord on the dashboard", () => {
  it("says whether it is set up, off or on, and what it paid", () => {
    expect(linkState(panel({ notSetUp: "DISCORD_LINK_GUILD_ID is empty" }))).toContain("Not set up: DISCORD_LINK_GUILD_ID is empty.");
    expect(linkState(panel())).toBe("Off: players see only the plain invite. 12 connected now. 1,400 Shiny given to 14 players.");
    expect(linkState(panel({ on: true, linked: 1, paid: 1, shiny: 100 }))).toBe("On. 1 connected now. 100 Shiny given to 1 player.");
  });

  it("switches it on and shows the last problem", async () => {
    let now = panel();
    const said: string[] = [];
    const view = new DiscordLinkView({
      say: (message) => said.push(message),
      calls: {
        fetch: async () => ({ error: 0, link: now }),
        change: async (on) => ({ error: 0, link: (now = panel({ on, problem: { at: new Date().toISOString(), words: "Discord refused the bot token." } })) }),
      },
    });
    await view.refresh();
    view.element.querySelector<HTMLButtonElement>('[data-value="on"]')!.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(view.element.querySelector('[data-value="on"]')!.getAttribute("aria-pressed")).toBe("true");
    expect(view.element.querySelector(".form-error")!.textContent).toContain("Discord refused the bot token.");
    expect(said).toEqual(["Connect Discord turned on."]);
  });
});
