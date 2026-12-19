import { describe, expect, test } from "bun:test";

import { telegramBridgeSetup } from "../../config/TelegramBridgeConfig.js";
import { escapeHtml, makeBotApi, maskToken, TG_MAX_TEXT, type BridgeFetch } from "./botApi.js";

/** The bridge's Telegram calls and settings: plain text, the token never in an error, off unless set up. */

const TOKEN = "123456:SECRET-token_value";

const recorder = (answer: { ok: boolean; status: number; body: unknown } | Error) => {
  const calls: { url: string; body: Record<string, unknown> }[] = [];
  const fetch: BridgeFetch = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    if (answer instanceof Error) throw answer;
    return { ok: answer.ok, status: answer.status, text: async () => JSON.stringify(answer.body) };
  };
  return { calls, fetch };
};

describe("makeBotApi", () => {
  test("sendMessage sends plain text without link previews to the given chat, cut to Telegram's limit", async () => {
    const { calls, fetch } = recorder({ ok: true, status: 200, body: { ok: true, result: { message_id: 5 } } });
    const api = makeBotApi({ token: TOKEN, apiUrl: "http://stub", fetch });
    const answer = await api.sendMessage("42", "x".repeat(TG_MAX_TEXT + 10), 7);
    expect(answer).toEqual({ ok: true, result: { message_id: 5 } });
    expect(calls[0]!.url).toBe(`http://stub/bot${TOKEN}/sendMessage`);
    expect(calls[0]!.body.parse_mode).toBeUndefined();
    expect(calls[0]!.body.link_preview_options).toEqual({ is_disabled: true });
    expect((calls[0]!.body.text as string).length).toBe(TG_MAX_TEXT);
    expect(calls[0]!.body.reply_parameters).toEqual({ message_id: 7, allow_sending_without_reply: true });
  });

  test("sendMessage with HTML sends Telegram's parse mode and leaves the (already safe) text alone", async () => {
    const { calls, fetch } = recorder({ ok: true, status: 200, body: { ok: true, result: { message_id: 6 } } });
    await makeBotApi({ token: TOKEN, apiUrl: "http://stub", fetch }).sendMessage("42", "<b>Bob</b> (Lv 45): hi", undefined, "HTML");
    expect(calls[0]!.body.parse_mode).toBe("HTML");
    expect(calls[0]!.body.text).toBe("<b>Bob</b> (Lv 45): hi");
    expect(calls[0]!.body.reply_parameters).toBeUndefined();
    expect(calls[0]!.body.link_preview_options).toEqual({ is_disabled: true });
  });

  test("escapeHtml escapes the three characters Telegram's HTML needs", () => {
    expect(escapeHtml(`a<b>&"c'`)).toBe(`a&lt;b&gt;&amp;"c'`);
  });

  test("getUpdates asks for messages only, with the offset and a long poll", async () => {
    const { calls, fetch } = recorder({ ok: true, status: 200, body: { ok: true, result: [] } });
    await makeBotApi({ token: TOKEN, apiUrl: "http://stub", fetch }).getUpdates(12, 50);
    expect(calls[0]!.body).toEqual({ offset: 12, timeout: 50, allowed_updates: ["message"] });
  });

  test("a refusal carries Telegram's words and retry_after, never the token", async () => {
    const { fetch } = recorder({
      ok: false,
      status: 429,
      body: { ok: false, description: `Too Many Requests for bot${TOKEN}`, parameters: { retry_after: 9 } },
    });
    const answer = await makeBotApi({ token: TOKEN, apiUrl: "http://stub", fetch }).sendMessage("42", "hi");
    expect(answer.ok).toBe(false);
    if (answer.ok) return;
    expect(answer.status).toBe(429);
    expect(answer.retryAfterS).toBe(9);
    expect(answer.reason).not.toContain(TOKEN);
  });

  test("a network error never throws and never shows the token", async () => {
    const { fetch } = recorder(new Error(`connect ECONNREFUSED https://api.telegram.org/bot${TOKEN}/getUpdates`));
    const answer = await makeBotApi({ token: TOKEN, apiUrl: "http://stub", fetch }).getUpdates(0, 50);
    expect(answer.ok).toBe(false);
    if (answer.ok) return;
    expect(answer.status).toBe(0);
    expect(answer.reason).toContain("<token>");
    expect(answer.reason).not.toContain(TOKEN);
  });

  test("maskToken leaves text without a token alone", () => {
    expect(maskToken("plain", TOKEN)).toBe("plain");
    expect(maskToken("plain", "")).toBe("plain");
  });
});

describe("telegramBridgeSetup", () => {
  const base = { TELEGRAM_CHAT_BRIDGE_TOKEN: TOKEN, TELEGRAM_CHAT_BRIDGE_CHAT_ID: " 777 ", ADMIN_USER_IDS: "2503" };

  test("off when nothing is set, or only half", () => {
    expect(telegramBridgeSetup({}).config).toBeNull();
    expect(telegramBridgeSetup({ TELEGRAM_CHAT_BRIDGE_TOKEN: TOKEN }).off).toContain("CHAT_ID is empty");
    expect(telegramBridgeSetup({ TELEGRAM_CHAT_BRIDGE_CHAT_ID: "1" }).off).toContain("TOKEN is empty");
    expect(telegramBridgeSetup({ ...base, TELEGRAM_CHAT_BRIDGE_CHAT_ID: "@me" }).off).toContain("not a number");
  });

  test("the alerts bot's settings do not turn it on", () => {
    expect(telegramBridgeSetup({ TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_CHAT_ID: "1", ADMIN_USER_IDS: "1" }).config).toBeNull();
  });

  test("the GM account is the one admin when not named", () => {
    expect(telegramBridgeSetup(base).config).toEqual({ token: TOKEN, chatId: "777", gmUserid: 2503, apiUrl: "https://api.telegram.org" });
  });

  test("with several admins it must be named, and must be one of them", () => {
    expect(telegramBridgeSetup({ ...base, ADMIN_USER_IDS: "1,2503" }).config).toBeNull();
    expect(telegramBridgeSetup({ ...base, ADMIN_USER_IDS: "1,2503", TELEGRAM_CHAT_BRIDGE_GM_USERID: "2503" }).config?.gmUserid).toBe(2503);
    expect(telegramBridgeSetup({ ...base, TELEGRAM_CHAT_BRIDGE_GM_USERID: "99" }).off).toContain("not one of ADMIN_USER_IDS");
  });

  test("the reason it is off never holds the token", () => {
    const setup = telegramBridgeSetup({ ...base, ADMIN_USER_IDS: "" });
    expect(setup.off).not.toContain(TOKEN);
  });

  test("a test address may stand in for Telegram's", () => {
    expect(telegramBridgeSetup({ ...base, TELEGRAM_CHAT_BRIDGE_API_URL: "http://localhost:3683/" }).config?.apiUrl).toBe("http://localhost:3683");
  });
});
