import { ChatControlType } from "../enums/Chat.js";
import { redis } from "../server.js";
import { logger } from "../utils/logger.js";

export const CHAT_CONTROL_CHANNEL = "chat:control";

export type ChatControlMessage =
  | { type: ChatControlType.AllianceEvict; userId: number }
  | { type: ChatControlType.AllianceRank; userId: number }
  | {
      type: ChatControlType.CountryEvict;
      userId: number;
      /** The room the player's new country gives them, left alone; null leaves every country room. */
      keep: string | null;
    }
  | {
      type: ChatControlType.Kick;
      userId: number;
      /** When the ban ends (ms), null for good. */
      until: number | null;
      /** What the player is told. */
      text: string;
      /** The owner's reason alone, for the game to word in the player's own time. */
      banReason: string;
    }
  | { type: ChatControlType.Notice; userId: number }
  | { type: ChatControlType.SignedOut; userId: number }
  | {
      type: ChatControlType.Mute;
      userId: number;
      /** No lines before this (ms); 0 lifts the mute. */
      until: number;
    }
  | { type: ChatControlType.Moderators }
  | { type: ChatControlType.WatchWords }
  | { type: ChatControlType.TelegramBridge }
  | { type: ChatControlType.Mail; userId: number }
  | { type: ChatControlType.DiscordLinked; userId: number };

/**
 * Forces a player out of their alliance chat channel.
 *
 * Membership is written by the API process while the channel roster lives in the
 * chat process, so a player kicked or removed mid-session would otherwise keep
 * reading their old alliance's messages until they happened to disconnect.
 *
 * @param {number} userId - The player to evict.
 */
export const disconnectAllianceChat = async (userId: number) => {
  const message: ChatControlMessage = { type: ChatControlType.AllianceEvict, userId };

  await redis
    .publish(CHAT_CONTROL_CHANNEL, JSON.stringify(message))
    .catch((err) => logger.error(`Chat control publish failed for user ${userId}: ${err}`));
};

/**
 * Tells the chat gateway a player's alliance rank changed (made an Officer or
 * a Member, or leadership changed hands), so an open chat box shows or drops
 * Pin at once. The rank itself is read from the database, never from here.
 *
 * @param {number} userId - The player whose rank changed.
 */
export const refreshAllianceRank = async (userId: number) => {
  const message: ChatControlMessage = { type: ChatControlType.AllianceRank, userId };

  await redis
    .publish(CHAT_CONTROL_CHANNEL, JSON.stringify(message))
    .catch((err) => logger.error(`Chat control publish failed for user ${userId}: ${err}`));
};

/**
 * Takes a player out of their country chat room after their country changed.
 *
 * The country is written by the API process (`/player/settings`) while the
 * room roster lives in the chat process, as with alliances. The client joins
 * its new room (if the new country has one) on its own afterwards; that room
 * is named in `keep`, so a join that overtakes this message is not undone.
 *
 * @param {number} userId - The player whose country changed.
 * @param {string | null} keep - The room of the player's new country, if it has one.
 */
export const disconnectCountryChat = async (userId: number, keep: string | null) => {
  const message: ChatControlMessage = { type: ChatControlType.CountryEvict, userId, keep };

  await redis
    .publish(CHAT_CONTROL_CHANNEL, JSON.stringify(message))
    .catch((err) => logger.error(`Chat control publish failed for user ${userId}: ${err}`));
};

/**
 * Tells the chat gateway about a moderation step from the dashboard
 * (`services/admin/moderation.ts`): a ban closes the player's chat connection
 * with the reason, a mute is applied to the open connection at once, and a
 * warning or mute nudges their game to show its pop-up. A player with no
 * open connection is simply not found by the gateway.
 *
 * @param {ChatControlMessage} message - A Kick, Notice or Mute.
 */
export const publishModeration = async (
  message: Extract<ChatControlMessage, { type: ChatControlType.Kick | ChatControlType.SignedOut | ChatControlType.Notice | ChatControlType.Mute }>,
) => {
  await redis
    .publish(CHAT_CONTROL_CHANNEL, JSON.stringify(message))
    .catch((err) => logger.error(`Chat control publish failed for user ${message.userId}: ${err}`));
};

/**
 * Tells the chat gateway the owner changed the chat moderators list
 * (`services/admin/chatModerators.ts`), so the next line and history read
 * use the new list. The gateway also reads it every minute, in case this
 * message is lost.
 */
export const publishModeratorsChanged = async () => {
  const message: ChatControlMessage = { type: ChatControlType.Moderators };

  await redis
    .publish(CHAT_CONTROL_CHANNEL, JSON.stringify(message))
    .catch((err) => logger.error(`Chat control publish failed for the moderators list: ${err}`));
};

/**
 * Tells the chat gateway the player has new mail (`services/mail/mailNudge.ts`),
 * so their game asks for it at once instead of at the next save. Carries no
 * mail text: the game fetches what is new over HTTP (`/player/mailstatus`).
 */
export const publishMailNudge = async (userId: number) => {
  const message: ChatControlMessage = { type: ChatControlType.Mail, userId };

  await redis
    .publish(CHAT_CONTROL_CHANNEL, JSON.stringify(message))
    .catch((err) => logger.error(`Chat control publish failed for mail to user ${userId}: ${err}`));
};

/**
 * Tells the chat gateway the player's Discord account was connected with a
 * code (`services/discordLink/code.ts`), so the window open in their game
 * shows it. It names neither the code nor the Discord account.
 */
export const publishDiscordLinked = async (userId: number) => {
  const message: ChatControlMessage = { type: ChatControlType.DiscordLinked, userId };

  await redis
    .publish(CHAT_CONTROL_CHANNEL, JSON.stringify(message))
    .catch((err) => logger.error(`Chat control publish failed for user ${userId}: ${err}`));
};

/**
 * Tells the chat gateway the owner changed the chat filter's watched words
 * (the dashboard's Chat filter tab), so the next line uses the new list. The
 * gateway also reads it every minute, in case this message is lost.
 */
export const publishWatchWordsChanged = async () => {
  const message: ChatControlMessage = { type: ChatControlType.WatchWords };

  await redis
    .publish(CHAT_CONTROL_CHANNEL, JSON.stringify(message))
    .catch((err) => logger.error(`Chat control publish failed for the watched words: ${err}`));
};

/**
 * Tells every chat server the owner switched the Telegram chat bridge on or
 * off (`services/telegramBridge/bridgeSwitch.ts`), so the one running it reads
 * the switch again at once.
 */
export const publishTelegramBridgeChanged = async () => {
  const message: ChatControlMessage = { type: ChatControlType.TelegramBridge };

  await redis
    .publish(CHAT_CONTROL_CHANNEL, JSON.stringify(message))
    .catch((err) => logger.error(`Chat control publish failed for the Telegram bridge switch: ${err}`));
};
