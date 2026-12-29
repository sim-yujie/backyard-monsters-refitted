/**
 * The Discord bot (owner, 26 Dec 2026; `services/discordBot/`,
 * docs/design/discord-bot.md, docs/discord-bot-setup.md). It reads
 * #suggestions and the tickets and never writes to players.
 *
 * - `DISCORD_BOT_TOKEN`: the bot's own key (not `DISCORD_TOKEN`, which is the
 *   sign-in check's).
 * - `DISCORD_BOT_GUILD_ID`: the Discord server.
 * - `DISCORD_BOT_SUGGESTIONS_CHANNEL_ID`: the #suggestions forum.
 * - `DISCORD_BOT_TICKET_PARENT_IDS`: where the ticket tool puts its tickets,
 *   separated by commas. A category: each channel in it is a ticket. A
 *   channel: each thread in it is a ticket.
 * - `DISCORD_BOT_TICKET_IGNORE_IDS` (optional): channels in there that are no tickets.
 * - `DISCORD_BOT_TEAM_IDS` (optional): Discord accounts of the team, whose
 *   words are not a player's. The server's owner always counts.
 * - `DISCORD_BOT_API_URL`: Discord's address; only tests and the local check set it.
 *
 * It also needs `ANTHROPIC_API_KEY` (`ServiceAccountConfig.ts`). While any
 * needed setting is missing nothing runs. Read on each call so tests can change them.
 */

type Env = Record<string, string | undefined>;

export const DISCORD_API_URL = "https://discord.com/api/v10";

export interface DiscordBotConfig {
  readonly token: string;
  readonly guildId: string;
  /** Null: suggestions are not read. */
  readonly suggestionsId: string | null;
  /** Empty: tickets are not read. */
  readonly ticketParentIds: ReadonlySet<string>;
  readonly ticketIgnoreIds: ReadonlySet<string>;
  readonly teamIds: ReadonlySet<string>;
  readonly apiUrl: string;
}

export type DiscordBotSetup =
  | { readonly config: DiscordBotConfig; readonly off: null }
  /** Why it is off, for the log and the dashboard. Never holds the key. */
  | { readonly config: null; readonly off: string };

const ID = /^\d{15,21}$/;

const idList = (raw: string | undefined): { ids: Set<string>; bad: boolean } => {
  const parts = (raw ?? "").split(/[\s,]+/).filter(Boolean);
  return { ids: new Set(parts), bad: parts.some((part) => !ID.test(part)) };
};

export const discordBotSetup = (env: Env = process.env): DiscordBotSetup => {
  const off = (reason: string): DiscordBotSetup => ({ config: null, off: reason });
  const token = env.DISCORD_BOT_TOKEN?.trim() ?? "";
  if (!token) return off("not set up (DISCORD_BOT_TOKEN is empty)");
  if (!env.ANTHROPIC_API_KEY?.trim()) return off("ANTHROPIC_API_KEY is empty");
  const guildId = env.DISCORD_BOT_GUILD_ID?.trim() ?? "";
  if (!ID.test(guildId)) return off(`DISCORD_BOT_GUILD_ID is ${guildId ? "not an id" : "empty"}`);
  const suggestionsId = env.DISCORD_BOT_SUGGESTIONS_CHANNEL_ID?.trim() || null;
  if (suggestionsId && !ID.test(suggestionsId)) return off("DISCORD_BOT_SUGGESTIONS_CHANNEL_ID is not an id");
  const lists = {
    DISCORD_BOT_TICKET_PARENT_IDS: idList(env.DISCORD_BOT_TICKET_PARENT_IDS),
    DISCORD_BOT_TICKET_IGNORE_IDS: idList(env.DISCORD_BOT_TICKET_IGNORE_IDS),
    DISCORD_BOT_TEAM_IDS: idList(env.DISCORD_BOT_TEAM_IDS),
  };
  for (const [name, list] of Object.entries(lists)) if (list.bad) return off(`${name} holds something that is not an id`);
  if (!suggestionsId && lists.DISCORD_BOT_TICKET_PARENT_IDS.ids.size === 0) {
    return off("DISCORD_BOT_SUGGESTIONS_CHANNEL_ID and DISCORD_BOT_TICKET_PARENT_IDS are both empty");
  }
  return {
    config: {
      token,
      guildId,
      suggestionsId,
      ticketParentIds: lists.DISCORD_BOT_TICKET_PARENT_IDS.ids,
      ticketIgnoreIds: lists.DISCORD_BOT_TICKET_IGNORE_IDS.ids,
      teamIds: lists.DISCORD_BOT_TEAM_IDS.ids,
      apiUrl: (env.DISCORD_BOT_API_URL?.trim() || DISCORD_API_URL).replace(/\/+$/, ""),
    },
    off: null,
  };
};

/** A ticket is read once its player has been quiet this long, so a burst of messages is one question to Claude... */
export const TICKET_QUIET_MS = 2 * 60_000;
/** ...but no later than this after the first of them. */
export const TICKET_MAX_WAIT_MS = 10 * 60_000;

/** The most suggestions in one question to Claude (a backlog); a lone new one goes by itself. */
export const SUGGESTIONS_PER_CALL = 8;

/** The most pictures sent in one question, and the largest one read. */
export const PICTURES_PER_CALL = 6;
export const MAX_PICTURE_BYTES = 5 * 1024 * 1024;

/**
 * Whether a bug keeps its one short summary (cleaned of names) after its
 * ticket is deleted on Discord. Ticket tools delete a ticket when it is
 * closed, so without this every open bug would vanish from the dashboard with
 * it. The link and what the pictures show always go.
 */
export const KEEP_BUG_AFTER_TICKET_DELETED = true;

/** A new suggestion is read this long after it was posted: its words are there by then, and first typos mended. */
export const SUGGESTION_SETTLE_MS = 60_000;

/** After this many failed readings a suggestion or ticket is shown unread. */
export const MAX_READINGS = 3;

/** At most this many messages an hour about critical tickets; the next ones wait and go together in one. */
export const CRITICAL_ALERTS_PER_HOUR = 10;

/** A ticket still not read this long after its first new message means the bot is not keeping up, so a release cannot be called clear. */
export const TICKET_OVERDUE_MS = 30 * 60_000;
