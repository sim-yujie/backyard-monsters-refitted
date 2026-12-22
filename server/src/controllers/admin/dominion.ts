import type Router from "@koa/router";
import type { EntityManager } from "@mikro-orm/postgresql";
import type { Context } from "koa";

import { Status } from "../../enums/StatusCodes.js";
import { apiVersion } from "../../middleware/apiVersioning.js";
import { changeDominion, dominionChange, DominionChangeRefused, dominionPanel } from "../../services/dominion/admin.js";
import { loadDominionSetting } from "../../services/dominion/season.js";
import { getCurrentDateTime } from "../../utils/getCurrentDateTime.js";
import type { adminOnly as AdminGuard } from "./routes.js";

/**
 * Monster Dominion on the dashboard's Events page (`web/src/admin/dominion.ts`):
 *
 * - `GET /api/:apiVersion/admin/dominion`: the season, its counts and the last changes.
 * - `POST /api/:apiVersion/admin/dominion { action, … }`: `schedule`,
 *   `registration` or `switch` (`services/dominion/admin.ts`); answers as the
 *   GET does, with the reason when a change is refused.
 *
 * Owner-only, like every dashboard route (`adminOnly`).
 */
export const mountAdminDominionRoutes = (
  router: Router, admin: string, adminOnly: typeof AdminGuard, em: () => EntityManager,
): void => {
  const answer = async (ctx: Context, status = Status.OK, extra: Record<string, unknown> = { error: 0 }) => {
    const panel = await dominionPanel(em(), getCurrentDateTime());
    ctx.status = status;
    ctx.set("Cache-Control", "no-store");
    ctx.body = { ...panel, ...extra };
  };

  router.get(`${admin}/dominion`, apiVersion, adminOnly, async (ctx) => {
    await loadDominionSetting(em());
    await answer(ctx);
  });

  router.post(`${admin}/dominion`, apiVersion, adminOnly, async (ctx) => {
    const change = dominionChange.safeParse(ctx.request.body);
    if (!change.success) return answer(ctx, Status.BAD_REQUEST, { error: "Nothing to change.", reason: "badChange" });
    try {
      await changeDominion(em(), change.data, ctx.authUser.userid, getCurrentDateTime());
    } catch (error) {
      if (!(error instanceof DominionChangeRefused)) throw error;
      return answer(ctx, Status.CONFLICT, { error: error.message, reason: error.reason });
    }
    return answer(ctx);
  });
};
