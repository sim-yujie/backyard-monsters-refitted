import { fairLength } from "../chat/emojiText.js";
import type { TgMessage, TgUpdate } from "./botApi.js";
import { formatLine, type ForwardLine } from "./outbox.js";

/**
 * The owner's Telegram messages on their way into global chat (chat bridge,
 * owner 12 Dec 2026).
 *
 * Only the owner's own chat (`TELEGRAM_CHAT_BRIDGE_CHAT_ID`) is listened
 * to: a message from any other chat is logged and gets no answer. A text
 * message is posted to global chat as the GM account, through the chat
 * server's own path (`chat/chatGameTeamPost.ts`), so it carries the GM chip
 * and is filtered and logged like a line typed in the game. Posted: the
 * owner's message gets a 👍. Not posted: the bot answers why.
 *
 * Replying to a forwarded line starts the chat line with "@name". A message
 * holding several lines names the speaker only if there is one, or if the
 * owner quoted part of one line ("Reply with quote").
 */

/** A message older than this (the game server was away) is not posted. */
export const STALE_MS = 10 * 60 * 1000;
/** The chat server's own limit on a line (`chatRooms.ts` MAX_MSG_LEN). */
export const MAX_CHAT_LINE = 200;

export const HELP_TEXT =
  "BYMR global chat bridge. Every global chat line comes here. Send a text message to post it in global chat as your GM account. " +
  "Reply to a line to start yours with @name. Lines are at most 200 characters.";

export type GmPostResult = { readonly posted: true; readonly id?: string } | { readonly posted: false; readonly reason: string };

export type InboundOutcome =
  | "no-message"
  | "other-chat"
  | "from-bot"
  | "not-text"
  | "command"
  | "stale"
  | "off"
  | "too-long"
  | "posted"
  | "refused";

export interface InboundDeps {
  readonly chatId: string;
  readonly postAsGm: (text: string) => Promise<GmPostResult>;
  readonly reply: (text: string, replyTo: number) => Promise<void>;
  readonly react: (messageId: number) => Promise<void>;
  readonly enabled: () => boolean;
  /** Who a reply is to, from the forwarded message it answers; null when unknown or not one speaker. */
  readonly speakerFor: (message: TgMessage) => string | null;
  readonly now: () => number;
  readonly warn: (message: string) => void;
}

/** "[45] Bob" → "Bob". */
export const usernameOf = (displayName: string): string => displayName.replace(/^\[\d+\]\s*/, "");

/**
 * Forwarded messages the owner may reply to, newest kept: Telegram message id
 * → the lines in it. In memory only: after a restart a reply to an older
 * message simply has no "@name".
 */
export class ForwardedMessages {
  private readonly byId = new Map<number, readonly ForwardLine[]>();

  constructor(
    private readonly gmUserid: number,
    private readonly cap = 1_000
  ) {}

  remember(messageId: number, lines: readonly ForwardLine[]): void {
    this.byId.set(messageId, lines);
    while (this.byId.size > this.cap) this.byId.delete(this.byId.keys().next().value!);
  }

  speakerFor(message: TgMessage): string | null {
    const target = message.reply_to_message?.message_id;
    if (target === undefined) return null;
    const lines = this.byId.get(target)?.filter((line) => line.userId !== this.gmUserid);
    if (!lines?.length) return null;
    const quote = message.quote?.text?.trim();
    if (quote) {
      const quoted = lines.find((line) => formatLine(line).includes(quote));
      if (quoted) return usernameOf(quoted.displayName);
    }
    const speakers = new Set(lines.map((line) => line.userId));
    return speakers.size === 1 ? usernameOf(lines[0]!.displayName) : null;
  }
}

const sender = (message: TgMessage): string => {
  const from = message.from;
  return from ? `user ${from.id}${from.username ? ` @${from.username}` : ""}` : "no sender";
};

/** Handles one update from Telegram; never throws on the owner's words. */
export const handleUpdate = async (update: TgUpdate, deps: InboundDeps): Promise<InboundOutcome> => {
  const message = update.message;
  if (!message) return "no-message";

  if (String(message.chat.id) !== deps.chatId) {
    deps.warn(`Telegram chat bridge: ignored a message from chat ${message.chat.id} (${sender(message)}); only the owner's chat may post`);
    return "other-chat";
  }
  if (message.from?.is_bot) return "from-bot";

  const id = message.message_id;
  const text = message.text?.trim();
  if (!text) {
    await deps.reply("Not posted: only text messages can go into chat.", id);
    return "not-text";
  }

  if (text.startsWith("/")) {
    await deps.reply(HELP_TEXT, id);
    return "command";
  }

  const ageMs = deps.now() - message.date * 1000;
  if (ageMs > STALE_MS) {
    await deps.reply(
      `Not posted: this message is ${Math.round(ageMs / 60_000)} minutes old (the game server was away). Send it again if it still fits.`,
      id
    );
    return "stale";
  }

  if (!deps.enabled()) {
    await deps.reply("Not posted: the chat bridge is switched off on the dashboard (Chat page).", id);
    return "off";
  }

  const speaker = deps.speakerFor(message);
  const line = `${speaker ? `@${speaker} ` : ""}${text.replace(/\s+/g, " ")}`;
  // Counted as chat itself counts: an emoji is two characters.
  const length = fairLength(line);
  if (length > MAX_CHAT_LINE) {
    await deps.reply(`Not posted: ${length} characters; a chat line is at most ${MAX_CHAT_LINE}.`, id);
    return "too-long";
  }

  const result = await deps.postAsGm(line);
  if (result.posted) {
    await deps.react(id);
    return "posted";
  }
  await deps.reply(`Not posted: ${result.reason}.`, id);
  return "refused";
};
