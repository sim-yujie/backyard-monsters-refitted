import type Router from "@koa/router";
import type { EntityManager } from "@mikro-orm/postgresql";
import type { Context, Middleware } from "koa";

import { Status } from "../../enums/StatusCodes.js";
import { apiVersion } from "../../middleware/apiVersioning.js";
import {
  MAX_AMOUNT,
  applyServerFundChange,
  fundMonth,
  loadServerFund,
  parseServerFundChange,
  saveServerFund,
  serverFundView,
} from "../../services/serverFund/serverFund.js";
import { logger } from "../../utils/logger.js";

/**
 * The server fund's routes (`services/serverFund/serverFund.ts`).
 *
 * The game's, signed in (the Notice Board's News tab):
 *
 *   GET  /api/:apiVersion/bm/serverfund     { fund: { goal, donated, month } | null }
 *
 * The dashboard's (Announcements → Server fund), owner-only like every `/admin` route:
 *
 *   GET  /api/:apiVersion/admin/server-fund  what is stored, this month's view, who changed it last
 *   POST /api/:apiVersion/admin/server-fund  { goal, donated }: both numbers, the donations for this month
 *
 * The middleware comes in as arguments so a test can mount these on a bare router.
 */

export interface ServerFundRouteDeps {
  readonly em: () => EntityManager;
  /** The game's sign-in check, then whatever else the game's routes need. */
  readonly signedIn: readonly Middleware[];
  /** The owner-only check (`services/admin/adminGuard.ts`). */
  readonly adminOnly: Middleware;
  readonly now?: () => number;
}

const ok = (ctx: Context, body: Record<string, unknown>): void => {
  ctx.status = Status.OK;
  ctx.set("Cache-Control", "no-store");
  ctx.body = { error: 0, ...body };
};

export const mountServerFundRoutes = (router: Router, deps: ServerFundRouteDeps): void => {
  const api = "/api/:apiVersion";
  const admin = `${api}/admin`;
  const now = deps.now ?? (() => Date.now());
  const { adminOnly } = deps;

  router.get(`${api}/bm/serverfund`, apiVersion, ...deps.signedIn, async (ctx) => {
    const { value } = await loadServerFund(deps.em());
    ok(ctx, { fund: serverFundView(value, now()) });
  });

  const panel = async (ctx: Context, fresh: boolean) => {
    const at = now();
    const { value, updatedAt, updatedBy } = await loadServerFund(deps.em(), { fresh, now: at });
    ok(ctx, {
      stored: value,
      month: fundMonth(at),
      fund: serverFundView(value, at),
      updatedAt,
      updatedBy,
      max: MAX_AMOUNT,
    });
  };

  router.get(`${admin}/server-fund`, apiVersion, adminOnly, async (ctx) => {
    await panel(ctx, true);
  });

  router.post(`${admin}/server-fund`, apiVersion, adminOnly, async (ctx) => {
    const change = parseServerFundChange(ctx.request.body);
    if (!change.ok) {
      ctx.status = Status.BAD_REQUEST;
      ctx.set("Cache-Control", "no-store");
      ctx.body = { error: change.message, reason: "badChange" };
      return;
    }
    const at = now();
    await saveServerFund(deps.em(), applyServerFundChange(change.value, at), ctx.authUser.userid, at);
    logger.info("Dashboard: server fund set by {userid}: ${donated} of ${goal}", {
      userid: ctx.authUser.userid,
      donated: change.value.donated,
      goal: change.value.goal,
    });
    await panel(ctx, false);
  });
};
