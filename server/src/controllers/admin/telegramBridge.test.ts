import { describe, expect, mock, test } from "bun:test";

/** The dashboard's Telegram bridge switch: what it accepts, and that it never shows the token or chat id. */

mock.module("../../server.js", () => ({ postgres: {}, redis: { publish: async () => 0 } }));

const { parseBridgeSwitch, telegramBridgePanel } = await import("./telegramBridge.js");
const { startTelegramBridge } = await import("../../services/telegramBridge/bridge.js");

describe("parseBridgeSwitch", () => {
  test("takes on as a boolean or a form's string, nothing else", () => {
    expect(parseBridgeSwitch({ on: true })).toBe(true);
    expect(parseBridgeSwitch({ on: "false" })).toBe(false);
    expect(parseBridgeSwitch({ on: 1 })).toBeNull();
    expect(parseBridgeSwitch({})).toBeNull();
    expect(parseBridgeSwitch(null)).toBeNull();
    expect(parseBridgeSwitch([true])).toBeNull();
  });
});

describe("telegramBridgePanel", () => {
  test("says why the bridge is off, and holds no token or chat id", () => {
    startTelegramBridge({
      redis: { get: async () => null, set: async () => "OK", send: async () => null },
      subscriber: async () => ({ subscribe: async () => 0, close: () => {} }),
      postAsGm: async () => ({ posted: true }),
      setup: { config: null, off: "TELEGRAM_CHAT_BRIDGE_CHAT_ID is empty" },
    });
    const panel = telegramBridgePanel();
    expect(panel).toMatchObject({ on: true, configured: false, off: "TELEGRAM_CHAT_BRIDGE_CHAT_ID is empty", running: false });
    expect(JSON.stringify(panel)).not.toMatch(/token"|chatId/i);
  });
});
