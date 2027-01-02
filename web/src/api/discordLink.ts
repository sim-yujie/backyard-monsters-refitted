import { ApiError, post, postJson } from "./http";
import type { ApiEnvelope } from "./types";

/**
 * "Connect Discord" (server `controllers/discordLink/routes.ts`). Whether to
 * show it comes with the Events answer (`api/events.ts` `discordLink`). A
 * refusal is a 409 whose words are for the player and whose `reason` says which.
 */
export interface DiscordLinkView {
  /** Off, only an already connected player still gets a view, to disconnect. */
  readonly available: boolean;
  readonly linked: boolean;
  /** The connected Discord username. */
  readonly name: string | null;
  /** The Shiny connecting earns this player now, to collect in Goals; 0 once earned. */
  readonly shiny: number;
  /** The Discord channel where a code from the game is entered; null (or missing, from an older server) while the game offers no code. */
  readonly code?: string | null;
}

/** A one-use code to enter in our Discord server (`ui/discord/codeWay.ts`). */
export interface DiscordCode {
  /** "K7PM-3XQD" */
  readonly code: string;
  /** How long it still works. */
  readonly seconds: number;
  /** The address of the channel with our bot's post. */
  readonly channel: string;
}

export interface DiscordLinkFinish extends ApiEnvelope {
  /** The Shiny now waiting in Goals; 0 when this game account or Discord account earned it before. */
  waiting: number;
  discordLink: DiscordLinkView;
}

const PATH = "/api/:apiVersion/player/discord";

export const discordLinkApi = {
  /** Discord's own approval page for this player. */
  start: async (): Promise<string> => (await post<ApiEnvelope & { url: string }>(`${PATH}/start`, {})).url,
  /** Hands in what Discord sent the player back with. */
  finish: (back: { code: string; state: string }): Promise<DiscordLinkFinish> => postJson<DiscordLinkFinish>(`${PATH}/finish`, back),
  /** A new code; the player's last one stops working. */
  code: (): Promise<DiscordCode> => post<ApiEnvelope & DiscordCode>(`${PATH}/code`, {}),
  disconnect: async (): Promise<DiscordLinkView> => (await post<ApiEnvelope & { discordLink: DiscordLinkView }>(`${PATH}/disconnect`, {})).discordLink,
};
export type DiscordLinkApi = typeof discordLinkApi;

/** Why the server refused, or null for any other failure. */
export const linkRefusal = (error: unknown): string | null => {
  const reason = error instanceof ApiError ? (error.body as { reason?: unknown } | undefined)?.reason : undefined;
  return typeof reason === "string" ? reason : null;
};
