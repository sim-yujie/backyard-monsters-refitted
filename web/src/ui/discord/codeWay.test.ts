// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/api/http";
import type { DiscordLinkApi, DiscordLinkView } from "@/api/discordLink";
import type { RadioApi, RadioView } from "@/api/radio";
import { onDiscordGoal, setDiscordLink } from "@/game/discord/discordLink";
import { setTouchDevice } from "@/game/touchDevice";
import { openRadioWindow } from "@/ui/radio/RadioWindow";
import { CODE_TEXT } from "./codeWay";
import { DISCORD_TEXT, openDiscordLink } from "./DiscordLinkDialog";

/** Connecting Discord with a code, in both windows that offer it. */

const getEvents = vi.hoisted(() => vi.fn());
const chat = vi.hoisted(() => ({ listeners: new Set<() => void>() }));
vi.mock("@/api/events", () => ({ getEvents }));
vi.mock("@/game/chat/chatSession", () => ({
  worldChat: {
    onDiscordLinked: (listener: () => void) => {
      chat.listeners.add(listener);
      return () => void chat.listeners.delete(listener);
    },
  },
}));

const CHANNEL = "https://discord.com/channels/1/2";
const view = (extra: Partial<DiscordLinkView> = {}): DiscordLinkView => ({ available: true, linked: false, name: null, shiny: 100, code: CHANNEL, ...extra });
const linked = view({ linked: true, name: "swamp_tester", shiny: 0 });
const api = (extra: Partial<DiscordLinkApi> = {}): DiscordLinkApi => ({
  start: vi.fn(async () => "https://discord.example/approve?state=s"),
  finish: vi.fn(),
  code: vi.fn(async () => ({ code: "K7PM-3XQD", seconds: 600, channel: CHANNEL })),
  disconnect: vi.fn(),
  ...extra,
});
const settle = async (): Promise<void> => {
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
};
const find = <E extends HTMLElement>(selector: string): E => document.querySelector<E>(selector)!;
const status = () => find(".code-way__status").textContent;
const back = async (): Promise<void> => {
  document.dispatchEvent(new Event("visibilitychange"));
  await settle();
};
const choices = () => [...document.querySelectorAll(".discord-link__buttons > *, .radio-offer__buttons > *")].map((one) => one.textContent);

let popup: { close(): void } | null = null;
const show = async (link = api()): Promise<DiscordLinkApi> => {
  popup = openDiscordLink({ container: document.body, api: link, go: vi.fn() });
  find(".discord-link__code").click();
  await settle();
  return link;
};

beforeEach(() => {
  document.body.textContent = "";
  setTouchDevice(true);
  setDiscordLink(view());
  getEvents.mockReset();
  getEvents.mockResolvedValue({ discordLink: view() });
});
afterEach(() => {
  popup?.close();
  setTouchDevice(null);
  vi.useRealTimers();
  expect(chat.listeners.size).toBe(0);
});

