import type Router from "@koa/router";
import type { EntityManager } from "@mikro-orm/postgresql";
import type { Context } from "koa";

import { Status } from "../../enums/StatusCodes.js";
import { apiVersion } from "../../middleware/apiVersioning.js";
import {
  loadBotCheckSwitches,
  parseSwitchChange,
  saveBotCheckSwitches,
  scriptFlagServerAllows,
  storedSwitches,
} from "../../services/user/botCheckSettings.js";
import type { adminOnly as AdminGuard } from "./routes.js";

/**
 * The bot checks' on/off switches on the dashboard's Suspicious play tab
 * (owner, 12 Dec 2026, decision 11; `web/src/admin/botCheckSwitches.ts`):
 *
 * - `GET /api/:apiVersion/admin/botchecks`: each switch, who changed them
 *   last and when, and `liveServer`: whether this server is one where the
 *   script-flag block can act at all (the live game).
 * - `POST /api/:apiVersion/admin/botchecks { scriptFlagBlock?, longDayChecks? }`:
 *   turns either on or off; answers as the GET does.
 *
 * Owner-only, like every dashboard route (`adminOnly`).
 */

export const botCheckSwitchPanel = () => {
  const { switches, updatedAt, updatedBy } = storedSwitches();
  return { switches, updatedAt, updatedBy, liveServer: scriptFlagServerAllows() };
};

export const mountAdminBotCheckSwitchRoutes = (
  router: Router,
  admin: string,
  adminOnly: typeof AdminGuard,
  em: () => EntityManager
): void => {
  const answer = (ctx: Context, body: Record<string, unknown>) => {
    ctx.status = Status.OK;
    ctx.set("Cache-Control", "no-store");
    ctx.body = { error: 0, ...body };
  };

  router.get(`${admin}/botchecks`, apiVersion, adminOnly, async (ctx) => {
    await loadBotCheckSwitches(em());
    answer(ctx, botCheckSwitchPanel());
  });

  router.post(`${admin}/botchecks`, apiVersion, adminOnly, async (ctx) => {
    const change = parseSwitchChange(ctx.request.body);
    if (!change) {
      ctx.status = Status.BAD_REQUEST;
      ctx.set("Cache-Control", "no-store");
      ctx.body = { error: "Nothing to change.", reason: "badChange" };
      return;
    }
    await saveBotCheckSwitches(em(), change, ctx.authUser.userid);
    answer(ctx, botCheckSwitchPanel());
  });
};
