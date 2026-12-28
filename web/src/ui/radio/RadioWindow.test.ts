// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DiscordLinkApi } from "@/api/discordLink";
import type { RadioApi, RadioChange, RadioView } from "@/api/radio";
import { takeRadioConnect } from "@/game/radio/radioTower";
import { minuteOf, openRadioWindow, RADIO_TEXT } from "./RadioWindow";

/** The Radio Tower's window against a pretend server. */

const base: RadioView = {
  available: true,
  discord: "swamp_tester",
  on: true,
  test: "arrived",
  paused: null,
  kinds: { attacks: true, mail: true, buildings: true, friends: false, monsters: false, protection: false, events: false },
  daily: 10,
  dailyChoices: [5, 10, 20],
  kept: { 5: 2, 10: 3, 20: 5 },
  sentToday: 3,
  quiet: { on: false, from: 1380, to: 480 },
};

const settle = async (): Promise<void> => {
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
};

describe("the Radio Tower's window", () => {
  let server: RadioView;
  let changes: RadioChange[];
  let refuse: Error | null;
  let popup: ReturnType<typeof openRadioWindow> | null = null;
  const api: RadioApi = {
    read: async () => server,
    change: async (change) => {
      changes.push(change);
      if (refuse) throw refuse;
      server = {
        ...server,
        ...(change.on !== undefined && { on: change.on }),
        ...(change.on && server.test !== "arrived" && { test: "sending" as const }),
        ...(change.daily && { daily: change.daily }),
        ...(change.quiet && { quiet: change.quiet }),
        kinds: { ...server.kinds, ...change.kinds },
      };
      return server;
    },
    test: async () => (server = { ...server, on: true, test: "sending" }),
  };
  const link = {
    start: vi.fn(async () => "https://discord.example.test/ask?state=mine"),
    finish: vi.fn(async () => ({ error: 0, waiting: 0, discordLink: { available: true, linked: true, name: "swamp_tester", shiny: 0 } })),
  } as unknown as DiscordLinkApi;
  const show = async (options: Partial<Parameters<typeof openRadioWindow>[0]> = {}): Promise<HTMLElement> => {
    popup = openRadioWindow({ container: document.body, api, link, timeZone: "Asia/Singapore", ...options });
    await settle();
    return popup.element;
  };
  const press = async (root: HTMLElement, name: string): Promise<void> => {
    const one = [...root.querySelectorAll<HTMLElement>("button")].find((b) => (b.getAttribute("aria-label") ?? b.textContent) === name);
    if (!one) throw new Error(`no ${name}`);
    one.click();
    await settle();
  };
  const checked = (root: HTMLElement, name: string): string | null => root.querySelector(`[aria-label="${name}"]`)!.getAttribute("aria-checked");

  beforeEach(() => {
    vi.useFakeTimers();
    server = base;
    changes = [];
    refuse = null;
    sessionStorage.clear();
  });
  afterEach(() => {
    popup?.close();
    popup = null;
    vi.useRealTimers();
  });

  it("before connecting: says what it does, and goes to Discord's page", async () => {
    server = { ...base, discord: null, on: false, test: "none" };
    const go = vi.fn();
    const root = await show({ go });
    expect(root.textContent).toContain(RADIO_TEXT.offer);
    await press(root, RADIO_TEXT.connect);
    expect(go).toHaveBeenCalledWith("https://discord.example.test/ask?state=mine");
    expect(takeRadioConnect("mine")).toBe(true);
    expect(takeRadioConnect("mine")).toBe(false);
  });

  it("a connection started elsewhere never counts as the tower's, though the tower's own was left half way", async () => {
    server = { ...base, discord: null, on: false, test: "none" };
    const root = await show({ go: vi.fn() });
    await press(root, RADIO_TEXT.connect);
    expect(takeRadioConnect("another")).toBe(false);
  });

  it("coming back connected switches the alerts on, and shows when the test message arrived", async () => {
    server = { ...base, on: false, test: "none" };
    const root = await show({ back: { kind: "approved", code: "c", state: "s" } });
    expect(changes).toEqual([{ on: true, tz: "Asia/Singapore" }]);
    expect(root.textContent).toContain(RADIO_TEXT.sending);
    server = { ...server, test: "arrived" };
    await vi.advanceTimersByTimeAsync(2_100);
    expect(root.textContent).toContain(RADIO_TEXT.arrived);
  });

  it("a cancelled connection changes nothing", async () => {
    const root = await show({ back: { kind: "cancelled" } });
    expect(root.textContent).toContain("You cancelled on Discord.");
    expect(changes).toEqual([]);
  });

  it("saves each choice with the player's time zone", async () => {
    const root = await show();
    await press(root, "Friends and gifts");
    await press(root, "20");
    await press(root, RADIO_TEXT.quiet);
    expect(changes).toEqual([
      { kinds: { friends: true }, tz: "Asia/Singapore" },
      { daily: 20, tz: "Asia/Singapore" },
      { quiet: { on: true, from: 1380, to: 480 }, tz: "Asia/Singapore" },
    ]);
    expect(checked(root, "Friends and gifts")).toBe("true");
    expect(root.textContent).toContain(RADIO_TEXT.kept(5));
    const from = root.querySelector<HTMLInputElement>("input[type=time]")!;
    expect(from.value).toBe("23:00");
    from.value = "22:30";
    from.dispatchEvent(new Event("change"));
    await settle();
    expect(changes.at(-1)).toEqual({ quiet: { on: true, from: 1350, to: 480 }, tz: "Asia/Singapore" });
  });

  it("off: every choice is shown but locked, and the big switch unlocks them", async () => {
    server = { ...base, on: false, quiet: { ...base.quiet, on: true } };
    const root = await show();
    const locked = [...root.querySelectorAll<HTMLButtonElement | HTMLInputElement>(".radio-set__choices :is(button, input)")];
    expect(locked.length).toBe(7 + 3 + 1 + 2);
    expect(locked.every((one) => one.disabled)).toBe(true);
    expect(root.textContent).toContain(RADIO_TEXT.offNow);
    await press(root, "Private messages");
    expect(changes).toEqual([]);
    await press(root, RADIO_TEXT.alerts);
    expect([...root.querySelectorAll<HTMLButtonElement>(".radio-set__choices :is(button, input)")].some((one) => one.disabled)).toBe(false);
  });

  it("a save the server refuses is put back, with its words", async () => {
    refuse = new Error("Build a Radio Tower first.");
    const root = await show();
    await press(root, "Private messages");
    expect(checked(root, "Private messages")).toBe("true");
    expect(root.textContent).toContain("Build a Radio Tower first.");
  });

  it("paused: says why, and a test message is what starts it again", async () => {
    server = { ...base, paused: "blocked", test: "lost" };
    const root = await show();
    expect(root.querySelector('[role="alert"]')!.textContent).toContain(RADIO_TEXT.blocked);
    await press(root, RADIO_TEXT.test);
    server = { ...server, paused: null, test: "arrived" };
    await vi.advanceTimersByTimeAsync(2_100);
    expect(root.querySelector('[role="alert"]')).toBeNull();
  });

  it("left the server: a link to join again", async () => {
    server = { ...base, paused: "left" };
    const root = await show();
    expect(root.querySelector(".radio-paused__join")!.textContent).toBe(RADIO_TEXT.join);
  });

  it("switched off for everybody: only says so", async () => {
    server = { ...base, available: false };
    const root = await show();
    expect(root.textContent).toContain(RADIO_TEXT.switchedOff);
    expect(root.querySelector('[role="switch"]')).toBeNull();
  });

  it("reads the time field", () => {
    expect(minuteOf("23:00")).toBe(1380);
    expect(minuteOf("")).toBeNull();
  });
});
