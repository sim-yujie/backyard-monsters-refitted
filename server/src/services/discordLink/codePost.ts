import type { EntityManager } from "@mikro-orm/postgresql";

import type { DiscordLinkConfig } from "../../config/DiscordLinkConfig.js";

/**
 * Our bot's post with the button "Connect my game", as `bym.game_setting`
 * keeps it under {@link POST_KEY}: put up from the dashboard
 * (`putUpPost.ts`). `publicKey` checks that a press really comes from Discord
 * (`interactions.ts`); it is public, not a secret. It is stored before the
 * post, since Discord tries our address first; `channelId` and `messageId`
 * are null until then, and players are offered no code.
 */

export const POST_KEY = "discord_link_code";

export interface CodePost {
  readonly appId: string;
  readonly guildId: string;
  readonly publicKey: string;
  readonly channelId: string | null;
  readonly messageId: string | null;
}

const ID = /^\d{15,21}$/;
const isId = (value: unknown): value is string => typeof value === "string" && ID.test(value);

export const codePostOf = (value: unknown): CodePost | null => {
  const { appId, guildId, publicKey, channelId, messageId } = (value ?? {}) as Record<string, unknown>;
  if (!isId(appId) || !isId(guildId) || typeof publicKey !== "string" || !/^[0-9a-f]{64}$/i.test(publicKey)) return null;
  const up = isId(channelId) && isId(messageId);
  return { appId, guildId, publicKey, channelId: up ? channelId : null, messageId: up ? messageId : null };
};

/** Whether what is stored belongs to the application and server in the keys. */
export const isOurs = (post: CodePost | null, config: DiscordLinkConfig | null): post is CodePost =>
  post !== null && config !== null && post.appId === config.clientId && post.guildId === config.guildId;

/** The address of the channel with the post; null until it is up. */
export const codeChannel = (post: CodePost | null, config: DiscordLinkConfig | null): string | null =>
  isOurs(post, config) && post.channelId !== null ? `https://discord.com/channels/${post.guildId}/${post.channelId}` : null;

export const readCodePost = async (em: EntityManager): Promise<CodePost | null> => {
  const [row] = await em.execute<{ value: unknown }[]>(`SELECT value FROM bym.game_setting WHERE key = ?`, [POST_KEY]);
  return codePostOf(row?.value);
};

export const saveCodePost = (em: EntityManager, post: CodePost, by: number): Promise<unknown> =>
  em.execute(
    `INSERT INTO bym.game_setting (key, value, updated_at, updated_by) VALUES (?, ?::jsonb, now(), ?)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now(), updated_by = EXCLUDED.updated_by`,
    [POST_KEY, JSON.stringify(post), by]
  );
