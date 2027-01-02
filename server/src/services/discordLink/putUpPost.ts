import type { EntityManager } from "@mikro-orm/postgresql";

import { DISCORD_LINK_SHINY, discordLinkSetup, interactionsUrl, type DiscordLinkConfig, type DiscordLinkSetup } from "../../config/DiscordLinkConfig.js";
import { logger } from "../../utils/logger.js";
import { isOurs, readCodePost, saveCodePost, type CodePost } from "./codePost.js";
import { BUTTON_ID } from "./interactions.js";
import type { LinkFetch } from "./oauth.js";

/**
 * Sets up connecting with a code, from the dashboard: looks whether our bot
 * may post in the owner's channel, tells Discord our address for presses
 * (Discord tries it at once, with right and wrong signatures), and puts up
 * the post with the button, or brings the one already there up to date. Each
 * part may be done again, so after a failure the owner presses once more.
 *
 * https://docs.discord.com/developers/resources/application#edit-current-application
 * https://docs.discord.com/developers/resources/channel#get-channel-member-permissions
 * https://docs.discord.com/developers/resources/message#create-message
 */

export interface PutUpDeps {
  readonly em: () => EntityManager;
  readonly setup?: () => DiscordLinkSetup;
  readonly fetch?: LinkFetch;
  readonly address?: () => string | null;
}

const TIMEOUT_MS = 15_000;
const TEXT_CHANNEL = 0;
const ADMINISTRATOR = 1n << 3n;
const VIEW_CHANNEL = 1n << 10n;
const SEND_MESSAGES = 1n << 11n;
/** Discord's error numbers (https://docs.discord.com/developers/topics/opcodes-and-status-codes). */
const MISSING_ACCESS = 50001;
const MISSING_PERMISSIONS = 50013;

/** The post. Its words are the game's: `web/src/ui/discord/codeWay.ts` has the buttons it names. */
export const postBody = () => ({
  content: [
    "**Connect your game**",
    "1. In the game, open **Join Our Discord** and press **Connect with a code**.",
    "2. Press the button below and enter the code.",
    "",
    `Then collect ${DISCORD_LINK_SHINY} Shiny in Goals, once per player. Your Discord account must be at least 7 days old.`,
    "Only enter a code from your own game, never one somebody sent you.",
  ].join("\n"),
  components: [{ type: 1, components: [{ type: 2, style: 1, label: "Connect my game", custom_id: BUTTON_ID }] }],
  allowed_mentions: { parse: [] },
});

/** Stops with the words for the owner. */
class Stop extends Error {}

