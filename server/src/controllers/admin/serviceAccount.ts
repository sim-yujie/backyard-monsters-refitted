import type Router from "@koa/router";
import type { EntityManager } from "@mikro-orm/postgresql";
import type { Context } from "koa";

import { Status } from "../../enums/StatusCodes.js";
import { apiVersion } from "../../middleware/apiVersioning.js";
import { isMode, setMode } from "../../services/serviceAccount/account.js";
import { openItems, readLog, serviceState } from "../../services/serviceAccount/overview.js";
import { logger } from "../../utils/logger.js";
import type { adminOnly as AdminGuard } from "./routes.js";

/**
 * The dashboard's Service account page (`web/src/admin/serviceAccount.ts`):
 *
 * - `GET /api/:apiVersion/admin/serviceaccount?before=<log id>`: the switch,
 *   set-up, spend, replies, what waits for the owner, and a page of the log
 *   (with `before`, only the log's next page).
 * - `POST /api/:apiVersion/admin/serviceaccount { mode }`: off, suggest or on.
 *
 * Owner-only, like every dashboard route (`adminOnly`). The limited key does
 * not open these: only the owner moves the switch.
 */
export const mountAdminServiceAccountRoutes = (
  router: Router,
  admin: string,
  adminOnly: typeof AdminGuard,
  em: () => EntityManager
): void => {
  const answer = async (ctx: Context) => {
    const now = Date.now();
    ctx.status = Status.OK;
    ctx.set("Cache-Control", "no-store");
    ctx.body = {
      error: 0,
      state: await serviceState(em(), now),
      waiting: await openItems(em(), "flagged"),
      suggested: await openItems(em(), "suggested"),
      log: await readLog(em()),
    };
  };

  router.get(`${admin}/serviceaccount`, apiVersion, adminOnly, async (ctx) => {
    const before = Number(ctx.query.before);
    if (Number.isSafeInteger(before) && before > 0) {
      ctx.status = Status.OK;
      ctx.set("Cache-Control", "no-store");
      ctx.body = { error: 0, log: await readLog(em(), before) };
      return;
    }
    await answer(ctx);
  });

  router.post(`${admin}/serviceaccount`, apiVersion, adminOnly, async (ctx) => {
    const { mode } = (ctx.request.body ?? {}) as Record<string, unknown>;
    if (!isMode(mode)) {
      ctx.status = Status.BAD_REQUEST;
      ctx.set("Cache-Control", "no-store");
      ctx.body = { error: "Choose off, suggest only or on.", reason: "badMode" };
      return;
    }
    await setMode(em(), mode, Date.now());
    logger.info("Dashboard: service account set to {mode} by {userid}", { mode, userid: ctx.authUser.userid });
    await answer(ctx);
  });
};
