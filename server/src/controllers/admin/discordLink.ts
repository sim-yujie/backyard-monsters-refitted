import type Router from "@koa/router";
import type { EntityManager } from "@mikro-orm/postgresql";
import type { Context } from "koa";

import { DISCORD_LINK_SHINY, discordLinkSetup, type DiscordLinkSetup } from "../../config/DiscordLinkConfig.js";
import { Status } from "../../enums/StatusCodes.js";
import { apiVersion } from "../../middleware/apiVersioning.js";
import { lastLinkProblem } from "../../services/discordLink/oauth.js";
import { wakeRadio } from "../../services/radio/state.js";
import { linkTotals, switchLink } from "../../services/discordLink/store.js";
import { logger } from "../../utils/logger.js";
import type { adminOnly as AdminGuard } from "./routes.js";
import { parseBridgeSwitch } from "./telegramBridge.js";

/**
 * "Connect Discord" on the dashboard's Discord bot page
 * (`web/src/admin/discordLink.ts`):
 *
 * - `GET  /admin/discordlink`: the switch, whether its keys are there, how
 *   many are connected and paid, and the last set-up problem. Never a key or
 *   a player.
 * - `POST /admin/discordlink { on }`: switches it on or off.
 *
 * Owner-only, like every dashboard route (`adminOnly`).
 */
export const discordLinkPanel = async (em: EntityManager, setup: DiscordLinkSetup = discordLinkSetup()) => ({
  ...(await linkTotals(em)),
  notSetUp: setup.off,
  redirectUrl: setup.config?.redirectUrl ?? null,
  each: DISCORD_LINK_SHINY,
  problem: lastLinkProblem(),
});

export const mountAdminDiscordLinkRoutes = (router: Router, admin: string, adminOnly: typeof AdminGuard, em: () => EntityManager): void => {
  const answer = async (ctx: Context): Promise<void> => {
    const link = await discordLinkPanel(em());
    ctx.status = Status.OK;
    ctx.set("Cache-Control", "no-store");
    ctx.body = { error: 0, link };
  };

  router.get(`${admin}/discordlink`, apiVersion, adminOnly, answer);

  router.post(`${admin}/discordlink`, apiVersion, adminOnly, async (ctx) => {
    const on = parseBridgeSwitch(ctx.request.body);
    if (on === null) {
      ctx.status = Status.BAD_REQUEST;
      ctx.set("Cache-Control", "no-store");
      ctx.body = { error: "Nothing to change.", reason: "badChange" };
      return;
    }
    await switchLink(em(), on, ctx.authUser.userid);
    // The Radio Tower learns of it now, not at its next look in half a minute.
    wakeRadio();
    logger.info(`Dashboard: Connect Discord switched ${on ? "on" : "off"} by ${ctx.authUser.userid}`);
    await answer(ctx);
  });
};
