import { DISCORD_API_URL } from "./DiscordBotConfig.js";

/**
 * "Connect Discord" (owner, 27 Dec 2026; `services/discordLink/`,
 * docs/discord-link-setup.md): a player links their Discord account, joins
 * the owner's Discord server and gets {@link DISCORD_LINK_SHINY} Shiny once.
 *
 * - `DISCORD_LINK_CLIENT_ID`, `DISCORD_LINK_CLIENT_SECRET`: the Discord
 *   application the player approves.
 * - `DISCORD_LINK_BOT_TOKEN`: that same application's bot, which must be in
 *   the server with the Create Invite permission. Not the reader bot's key
 *   (`DISCORD_BOT_TOKEN`) nor the old sign-in check's (`DISCORD_TOKEN`).
 * - `DISCORD_LINK_GUILD_ID`: the Discord server.
 * - `DISCORD_LINK_HASH_KEY`: scrambles the Discord ids kept in
 *   `bym.discord_link_reward`. Never change it: every old scramble would stop
 *   matching, and each Discord account could be paid again.
 * - `WEB_URL`: the game page; Discord sends the player back to `<WEB_URL>/discord`.
 * - `DISCORD_LINK_API_URL`: Discord's address; only tests and the local check set it.
 *
 * While any is missing, no player sees the button. The dashboard has the
 * on/off switch besides (`services/discordLink/store.ts`). Read on each call
 * so tests can change them.
 */

type Env = Record<string, string | undefined>;

/** The Shiny the goal "Fan-Tastic" pays for connecting, once per game account and once per Discord account (owner, 27 Dec 2026). */
export const DISCORD_LINK_SHINY = 100;

/** The page of the game Discord sends the player back to (`web/src/app/discordReturn.ts`, `web/vercel.json`). */
export const DISCORD_RETURN_PATH = "/discord";

/**
 * What the player is asked to allow: who they are on Discord (no email), and
 * to be added to the server. Nothing else.
 */
export const DISCORD_LINK_SCOPES = "identify guilds.join";

/** How long the player has to approve on Discord's page. */
export const DISCORD_STATE_SECONDS = 600;

/**
 * Connecting with a code (owner, 1 Jan 2027; `services/discordLink/code.ts`):
 * the life of a code, its letters (none that look alike) and its length. 31
 * letters in 8 places are 850,000 million codes, so with
 * {@link CODE_TRIES_AN_HOUR} nobody finds one by guessing.
 */
export const CODE_SECONDS = 600;
export const CODE_LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const CODE_LENGTH = 8;
/** Codes one Discord account may enter in an hour, right or wrong. */
export const CODE_TRIES_AN_HOUR = 10;

/** Where Discord sends the press on the bot's post and the code typed into its box (`middleware/discordInteractions.ts`). Without the API version: Discord keeps this address. */
export const DISCORD_INTERACTIONS_PATH = "/api/discord/interactions";

/** That address in full, or null while `BASE_URL`, the game server's own address, is no web address. */
export const interactionsUrl = (env: Env = process.env): string | null => {
  const base = env["BASE_URL"]?.trim() ?? "";
  return /^https?:/.test(base) && URL.canParse(base) ? new URL(base).origin + DISCORD_INTERACTIONS_PATH : null;
};

export interface DiscordLinkConfig {
  readonly clientId: string;
  readonly clientSecret: string;
  readonly botToken: string;
  readonly guildId: string;
  readonly hashKey: string;
  readonly redirectUrl: string;
  readonly apiUrl: string;
  readonly authorizeUrl: string;
}

export type DiscordLinkSetup =
  | { readonly config: DiscordLinkConfig; readonly off: null }
  /** Why it cannot run, for the dashboard. Never holds a key. */
  | { readonly config: null; readonly off: string };

const ID = /^\d{15,21}$/;

export const discordLinkSetup = (env: Env = process.env): DiscordLinkSetup => {
  const off = (reason: string): DiscordLinkSetup => ({ config: null, off: reason });
  const value = (name: string): string => env[name]?.trim() ?? "";
  for (const name of [
    "DISCORD_LINK_CLIENT_ID",
    "DISCORD_LINK_CLIENT_SECRET",
    "DISCORD_LINK_BOT_TOKEN",
    "DISCORD_LINK_GUILD_ID",
    "DISCORD_LINK_HASH_KEY",
    "WEB_URL",
  ]) {
    if (!value(name)) return off(`${name} is empty`);
  }
  if (!ID.test(value("DISCORD_LINK_CLIENT_ID"))) return off("DISCORD_LINK_CLIENT_ID is not an id");
  if (!ID.test(value("DISCORD_LINK_GUILD_ID"))) return off("DISCORD_LINK_GUILD_ID is not an id");
  if (value("DISCORD_LINK_HASH_KEY").length < 32) return off("DISCORD_LINK_HASH_KEY is shorter than 32 characters");
  if (!URL.canParse(value("WEB_URL"))) return off("WEB_URL is not a web address");
  const apiUrl = (value("DISCORD_LINK_API_URL") || DISCORD_API_URL).replace(/\/+$/, "");
  return {
    config: {
      clientId: value("DISCORD_LINK_CLIENT_ID"),
      clientSecret: value("DISCORD_LINK_CLIENT_SECRET"),
      botToken: value("DISCORD_LINK_BOT_TOKEN"),
      guildId: value("DISCORD_LINK_GUILD_ID"),
      hashKey: value("DISCORD_LINK_HASH_KEY"),
      redirectUrl: new URL(value("WEB_URL")).origin + DISCORD_RETURN_PATH,
      apiUrl,
      authorizeUrl: `${new URL(apiUrl).origin}/oauth2/authorize`,
    },
    off: null,
  };
};
