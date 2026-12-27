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
  /** The Shiny connecting pays this player now; 0 once paid. */
  readonly shiny: number;
}

export interface DiscordLinkFinish extends ApiEnvelope {
  /** The Shiny just paid; 0 when this game account or Discord account was paid before. */
  paid: number;
  discordLink: DiscordLinkView;
}

const PATH = "/api/:apiVersion/player/discord";

export const discordLinkApi = {
  /** Discord's own approval page for this player. */
  start: async (): Promise<string> => (await post<ApiEnvelope & { url: string }>(`${PATH}/start`, {})).url,
  /** Hands in what Discord sent the player back with. */
  finish: (back: { code: string; state: string }): Promise<DiscordLinkFinish> => postJson<DiscordLinkFinish>(`${PATH}/finish`, back),
  disconnect: async (): Promise<DiscordLinkView> => (await post<ApiEnvelope & { discordLink: DiscordLinkView }>(`${PATH}/disconnect`, {})).discordLink,
};
export type DiscordLinkApi = typeof discordLinkApi;

/** Why the server refused, or null for any other failure. */
export const linkRefusal = (error: unknown): string | null => {
  const reason = error instanceof ApiError ? (error.body as { reason?: unknown } | undefined)?.reason : undefined;
  return typeof reason === "string" ? reason : null;
};
