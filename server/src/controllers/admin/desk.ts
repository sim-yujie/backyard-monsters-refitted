import type Router from "@koa/router";
import type { EntityManager } from "@mikro-orm/postgresql";
import type { Context } from "koa";

import { isAdminUser } from "../../config/AdminConfig.js";
import { Status } from "../../enums/StatusCodes.js";
import { apiVersion } from "../../middleware/apiVersioning.js";
import { verifyJwtToken } from "../../middleware/auth.js";
import { playerEmail, playerPage } from "../../services/admin/playerPage.js";
import { sessionTokenKey } from "../../services/auth/sessions.js";
import type { BotRedis } from "../../services/discordBot/bot.js";
import { releaseCheckNow } from "../../services/discordBot/dashboard.js";
import { mintDeskTicket } from "../../services/desk/deskTicket.js";
import { logger } from "../../utils/logger.js";
import type { adminOnly as AdminGuard } from "./routes.js";

/**
 * The new dashboard's own routes (`web/src/desk/`, docs/design/new-dashboard.md).
 * Everything else it shows and does goes through the routes today's dashboard
 * already uses.
 *
 * - `POST /admin/live/ticket`: a one-use ticket for its live line (`chat/deskGateway.ts`).
 * - `GET  /admin/release-check`: whether a critical ticket blocks a release, or the server cannot tell.
 * - `GET  /admin/players/:id/page`: one player: profile, days played, yard, errors, Shiny given.
 * - `POST /admin/players/:id/email`: the whole email, on the owner's press; logged.
 *
 * Owner-only, like every dashboard route (`adminOnly`). A missing player is a
 * 409, not a 404: the page reads a 404 as signed out.
 */

export interface DeskRouteDeps {
  readonly em: () => EntityManager;
  readonly redis: BotRedis;
  /** Where the chat server listens; null when chat is off here. */
  readonly socketHost: () => string | null;
}

export const mountAdminDeskRoutes = (router: Router, admin: string, adminOnly: typeof AdminGuard, { em, redis, socketHost }: DeskRouteDeps): void => {
  const answer = (ctx: Context, status: number, body: object): void => {
    ctx.status = status;
    ctx.set("Cache-Control", "no-store");
    ctx.body = body;
  };
  const noPlayer = (ctx: Context): void => answer(ctx, Status.CONFLICT, { error: "There is no such player.", reason: "noPlayer" });
  const idOf = (ctx: Context): number | null => (/^[1-9]\d{0,8}$/.test(ctx.params.id ?? "") ? Number(ctx.params.id) : null);

  router.post(`${admin}/live/ticket`, apiVersion, adminOnly, async (ctx) => {
    const server = socketHost();
    if (server === null) return answer(ctx, Status.CONFLICT, { error: "Live updates need the chat server, which is off here.", reason: "noSocket" });
    const token = (ctx.headers.authorization ?? "").replace("Bearer ", "");
    const { sessionType, email } = verifyJwtToken(token).user;
    const ticket = await mintDeskTicket((command, args) => redis.send(command, args), ctx.authUser.userid, sessionTokenKey(sessionType, email), token);
    answer(ctx, Status.OK, { error: 0, server, ticket });
  });

  router.get(`${admin}/release-check`, apiVersion, adminOnly, async (ctx) => {
    answer(ctx, Status.OK, { error: 0, check: await releaseCheckNow(em(), redis, process.env.DISCORD_BOT_GUILD_ID?.trim() || "0") });
  });

  router.get(`${admin}/players/:id/page`, apiVersion, adminOnly, async (ctx) => {
    const id = idOf(ctx);
    const player = id === null ? null : await playerPage(em(), redis, id, isAdminUser);
    if (!player) return noPlayer(ctx);
    answer(ctx, Status.OK, { error: 0, player });
  });

  router.post(`${admin}/players/:id/email`, apiVersion, adminOnly, async (ctx) => {
    const id = idOf(ctx);
    const email = id === null ? null : await playerEmail(em(), id);
    if (email === null) return noPlayer(ctx);
    logger.info(`Dashboard: ${ctx.authUser.userid} looked at the email of ${id}`);
    answer(ctx, Status.OK, { error: 0, email });
  });
};
