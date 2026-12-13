/**
 * The few Telegram Bot API calls the chat bridge makes (`getUpdates`,
 * `sendMessage`, `setMessageReaction`), with a fetch tests can replace.
 *
 * Never throws: every call answers `ok: true` with Telegram's result, or
 * `ok: false` with a reason, the HTTP status (0 when Telegram could not be
 * reached) and Telegram's `retry_after` when it asks the bridge to slow
 * down. The bot token is part of every address, so it is cut out of any
 * error text before that text goes anywhere.
 */

export type BridgeFetch = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }
) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;

export type BotCall<T> =
  | { readonly ok: true; readonly result: T }
  | { readonly ok: false; readonly status: number; readonly reason: string; readonly retryAfterS: number | null };

/** One Telegram message, as far as the bridge reads it. */
export interface TgMessage {
  readonly message_id: number;
  /** Seconds since the epoch. */
  readonly date: number;
  readonly chat: { readonly id: number; readonly type?: string; readonly username?: string; readonly first_name?: string };
  readonly from?: { readonly id: number; readonly username?: string; readonly first_name?: string; readonly is_bot?: boolean };
  readonly text?: string;
  readonly reply_to_message?: { readonly message_id: number; readonly text?: string };
  /** The part of the replied-to message the owner picked to quote (Telegram's "Reply with quote"). */
  readonly quote?: { readonly text?: string };
}

export interface TgUpdate {
  readonly update_id: number;
  readonly message?: TgMessage;
}

export interface BotApi {
  getUpdates(offset: number, timeoutS: number, signal?: AbortSignal): Promise<BotCall<TgUpdate[]>>;
  /**
   * `parseMode: "HTML"` lets the bridge bold a speaker's name; the caller must
   * then escape every player's word ({@link escapeHtml}) and keep the text
   * within {@link TG_MAX_TEXT} itself, as markup cannot be cut safely.
   */
  sendMessage(chatId: string, text: string, replyTo?: number, parseMode?: "HTML"): Promise<BotCall<{ message_id: number }>>;
  react(chatId: string, messageId: number, emoji: string): Promise<BotCall<boolean>>;
}

/** Telegram's own limit on one message. */
export const TG_MAX_TEXT = 4096;

/** Makes a player's words safe inside a Telegram HTML message (the only three characters Telegram needs escaped). */
export const escapeHtml = (text: string): string => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Cuts the token out of any text (an address in a network error carries it). */
export const maskToken = (text: string, token: string): string => (token ? text.split(token).join("<token>") : text);

export const makeBotApi = ({
  token,
  apiUrl,
  fetch: doFetch = fetch as unknown as BridgeFetch,
}: {
  token: string;
  apiUrl: string;
  fetch?: BridgeFetch;
}): BotApi => {
  const call = async <T>(method: string, params: Record<string, unknown>, signal?: AbortSignal): Promise<BotCall<T>> => {
    let response;
    try {
      response = await doFetch(`${apiUrl}/bot${token}/${method}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(params),
        ...(signal && { signal }),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return { ok: false, status: 0, reason: maskToken(`Telegram could not be reached: ${message}`, token).slice(0, 300), retryAfterS: null };
    }
    let body: { ok?: unknown; result?: unknown; description?: unknown; parameters?: { retry_after?: unknown } } = {};
    try {
      body = JSON.parse(await response.text());
    } catch {
      // Not JSON (a proxy's error page); the status says enough.
    }
    if (response.ok && body.ok === true) return { ok: true, result: body.result as T };
    const description = typeof body.description === "string" ? `: ${body.description.slice(0, 200)}` : "";
    const retry = Number(body.parameters?.retry_after);
    return {
      ok: false,
      status: response.status,
      reason: maskToken(`Telegram answered ${response.status}${description}`, token),
      retryAfterS: Number.isFinite(retry) && retry > 0 ? retry : null,
    };
  };

  return {
    getUpdates: (offset, timeoutS, signal) =>
      call<TgUpdate[]>("getUpdates", { offset, timeout: timeoutS, allowed_updates: ["message"] }, signal),
    sendMessage: (chatId, text, replyTo, parseMode) =>
      call<{ message_id: number }>("sendMessage", {
        chat_id: chatId,
        // Plain text unless the caller built escaped HTML; never a link preview.
        text: !parseMode && text.length > TG_MAX_TEXT ? `${text.slice(0, TG_MAX_TEXT - 1)}…` : text,
        ...(parseMode && { parse_mode: parseMode }),
        link_preview_options: { is_disabled: true },
        ...(replyTo !== undefined && { reply_parameters: { message_id: replyTo, allow_sending_without_reply: true } }),
      }),
    react: (chatId, messageId, emoji) =>
      call<boolean>("setMessageReaction", { chat_id: chatId, message_id: messageId, reaction: [{ type: "emoji", emoji }] }),
  };
};