describe("connecting with a code", () => {
  it("comes first on a phone or tablet, second on a computer, and not at all until it is set up", () => {
    const offered = (): (string | null)[] => {
      popup = openDiscordLink({ container: document.body, api: api() });
      return choices();
    };
    expect(offered()).toEqual([CODE_TEXT.button, CODE_TEXT.or, DISCORD_TEXT.connect, DISCORD_TEXT.justOpen]);
    setTouchDevice(false);
    expect(offered()).toEqual([DISCORD_TEXT.connect, DISCORD_TEXT.justOpen, CODE_TEXT.button]);
    for (const code of [null, undefined]) {
      setDiscordLink({ ...view(), code } as DiscordLinkView);
      for (const touch of [true, false]) {
        setTouchDevice(touch);
        expect(offered()).toEqual([DISCORD_TEXT.connect, DISCORD_TEXT.justOpen]);
      }
    }
  });

  it("shows the code, its channel and the invite, and copies it", async () => {
    const written = vi.fn(async () => undefined);
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText: written } });
    await show();
    expect(find(".code-way__code").textContent).toBe("K7PM-3XQD");
    expect(find<HTMLAnchorElement>(".code-way__channel").href).toBe(CHANNEL);
    expect(find(".code-way").textContent).toContain("Never share this code");
    find(".code-way__copy").click();
    await settle();
    expect(written).toHaveBeenCalledWith("K7PM-3XQD");
    expect(find(".code-way__copy").textContent).toBe(CODE_TEXT.copied);
    vi.unstubAllGlobals();
  });

  it("says so when the player comes back without having entered it, and keeps the code", async () => {
    await show();
    expect(getEvents).not.toHaveBeenCalled();
    await back();
    expect([status(), find(".code-way__code").textContent]).toEqual([CODE_TEXT.notYet, "K7PM-3XQD"]);
    getEvents.mockRejectedValue(new Error("offline"));
    find(".code-way__entered").click();
    await settle();
    expect(status()).toBe(CODE_TEXT.notAsked);
  });

  it.each(["the chat connection", "coming back", "window focus", "the button"])("is connected by itself: %s", async (way) => {
    const paid = vi.fn();
    const stop = onDiscordGoal(paid);
    await show();
    getEvents.mockResolvedValue({ discordLink: linked });
    if (way === "the chat connection") for (const listener of chat.listeners) listener();
    else if (way === "window focus") window.dispatchEvent(new Event("focus"));
    else if (way === "the button") find(".code-way__entered").click();
    else document.dispatchEvent(new Event("visibilitychange"));
    await settle();
    expect(find(".discord-link__words").textContent).toBe("Discord connectedCollect your 100 Shiny in Goals.");
    expect(paid).toHaveBeenCalledOnce();
    expect(getEvents).toHaveBeenCalledOnce();
    stop();
  });

  it("promises no Shiny when this Discord account earned it for another game account", async () => {
    await show();
    getEvents.mockResolvedValue({ discordLink: { ...linked, shiny: 100 } });
    await back();
    expect(find(".discord-link__words").textContent).toContain(DISCORD_TEXT.notPaid);
  });

  it("after ten minutes the code is crossed out and a new one is a tap away, without asking on a timer", async () => {
    vi.useFakeTimers();
    const link = await show();
    await vi.advanceTimersByTimeAsync(600_000);
    expect(status()).toBe(CODE_TEXT.ended);
    expect(find(".code-way__channel").hidden).toBe(true);
    expect(getEvents).not.toHaveBeenCalled();
    find(".code-way__fresh").click();
    await vi.advanceTimersByTimeAsync(0);
    expect(link.code).toHaveBeenCalledTimes(2);
    expect([status(), find(".code-way__channel").hidden]).toEqual(["", false]);
  });

  it("a refusal is shown in the server's words", async () => {
    await show(api({ code: () => Promise.reject(new ApiError("Too many tries.", { status: 409, code: "x", body: { reason: "tooOften" } })) }));
    expect(find(".discord-link__words").textContent).toBe("Too many tries.");
    expect(document.querySelector(".discord-link__code")).toBeNull();
  });

  it("back from Discord's own page unconnected: says so, with the code way", async () => {
    popup = openDiscordLink({ container: document.body, api: api(), go: vi.fn() });
    find(".discord-link__connect").click();
    await settle();
    await back();
    expect(status()).toBe(CODE_TEXT.notYet);
    expect(choices()[0]).toBe(CODE_TEXT.button);
  });
});

describe("the same in the Radio Tower's window", () => {
  const tower = { available: true, discord: null, on: false, test: "none", paused: null, kinds: {}, daily: 10, dailyChoices: [5, 10, 20], kept: {}, sentToday: 0, quiet: { on: false, from: 0, to: 0 } } as unknown as RadioView;

  it("offers it, and once connected switches the alerts on", async () => {
    const change = vi.fn(async () => ({ ...tower, discord: "swamp_tester", on: true, test: "arrived" }) as RadioView);
    const radio = { read: async () => tower, change, test: vi.fn() } as unknown as RadioApi;
    popup = openRadioWindow({ container: document.body, api: radio, link: api(), timeZone: "Asia/Singapore" });
    await settle();
    expect(choices()).toEqual([CODE_TEXT.button, CODE_TEXT.or, "Get Discord Alerts"]);
    find(".radio-offer__code").click();
    await settle();
    expect(find(".code-way__code").textContent).toBe("K7PM-3XQD");
    getEvents.mockResolvedValue({ discordLink: linked });
    for (const listener of chat.listeners) listener();
    await settle();
    expect(change).toHaveBeenCalledExactlyOnceWith({ on: true, tz: "Asia/Singapore" });
    expect(document.querySelector(".radio-main")).not.toBeNull();
  });
});
