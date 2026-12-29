import type Router from "@koa/router";
import type { EntityManager } from "@mikro-orm/postgresql";
import type { Context } from "koa";

import { Status } from "../../enums/StatusCodes.js";
import { apiVersion } from "../../middleware/apiVersioning.js";
import { isDoneKind, parseCursor, readDone } from "../../services/desk/doneLog.js";
import { moreSummary } from "../../services/desk/moreSummary.js";
import type { ScheduleDoc } from "../../services/events/eventSchedule/scheduleDoc.js";
import type { adminOnly as AdminGuard } from "./routes.js";

/**
 * What the pages under More need beyond the old dashboard's routes:
 *
 * - `GET /admin/more`: the live figure beside each page in the menu.
 * - `GET /admin/done?kind=&before=`: "Everything done", a page at a time.
 *
 * Owner-only, reading only.
 */
export interface MoreRouteDeps {
  readonly em: () => EntityManager;
  /** The events schedule this server holds. */
  readonly schedule: () => ScheduleDoc;
  /** Whether donations can be counted by themselves here (it has the keys). */
  readonly autoFund: () => boolean;
}

export const mountAdminMoreRoutes = (router: Router, admin: string, adminOnly: typeof AdminGuard, { em, schedule, autoFund }: MoreRouteDeps): void => {
  const answer = (ctx: Context, status: number, body: object): void => {
    ctx.status = status;
    ctx.set("Cache-Control", "no-store");
    ctx.body = body;
  };

  router.get(`${admin}/more`, apiVersion, adminOnly, async (ctx) => {
    answer(ctx, Status.OK, { error: 0, more: await moreSummary(em, schedule, autoFund()) });
  });

  router.get(`${admin}/done`, apiVersion, adminOnly, async (ctx) => {
    const { kind, before } = ctx.query;
    const cursor = before === undefined ? null : parseCursor(before);
    if ((kind !== undefined && !isDoneKind(kind)) || (before !== undefined && cursor === null)) {
      return answer(ctx, Status.BAD_REQUEST, { error: "That part of the record does not exist.", reason: "badQuery" });
    }
    answer(ctx, Status.OK, { error: 0, ...(await readDone(em(), kind === undefined ? null : (kind as never), cursor)) });
  });
};
