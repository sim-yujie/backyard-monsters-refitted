/** Why a Discord account was not connected, and the words the player reads. Short and factual. */
export const LINK_REFUSALS = {
  off: "Connecting Discord is switched off right now.",
  tutorial: "Finish the tutorial first, then join our Discord.",
  expired: "That took too long. Try again.",
  wrongCode: "This code is wrong or too old. Get a new code in the game.",
  wrongAccount: "You started this with another game account. Sign in to that one, or start again here.",
  tooNew: "This Discord account is less than 7 days old. Try again when it is older.",
  linkedElsewhere: "This Discord account is connected to another game account.",
  otherLinked: "Your game account is connected to another Discord account. Disconnect that one first.",
  discordBanned: "This Discord account is banned from our Discord server.",
  serverFull: "Our Discord server is full right now. Try again later.",
  tooManyServers: "Your Discord account is in as many servers as Discord allows. Leave one server and try again.",
  discordUnverified: "Your Discord account is not verified. Verify it in Discord, then try again.",
  notInServer: "You are not in our Discord server yet. Try again.",
  discordDown: "Discord did not respond. Try again in a few minutes.",
  noYard: "Your yard could not be found. Reload the game and try again.",
  maintenance: "The game is closed for maintenance. Try again when it is open.",
  tooOften: "Too many tries. Wait an hour and try again.",
} as const;

export type LinkRefusal = keyof typeof LINK_REFUSALS;
