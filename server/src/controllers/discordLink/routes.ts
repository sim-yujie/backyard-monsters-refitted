import type Router from "@koa/router";
import type { Context } from "koa";

import { Status } from "../../enums/StatusCodes.js";
import { apiVersion } from "../../middleware/apiVersioning.js";
import { verifyUserAuth } from "../../middleware/auth.js";
import { discordLinkCodeLimiter, discordLinkFinishLimiter, discordLinkStartLimiter, eventsLimiter } from "../../middleware/rateLimiters.js";
import { postgres, redis } from "../../server.js";
import { makeCode } from "../../services/discordLink/code.js";
import { disconnectLink, finishLink, parseReturn, startLink, type LinkDeps } from "../../services/discordLink/link.js";
import { LINK_REFUSALS, type LinkRefusal } from "../../services/discordLink/refusals.js";

/**
 * "Connect Discord" (`services/discordLink/link.ts`):
 *
 * - `POST /player/discord/start`: Discord's approval page for this player, `{ url }`.
 * - `POST /player/discord/finish { code, state }`: what Discord sent the
 *   player back with; answers `{ waiting, discordLink }`.
 * - `POST /player/discord/code`: a new code to enter at our bot's post in the
 *   Discord server, `{ code, seconds, channel }` (`services/discordLink/code.ts`).
 * - `POST /player/discord/disconnect`: forgets the player's Discord account.
 *
 * A refusal is a 409 with `reason` and the player's words. Whether to show the
 * button comes with `GET /bm/events` (`discordLink`). None of these goes
 * through `logRequest`: the bodies carry Discord's code.
 */
export const mountDiscordLinkRoutes = (router: Router): void => {
  const path = "/api/:apiVersion/player/discord";
  const deps: LinkDeps = { em: () => postgres.em.fork(), redis: { send: (command, args) => redis.send(command, args) } };

  const ok = (ctx: Context, body: object): void => {
    ctx.status = Status.OK;
    ctx.set("Cache-Control", "no-store");
    ctx.body = { error: 0, ...body };
  };
  const refuse = (ctx: Context, reason: LinkRefusal): void => {
    ctx.status = Status.CONFLICT;
    ctx.set("Cache-Control", "no-store");
    ctx.body = { error: LINK_REFUSALS[reason], reason };
  };

  router.post(`${path}/start`, apiVersion, verifyUserAuth, discordLinkStartLimiter, async (ctx) => {
    await postgres.em.populate(ctx.authUser, ["save"]);
    const result = await startLink(deps, ctx.authUser);
    if (!result.ok) return refuse(ctx, result.reason);
    ok(ctx, { url: result.url });
  });

  router.post(`${path}/finish`, apiVersion, verifyUserAuth, discordLinkFinishLimiter, async (ctx) => {
    const back = parseReturn(ctx.request.body);
    if (!back) return refuse(ctx, "expired");
    await postgres.em.populate(ctx.authUser, ["save"]);
    const result = await finishLink(deps, ctx.authUser, back);
    if (!result.ok) return refuse(ctx, result.reason);
    ok(ctx, { waiting: result.waiting, discordLink: result.view });
  });

  router.post(`${path}/code`, apiVersion, verifyUserAuth, discordLinkCodeLimiter, async (ctx) => {
    await postgres.em.populate(ctx.authUser, ["save"]);
    const made = await makeCode(deps, ctx.authUser);
    if (!made.ok) return refuse(ctx, made.reason);
    ok(ctx, { code: made.code, seconds: made.seconds, channel: made.channel });
  });

  router.post(`${path}/disconnect`, apiVersion, verifyUserAuth, eventsLimiter, async (ctx) => {
    ok(ctx, { discordLink: await disconnectLink(deps, ctx.authUser) });
  });
};
