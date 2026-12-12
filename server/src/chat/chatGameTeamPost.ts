import { isAdminUser } from "../config/AdminConfig.js";
import { GLOBAL_CHAT_CHANNEL } from "../config/ChatConfig.js";
import { ChannelType } from "../enums/Chat.js";
import { chatSpeakerOf, type ChatSpeaker } from "./chatIdentity.js";
import { ErrorCode, ServerMessageType } from "./chatProtocol.js";
import { postMessage } from "./chatRooms.js";
import type { ChatClient } from "./chatState.js";

/**
 * A line the server posts in a global room as a game team account, with no
 * chat connection of its own: the owner's replies from Telegram (chat
 * bridge, owner 12 Dec 2026, `services/telegramBridge/`).
 *
 * It goes through {@link postMessage}, the very path a line typed in the
 * game takes, as a stand-in connection that is never registered: so the
 * line carries the GM chip, is masked, filtered, stored in the room's
 * history, published to every chat server and written to the chat log like
 * any GM line, and the owner's own game chat (if open) is not signed out.
 * The chat server's half-second limit between one account's lines is kept
 * by waiting, not refused.
 */

export type GameTeamPost = { readonly posted: true; readonly id?: string } | { readonly posted: false; readonly reason: string };

/** The chat server's limit between one account's lines (`chatRooms.ts` RATE_LIMIT_MS). */
const RATE_LIMIT_MS = 500;

/** When each account's last stand-in line went, so the limit holds across posts. */
const lastPostAt = new Map<number, number>();

/** Forgets the last posts' times (tests). */
export const forgetLastPosts = (): void => lastPostAt.clear();

const REASONS: Partial<Record<ErrorCode, string>> = {
  [ErrorCode.Muted]: "the GM account is muted in chat",
  [ErrorCode.RateLimited]: "too fast; wait a moment",
  [ErrorCode.NotInChannel]: "that room does not exist",
};

export interface GameTeamPostDeps {
  readonly speaker?: (userid: number) => Promise<ChatSpeaker | null>;
  readonly sleep?: (ms: number) => Promise<void>;
}

export const postAsGameTeam = async (
  userid: number,
  text: string,
  channel: string = GLOBAL_CHAT_CHANNEL,
  { speaker = chatSpeakerOf, sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) }: GameTeamPostDeps = {}
): Promise<GameTeamPost> => {
  if (!isAdminUser(userid)) return { posted: false, reason: "the account is not a game team account (ADMIN_USER_IDS)" };
  if (!text.trim()) return { posted: false, reason: "the line is empty" };

  const who = await speaker(userid).catch(() => null);
  if (!who) return { posted: false, reason: "the GM account was not found" };

  const wait = (lastPostAt.get(userid) ?? 0) + RATE_LIMIT_MS - Date.now();
  if (wait > 0) await sleep(wait);

  const told: { type?: string; code?: ErrorCode }[] = [];
  const client: ChatClient = {
    ws: {
      data: { userId: userid, displayName: who.displayName, lastMsgAt: 0 },
      send: (data: string) => {
        told.push(JSON.parse(data));
        return 0;
      },
    } as unknown as ChatClient["ws"],
    ...who,
    channels: new Map([[channel, { type: ChannelType.Global }]]),
    // The account's last stand-in line, so the chat server's own limit applies as to a connection.
    lastMsgAt: lastPostAt.get(userid) ?? 0,
  };

  const posted = await postMessage(client, channel, text);
  lastPostAt.set(userid, client.lastMsgAt);
  if (posted) {
    return posted.hidden ? { posted: false, reason: "the chat filter hid the line" } : { posted: true, ...(posted.id && { id: posted.id }) };
  }
  const error = told.find((frame) => frame.type === ServerMessageType.Error);
  return { posted: false, reason: (error?.code && REASONS[error.code]) || `the chat server refused it (${error?.code ?? "empty line"})` };
};
