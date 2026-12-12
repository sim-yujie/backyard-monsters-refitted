import { adminUserIds } from "./AdminConfig.js";

/**
 * The global chat's Telegram bridge (owner, 12 Dec 2026, beta 12;
 * `services/telegramBridge/`, docs/alerts.md "Global chat bridge").
 *
 * - `TELEGRAM_CHAT_BRIDGE_TOKEN` — the bridge's own bot (made with
 *   @BotFather). Its own bot, not the alerts bot (`TELEGRAM_BOT_TOKEN`), so
 *   alerts never drown in chat lines and the alerts' `chat-id` lookup never
 *   fights the bridge's long poll for the bot's updates.
 * - `TELEGRAM_CHAT_BRIDGE_CHAT_ID` — the owner's private chat with that bot.
 *   Only messages from this chat are posted into the game; every other chat
 *   is ignored and logged. Global chat lines are sent here.
 * - `TELEGRAM_CHAT_BRIDGE_GM_USERID` — the game account the owner's replies
 *   are posted as. Must be one of `ADMIN_USER_IDS` (that is what gives the GM
 *   chip). Unset: the one `ADMIN_USER_IDS` account, when there is exactly one.
 * - `TELEGRAM_CHAT_BRIDGE_API_URL` — Telegram's address; tests and the local
 *   end-to-end check point it at a fake. Unset: https://api.telegram.org.
 *
 * The bridge is off unless the token and the chat id are set and the GM
 * account is valid. Read on each call so tests can change them.
 */

export const TELEGRAM_DEFAULT_API_URL = "https://api.telegram.org";

export interface TelegramBridgeConfig {
  readonly token: string;
  readonly chatId: string;
  readonly gmUserid: number;
  readonly apiUrl: string;
}

export type TelegramBridgeSetup =
  | { readonly config: TelegramBridgeConfig; readonly off: null }
  /** Why it is off, said once at boot and on the dashboard. Never holds the token. */
  | { readonly config: null; readonly off: string };

export const telegramBridgeSetup = (env: Record<string, string | undefined> = process.env): TelegramBridgeSetup => {
  const token = env.TELEGRAM_CHAT_BRIDGE_TOKEN?.trim() ?? "";
  const chatId = env.TELEGRAM_CHAT_BRIDGE_CHAT_ID?.trim() ?? "";
  if (!token && !chatId) return { config: null, off: "not set up (TELEGRAM_CHAT_BRIDGE_TOKEN and TELEGRAM_CHAT_BRIDGE_CHAT_ID are empty)" };
  if (!token) return { config: null, off: "TELEGRAM_CHAT_BRIDGE_TOKEN is empty" };
  if (!chatId) return { config: null, off: "TELEGRAM_CHAT_BRIDGE_CHAT_ID is empty" };
  if (!/^-?\d+$/.test(chatId)) return { config: null, off: "TELEGRAM_CHAT_BRIDGE_CHAT_ID is not a number" };

  const admins = adminUserIds(env);
  const rawGm = env.TELEGRAM_CHAT_BRIDGE_GM_USERID?.trim() ?? "";
  let gmUserid: number;
  if (rawGm) {
    gmUserid = Number(rawGm);
    if (!/^\d+$/.test(rawGm) || !admins.has(gmUserid)) {
      return { config: null, off: "TELEGRAM_CHAT_BRIDGE_GM_USERID is not one of ADMIN_USER_IDS" };
    }
  } else {
    if (admins.size !== 1) return { config: null, off: "TELEGRAM_CHAT_BRIDGE_GM_USERID is empty and ADMIN_USER_IDS does not name exactly one account" };
    gmUserid = [...admins][0]!;
  }

  const apiUrl = (env.TELEGRAM_CHAT_BRIDGE_API_URL?.trim() || TELEGRAM_DEFAULT_API_URL).replace(/\/+$/, "");
  return { config: { token, chatId, gmUserid, apiUrl }, off: null };
};
