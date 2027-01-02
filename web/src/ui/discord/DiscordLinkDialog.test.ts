// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/api/http";
import type { DiscordLinkApi, DiscordLinkView } from "@/api/discordLink";
import { discordLink, onDiscordGoal, setDiscordGoalDoor, setDiscordLink, setDiscordShinyWaiting } from "@/game/discord/discordLink";
import { DISCORD_TEXT, openDiscordLink } from "./DiscordLinkDialog";

const getEvents = vi.hoisted(() => vi.fn());
vi.mock("@/api/events", () => ({ getEvents }));

const view = (extra: Partial<DiscordLinkView> = {}): DiscordLinkView => ({ available: true, linked: false, name: null, shiny: 100, ...extra });
const linked = view({ linked: true, name: "swamp_tester", shiny: 0 });
const CHANNEL = "https://discord.com/channels/1/2";
const back = { kind: "approved", code: "abc", state: "xyz" } as const;
const refusal = (reason: string, words: string) => new ApiError(words, { status: 409, code: words, body: { error: words, reason } });

const fakeApi = (extra: Partial<DiscordLinkApi> = {}): DiscordLinkApi => ({
  start: vi.fn(async () => "https://discord.example/approve"),
  finish: vi.fn(async () => ({ error: 0 as const, waiting: 100, discordLink: linked })),
  code: vi.fn(async () => ({ code: "K7PM-3XQD", seconds: 600, channel: CHANNEL })),
  disconnect: vi.fn(async () => view({ shiny: 0 })),
  ...extra,
});
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const step = () => document.querySelector<HTMLElement>(".discord-link")?.dataset["step"];
const words = () => document.querySelector(".discord-link__words")?.textContent;
const press = (name: string) => document.querySelector<HTMLElement>(`.discord-link__${name}`)!.click();

describe("Connect Discord", () => {
  beforeEach(() => {
    document.body.textContent = "";
    setDiscordLink(view());
    setDiscordShinyWaiting(0);
    getEvents.mockReset();
  });

  it("offers the Shiny; a double tap starts once and goes to Discord", async () => {
    const api = fakeApi();
    const go = vi.fn();
    openDiscordLink({ container: document.body, api, go });
    expect(words()).toContain("collect 100 Shiny in Goals");
    const connect = document.querySelector<HTMLElement>(".discord-link__connect")!;
    connect.click();
    connect.click();
    await settle();
    expect(api.start).toHaveBeenCalledOnce();
    expect(go).toHaveBeenCalledExactlyOnceWith("https://discord.example/approve");
    expect(words()).toBe(DISCORD_TEXT.opening);
  });

  it("promises no Shiny to a player already paid", () => {
    setDiscordLink(view({ shiny: 0 }));
    openDiscordLink({ container: document.body, api: fakeApi() });
    expect(words()).not.toMatch(/\d+ Shiny/);
    expect(words()).toContain(DISCORD_TEXT.paidBefore);
  });

  it("back from Discord: says where the Shiny waits and tells the yard", async () => {
    const paid = vi.fn();
    const stop = onDiscordGoal(paid);
    const api = fakeApi();
    openDiscordLink({ container: document.body, api, back });
    expect(words()).toBe(DISCORD_TEXT.connecting);
    await settle();
    expect(api.finish).toHaveBeenCalledWith({ code: "abc", state: "xyz" });
    expect([step(), words()]).toEqual(["done", "Discord connectedCollect your 100 Shiny in Goals."]);
    expect(paid).toHaveBeenCalledOnce();
    expect(discordLink()).toEqual(linked);
    stop();
  });

  it("sends the player to Goals for the Shiny, also later while it still waits", async () => {
    const door = vi.fn();
    const shut = setDiscordGoalDoor(door);
    openDiscordLink({ container: document.body, api: fakeApi(), back });
    await settle();
    expect(document.querySelector(".discord-link__ok")).toBeNull();
    press("goals");
    expect(door).toHaveBeenCalledOnce();
    expect(document.querySelector(".discord-popup")).toBeNull();

    setDiscordShinyWaiting(100);
    openDiscordLink({ container: document.body, api: fakeApi() });
    expect(words()).toBe("Connected as swamp_testerCollect your 100 Shiny in Goals.");
    press("goals");
    expect(door).toHaveBeenCalledTimes(2);

    setDiscordShinyWaiting(0);
    openDiscordLink({ container: document.body, api: fakeApi() });
    expect(document.querySelector(".discord-link__goals")).toBeNull();
    shut();
  });

  it("back with nothing paid says why", async () => {
    openDiscordLink({ container: document.body, api: fakeApi({ finish: async () => ({ error: 0, waiting: 0, discordLink: linked }) }), back });
    await settle();
    expect(words()).toContain(DISCORD_TEXT.notPaid);
  });

  it("a cancel, and refusals with Try again only where it can help", async () => {
    openDiscordLink({ container: document.body, api: fakeApi(), back: { kind: "cancelled" } });
    expect(words()).toBe(DISCORD_TEXT.cancelled);
    for (const [reason, again] of [["tooNew", false], ["discordBanned", false], ["discordDown", true], ["serverFull", true]] as const) {
      openDiscordLink({ container: document.body, api: fakeApi({ finish: () => Promise.reject(refusal(reason, `words for ${reason}`)) }), back });
      await settle();
      expect(words()).toBe(`words for ${reason}`);
      expect(document.querySelector(".discord-link__again") !== null).toBe(again);
      expect(document.querySelectorAll(".discord-popup")).toHaveLength(1);
    }
  });

  it("a failed disconnect offers no Try again, which would connect", async () => {
    setDiscordLink(linked);
    openDiscordLink({ container: document.body, api: fakeApi({ disconnect: () => Promise.reject(new Error("offline")) }) });
    press("disconnect");
    press("really");
    await settle();
    expect([step(), document.querySelector(".discord-link__again")]).toEqual(["refused", null]);
  });

  it("disconnects only after asking", async () => {
    setDiscordLink(linked);
    const api = fakeApi();
    openDiscordLink({ container: document.body, api });
    expect(words()).toBe("Connected as swamp_tester");
    press("disconnect");
    expect([step(), words()]).toEqual(["sure", DISCORD_TEXT.sure + DISCORD_TEXT.sureWhy]);
    expect(api.disconnect).not.toHaveBeenCalled();
    press("really");
    await settle();
    expect(api.disconnect).toHaveBeenCalledOnce();
    expect(discordLink()?.linked).toBe(false);
    expect(document.querySelector(".discord-popup")).toBeNull();
  });

  it("finished in another window by the Discord app: the page still open here catches up", async () => {
    openDiscordLink({ container: document.body, api: fakeApi(), go: vi.fn() });
    press("connect");
    await settle();
    getEvents.mockResolvedValue({ discordLink: linked });
    document.dispatchEvent(new Event("visibilitychange"));
    await settle();
    expect([step(), words()]).toEqual(["done", "Discord connectedCollect your 100 Shiny in Goals."]);
  });
});
