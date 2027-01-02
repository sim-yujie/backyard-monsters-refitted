import type { Context, Next } from "koa";

import { DISCORD_INTERACTIONS_PATH } from "../config/DiscordLinkConfig.js";
import { Status } from "../enums/StatusCodes.js";
import { answerInteraction, isFresh, isFromDiscord, storedKeys } from "../services/discordLink/interactions.js";
import type { LinkDeps } from "../services/discordLink/link.js";
import { logger } from "../utils/logger.js";
import { readCapped } from "./cspReport.js";

/**
 * `POST /api/discord/interactions`: a press on the bot's post and the code
 * typed into its box (`services/discordLink/interactions.ts`). Mounted in
 * `server.ts` before the body parser, because Discord's signature is over the
 * body exactly as sent, and before the request log, which must not see it.
 *
 * Anything Discord did not sign, and anything old, is a 401 and nothing more;
 * Discord itself sends wrong signatures now and then to check that. There is
 * no limit by address: every player's press comes from Discord's few
 * addresses. A forged request costs one signature check.
 */

/** A press holds the post, the member and their roles: a few KB. */
export const INTERACTION_BODY_MAX = 64 * 1024;

export const discordInteractionsRoute = (deps: LinkDeps) => {
  const keys = storedKeys(deps);
  return async (ctx: Context, next: Next): Promise<void> => {
    if (ctx.path !== DISCORD_INTERACTIONS_PATH || ctx.method !== "POST") return next();
    ctx.set("Cache-Control", "no-store");
    ctx.status = Status.UNAUTHORIZED;
    ctx.body = { error: "invalid request signature" };
    const signed = { signature: ctx.get("X-Signature-Ed25519"), timestamp: ctx.get("X-Signature-Timestamp") };
    if (!isFresh(signed)) return;
    try {
      const raw = await readCapped(ctx.req, INTERACTION_BODY_MAX);
      if (raw === null || !(await isFromDiscord(keys, signed, raw))) return;
      const answer = await answerInteraction(deps, JSON.parse(raw));
      ctx.status = Status.OK;
      ctx.body = answer;
    } catch (error) {
      logger.error(`Connect Discord: an interaction could not be answered (${error instanceof Error ? error.name : "unknown"})`);
      ctx.status = Status.INTERNAL_SERVER_ERROR;
      ctx.body = { error: "could not answer" };
    }
  };
};
