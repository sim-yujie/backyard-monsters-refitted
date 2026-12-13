// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { bridgeState, TelegramBridgeView, type TelegramBridgePanel } from "./telegramBridge";

const NOW = Date.parse("2026-12-12T10:00:00Z");

const panel = (extra: Partial<TelegramBridgePanel> = {}): TelegramBridgePanel => ({
  on: true,
  updatedAt: null,
  updatedBy: null,
  configured: true,
  off: null,
  running: true,
  lastPollOkAt: "2026-12-12T09:59:30Z",
  lastSentAt: null,
  lastError: null,
  linesForwarded: 12,
  repliesPosted: 1,
  ...extra,
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("bridgeState", () => {
  it("says what is missing when the server has no settings", () => {
    expect(bridgeState(panel({ configured: false, off: "TELEGRAM_CHAT_BRIDGE_TOKEN is empty" }), NOW)).toBe(
      "Not set up on this server: TELEGRAM_CHAT_BRIDGE_TOKEN is empty.",
    );
  });

  it("off, running elsewhere, and running", () => {
    expect(bridgeState(panel({ on: false }), NOW)).toContain("Switched off");
    expect(bridgeState(panel({ running: false }), NOW)).toContain("another server");
    expect(bridgeState(panel(), NOW)).toBe("Telegram last answered just now. Since the server started: 12 chat lines sent, 1 reply posted.");
  });
});

describe("TelegramBridgeView", () => {
  it("shows the switch and turns it off", async () => {
    let current = panel();
    const said: string[] = [];
    const view = new TelegramBridgeView({
      say: (message) => said.push(message),
      calls: {
        fetch: async () => ({ error: 0, ...current }),
        change: async (on) => {
          current = panel({ on });
          return { error: 0, ...current };
        },
      },
    });
    await view.refresh();
    const on = view.element.querySelector<HTMLButtonElement>('[data-value="on"]')!;
    const off = view.element.querySelector<HTMLButtonElement>('[data-value="off"]')!;
    expect(on.getAttribute("aria-pressed")).toBe("true");
    off.click();
    await settle();
    expect(said).toEqual(["Telegram bridge turned off."]);
    expect(view.element.querySelector('[data-value="off"]')!.getAttribute("aria-pressed")).toBe("true");
    expect(view.element.textContent).toContain("Switched off");
  });

  it("shows the last problem while on", async () => {
    const view = new TelegramBridgeView({
      say: () => {},
      calls: {
        fetch: async () => ({ error: 0, ...panel({ lastError: { at: null, reason: "sending chat lines: Telegram answered 401: Unauthorized" } }) }),
        change: async () => ({ error: 0, ...panel() }),
      },
    });
    await view.refresh();
    expect(view.element.querySelector(".form-error")!.textContent).toContain("401");
  });
});
