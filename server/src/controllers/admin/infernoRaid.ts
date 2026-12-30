import type Router from "@koa/router";
import type { EntityManager } from "@mikro-orm/postgresql";
import type { Context } from "koa";

import { Status } from "../../enums/StatusCodes.js";
import { apiVersion } from "../../middleware/apiVersioning.js";
import { infernoRaidForceAllowed } from "../../services/raids/infernoRaid.js";
import { forceInfernoRaid } from "../../services/raids/raidFlow.js";
import { getCurrentDateTime } from "../../utils/getCurrentDateTime.js";
import { logger } from "../../utils/logger.js";
import type { adminOnly as AdminGuard } from "./routes.js";

/**
 * The Inferno raid test hook (beta 11, `docs/design/wild-raids.md` §13):
 * `POST /api/:v/admin/inferno-raid { userid, level?, threat? }` makes Moloch's next
 * raid on that player's Inferno yard due now (`forceInfernoRaid`), planned for
 * Inferno level `level` and at threat `threat` when given. It opens on their
 * next presence ping from the Inferno yard with the Planner closed and the
 * yard whole. Owner-only, and 404 unless the server is local or has
 * `INFERNO_RAID_TEST=1` set (`infernoRaidForceAllowed`): off on live.
 */
export const mountAdminInfernoRaidRoutes = (
  router: Router,
  admin: string,
  adminOnly: typeof AdminGuard,
  fork: () => EntityManager
): void => {
  router.post(`${admin}/inferno-raid`, apiVersion, adminOnly, async (ctx: Context) => {
    if (!infernoRaidForceAllowed()) {
      ctx.status = Status.NOT_FOUND;
      ctx.body = { error: "Not found", reason: "infernoRaidTestOff" };
      return;
    }
    const body = (ctx.request.body ?? {}) as { userid?: unknown; level?: unknown; threat?: unknown };
    const userid = Number(body.userid);
    if (!Number.isInteger(userid) || userid <= 0) {
      ctx.status = Status.BAD_REQUEST;
      ctx.body = { error: "A player's userid, please.", reason: "badUserid" };
      return;
    }
    const level = body.level === undefined ? undefined : Number(body.level);
    const threat = Number.isFinite(Number(body.threat ?? Number.NaN)) ? Number(body.threat) : undefined;
    const forced = await forceInfernoRaid(fork(), userid, getCurrentDateTime(), level, threat);
    if (!forced) {
      ctx.status = Status.NOT_FOUND;
      ctx.body = { error: "That player has no Inferno yard.", reason: "noYard" };
      return;
    }
    logger.info("Inferno raid made due for userid {userid} by {by}", {
      event: "inferno-raid-forced",
      userid,
      by: (ctx as Context & { authUser?: { userid?: number } }).authUser?.userid,
    });
    ctx.status = Status.OK;
    ctx.body = { error: 0, ...forced };
  });
};
