import type Router from "@koa/router";
import type { EntityManager } from "@mikro-orm/postgresql";
import type { Context } from "koa";

import { Status } from "../../enums/StatusCodes.js";
import { apiVersion } from "../../middleware/apiVersioning.js";
import { frostForceAllowed } from "../../services/raids/frostRaid.js";
import { forceFrostRaid } from "../../services/raids/raidFlow.js";
import { getCurrentDateTime } from "../../utils/getCurrentDateTime.js";
import { logger } from "../../utils/logger.js";
import type { adminOnly as AdminGuard } from "./routes.js";

/**
 * Frostmaw's frost raid test hook (beta 10, `services/raids/frostRaid.ts`):
 *
 * - `POST /api/:apiVersion/admin/frost-raid { userid, forget?, due? }`: the
 *   player's next raid is a frost raid, whatever the date and the 5% (their
 *   yard must still be above level 40). `forget: true` forgets that they met
 *   Frostmaw, so it warns as a mystery and reveals him again; `due: true`
 *   brings it on at their next yard visit. Answers `{ frostForce, met,
 *   nextAttack }`.
 *
 * Owner-only, like every dashboard route (`adminOnly`), and off on live:
 * it answers 404 unless the server is local or runs with `FROST_RAID_TEST=1`.
 */
export const mountAdminFrostRaidRoutes = (
  router: Router,
  admin: string,
  adminOnly: typeof AdminGuard,
  fork: () => EntityManager
): void => {
  router.post(`${admin}/frost-raid`, apiVersion, adminOnly, async (ctx: Context) => {
    if (!frostForceAllowed()) {
      ctx.status = Status.NOT_FOUND;
      ctx.body = { error: "Not found", reason: "frostRaidTestOff" };
      return;
    }
    const body = (ctx.request.body ?? {}) as { userid?: unknown; forget?: unknown; due?: unknown };
    const userid = Number(body.userid);
    if (!Number.isInteger(userid) || userid <= 0) {
      ctx.status = Status.BAD_REQUEST;
      ctx.body = { error: "A player's userid, please.", reason: "badUserid" };
      return;
    }
    const forced = await forceFrostRaid(fork(), userid, getCurrentDateTime(), {
      forget: body.forget === true,
      due: body.due === true,
    });
    if (!forced) {
      ctx.status = Status.NOT_FOUND;
      ctx.body = { error: "That player has no main yard.", reason: "noYard" };
      return;
    }
    logger.info("Frost raid forced for userid {userid} by {by}", {
      event: "frost-raid-forced",
      userid,
      by: (ctx as Context & { authUser?: { userid?: number } }).authUser?.userid,
      forget: body.forget === true,
    });
    ctx.status = Status.OK;
    ctx.body = { error: 0, ...forced };
  });
};