const putUp = async ({ em, fetch: doFetch = fetch }: PutUpDeps, config: DiscordLinkConfig, address: string, channel: string, by: number): Promise<void> => {
  const call = async (what: string, method: string, path: string, body?: object): Promise<{ status: number; code: number; data: any }> => {
    let status: number;
    let data: any;
    try {
      const response = await doFetch(config.apiUrl + path, {
        method,
        headers: { Authorization: `Bot ${config.botToken}`, "User-Agent": "DiscordBot (https://discord.com, 1.0)", ...(body && { "Content-Type": "application/json" }) },
        ...(body && { body: JSON.stringify(body) }),
        redirect: "error",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      status = response.status;
      data = await response.json().catch(() => null);
    } catch {
      throw new Stop(`Discord did not respond (${what}). Try again in a few minutes.`);
    }
    if (status === 401) throw new Stop("Discord refused the bot token. See steps 4 and 5 in docs/discord-link-setup.md.");
    if (status === 429) throw new Stop(`Discord asks to wait ${Math.ceil(Number(data?.retry_after) || 60)} seconds. Then press again.`);
    if (status >= 500) throw new Stop(`Discord has trouble right now (${what}, status ${status}). Try again in a few minutes.`);
    return { status, code: Number(data?.code) || 0, data };
  };
  const unexpected = (what: string, { status, code }: { status: number; code: number }): Stop => new Stop(`Discord refused ${what} (status ${status}, code ${code || "none"}).`);

  // The channel, and what the bot may do there.
  const found = await call("looking at the channel", "GET", `/channels/${channel}`);
  const unseen = "The bot cannot see this channel. In the channel's settings, under Permissions, add the bot and allow View Channel and Send Messages.";
  if (found.status === 404) throw new Stop("Discord has no channel with this ID. Right-click the channel and press Copy Channel ID.");
  if (found.status === 403) throw new Stop(unseen);
  if (found.status !== 200) throw unexpected("to show the channel", found);
  if (found.data?.guild_id !== config.guildId) throw new Stop("This channel is not in your Discord server.");
  if (found.data.type !== TEXT_CHANNEL) throw new Stop("This is not a text channel. Make a normal text channel for the post.");
  const app = await call("looking at the application", "GET", "/applications/@me");
  const key: unknown = app.data?.verify_key;
  if (app.status !== 200 || typeof key !== "string" || !/^[0-9a-f]{64}$/i.test(key)) throw unexpected("to show the application", app);
  if (app.data.id !== config.clientId) throw new Stop("The bot token belongs to another application than the Client ID. See step 4 in docs/discord-link-setup.md.");
  const may = await call("looking at the bot's permissions", "GET", `/channels/${channel}/permissions/member/${app.data.bot?.id ?? config.clientId}`);
  if (may.status === 403) throw new Stop(unseen);
  // Without an answer here the post itself shows whether the bot may.
  if (may.status === 200 && /^\d+$/.test(String(may.data?.permissions))) {
    const allowed = BigInt(may.data.permissions);
    if (!(allowed & ADMINISTRATOR) && !(allowed & VIEW_CHANNEL)) throw new Stop(unseen);
    if (!(allowed & ADMINISTRATOR) && !(allowed & SEND_MESSAGES)) throw new Stop("The bot may not write in this channel. In the channel's settings, under Permissions, allow Send Messages for the bot.");
  }

  // The key first: Discord tries the address before it answers, and every server must know the key by then.
  const stored = await readCodePost(em());
  const before = isOurs(stored, config) ? stored : null;
  const post: CodePost = { appId: config.clientId, guildId: config.guildId, publicKey: key, channelId: before?.channelId ?? null, messageId: before?.messageId ?? null };
  await saveCodePost(em(), post, by);
  const told = await call("saving our address", "PATCH", "/applications/@me", { interactions_endpoint_url: address });
  if (told.status === 400) throw new Stop(`Discord could not use our address, ${address}. The game server must be reachable there. Try again in a minute.`);
  if (told.status !== 200) throw unexpected("our address", told);

  // The post: the same one again, or a new one.
  const cannotWrite = (answer: { status: number; code: number }): Stop =>
    answer.code === MISSING_ACCESS || answer.code === MISSING_PERMISSIONS ? new Stop("The bot may not write in this channel. In the channel's settings, under Permissions, allow View Channel and Send Messages for the bot.") : unexpected("the post", answer);
  if (post.channelId === channel && post.messageId) {
    const edited = await call("updating the post", "PATCH", `/channels/${channel}/messages/${post.messageId}`, postBody());
    if (edited.status === 200) return;
    if (edited.status !== 404) throw cannotWrite(edited);
  }
  const made = await call("putting up the post", "POST", `/channels/${channel}/messages`, postBody());
  if (made.status !== 200 || !/^\d{15,21}$/.test(String(made.data?.id))) throw cannotWrite(made);
  await saveCodePost(em(), { ...post, channelId: channel, messageId: made.data.id }, by);
  if (post.channelId && post.channelId !== channel && post.messageId) {
    await call("taking down the old post", "DELETE", `/channels/${post.channelId}/messages/${post.messageId}`).catch(() => undefined);
  }
};

let running = false;

/** Null when it is up; otherwise what to do about it, for the owner. */
export const putUpPost = async (deps: PutUpDeps, channel: unknown, by: number): Promise<string | null> => {
  const { config, off } = (deps.setup ?? discordLinkSetup)();
  if (!config) return `Connect Discord is not set up: ${off}.`;
  const address = (deps.address ?? interactionsUrl)();
  if (!address) return "BASE_URL, the game server's own address, is missing on the server.";
  const id = String(channel ?? "").trim();
  if (!/^\d{15,21}$/.test(id)) return "This is not a channel ID. Right-click the channel in Discord and press Copy Channel ID.";
  if (running) return "This is already being done. Wait a moment.";
  running = true;
  try {
    await putUp(deps, config, address, id, by);
    return null;
  } catch (error) {
    if (!(error instanceof Stop)) throw error;
    logger.warn(`Connect Discord: the post for codes is not up: ${error.message}`);
    return error.message;
  } finally {
    running = false;
  }
};
