import type Router from "@koa/router";
import type { EntityManager } from "@mikro-orm/postgresql";
import type { Context, Middleware } from "koa";

import { serverFundConfig } from "../../config/ServerFundConfig.js";
import { Status } from "../../enums/StatusCodes.js";
import { apiVersion } from "../../middleware/apiVersioning.js";
import { autoFigures, autoFundOn, loadAutoFund, sourcePanels } from "../../services/serverFund/autoFund.js";
import {
  MAX_AMOUNT,
  applyServerFundChange,
  fundMonth,
  loadServerFund,
  parseServerFundChange,
  saveServerFund,
  serverFundView,
  type ServerFundChange,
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
 *   POST /api/:apiVersion/admin/server-fund  { goal, donated, mode?: "typed" }: the donations typed for this month, or
 *                                            { goal, mode: "auto", extra }: the automatic ones plus an amount by hand
 *
 * The dashboard also gets each automatic source's total, last read and problem
 * (`auto`, null without keys). The game gets the same three fields as ever.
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
    const at = now();
    const config = serverFundConfig();
    const [{ value }, auto] = await Promise.all([loadServerFund(deps.em()), loadAutoFund(deps.em(), { now: at })]);
    ok(ctx, { fund: serverFundView(value, at, autoFigures(auto, config)) });
  });

  const panel = async (ctx: Context, fresh: boolean) => {
    const at = now();
    const config = serverFundConfig();
    const [{ value, updatedAt, updatedBy }, read] = await Promise.all([
      loadServerFund(deps.em(), { fresh, now: at }),
      loadAutoFund(deps.em(), { fresh, now: at }),
    ]);
    const figures = autoFigures(read, config);
    ok(ctx, {
      stored: value,
      month: fundMonth(at),
      fund: serverFundView(value, at, figures),
      auto: figures && { keepShare: config.keepShare, sources: sourcePanels(read, config) },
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
    const { value: before } = await loadServerFund(deps.em(), { fresh: true, now: at });
    // A dashboard page from before the keys sends no mode: its number is meant to be what shows.
    const value: ServerFundChange =
      change.value.mode || !autoFundOn(serverFundConfig()) ? change.value : { ...change.value, mode: "typed" };
    await saveServerFund(deps.em(), applyServerFundChange(value, at, before), ctx.authUser.userid, at);
    logger.info("Dashboard: server fund set by {userid}: {donations} of ${goal}", {
      userid: ctx.authUser.userid,
      donations: value.mode === "auto" ? `automatic + $${value.extra}` : `$${value.donated}`,
      goal: value.goal,
    });
    await panel(ctx, false);
  });
};
