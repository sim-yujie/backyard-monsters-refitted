/**
 * What kind of room a channel is, which decides where its messages are stored
 * and which name form they carry.
 *
 * @enum {string}
 */
export enum ChannelType {
  Alliance = "alliance",
  Global = "global",
  /** A country's room (every country has one): stored and named like Global, joined only from the player's stored country. */
  Country = "country",
}

/**
 * A command published on the chat control channel, telling the gateway to act on
 * a connection rather than deliver a message.
 *
 * @enum {string}
 */
export enum ChatControlType {
  AllianceEvict = "alliance_evict",
  /** The player's alliance rank changed: tell their chat box whether they may pin (`chat/chatPins.ts`). */
  AllianceRank = "alliance_rank",
  /** The player changed their country: out of the old country room. */
  CountryEvict = "country_evict",
  /** The game team banned the player: tell them and close the connection. */
  Kick = "kick",
  /** The account was signed out everywhere: close the connection. The game needs a new sign-in to come back. */
  SignedOut = "signed_out",
  /** The game team warned or muted the player: tell their game to show it. */
  Notice = "notice",
  /** The game team muted (or unmuted) the player: `until` in ms, 0 for none. */
  Mute = "mute",
  /** The owner changed the chat moderators list: read it again. */
  Moderators = "moderators",
  /** New mail for the player (`services/mail/mailNudge.ts`): tell their game to look. */
  Mail = "mail",
  /** The player's Discord account was connected from Discord's side (`services/discordLink/code.ts`): tell their game to look. */
  DiscordLinked = "discord_linked",
  /** The owner changed the chat filter's watched words (`services/chat/watchWords.ts`): read them again. */
  WatchWords = "watch_words",
  /** The owner switched the Telegram chat bridge on or off (`services/telegramBridge/bridgeSwitch.ts`): read it again. */
  TelegramBridge = "telegram_bridge",
}
