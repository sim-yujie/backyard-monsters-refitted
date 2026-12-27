/** Why a Discord account was not connected, and the words the player reads. Short and factual. */
export const LINK_REFUSALS = {
  off: "Connecting Discord is switched off right now.",
  tutorial: "Finish the tutorial first, then connect Discord.",
  expired: "That took too long. Try again.",
  wrongAccount: "You started this with another game account. Sign in to that one, or start again here.",
  tooNew: "This Discord account is less than 7 days old. Try again when it is older.",
  linkedElsewhere: "This Discord account is connected to another game account.",
  otherLinked: "Your game account is connected to another Discord account. Disconnect that one first.",
  discordBanned: "This Discord account is banned from our Discord server.",
  serverFull: "Our Discord server is full right now. Try again later.",
  tooManyServers: "Your Discord account has joined as many servers as Discord allows. Leave one and try again.",
  discordUnverified: "Discord wants you to verify your Discord account first. Do that in Discord, then try again.",
  notInServer: "You are not in our Discord server yet. Try again.",
  discordDown: "Discord did not answer. Try again in a few minutes.",
  noYard: "Your yard could not be found. Reload the game and try again.",
  tooOften: "You have tried this a lot. Wait an hour and try again.",
} as const;

export type LinkRefusal = keyof typeof LINK_REFUSALS;
