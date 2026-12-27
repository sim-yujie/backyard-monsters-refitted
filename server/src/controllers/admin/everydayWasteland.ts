import type Router from "@koa/router";
import type { EntityManager } from "@mikro-orm/postgresql";
import type { Context } from "koa";

import { Status } from "../../enums/StatusCodes.js";
import { apiVersion } from "../../middleware/apiVersioning.js";
import { loadEverydaySwitch, saveEverydaySwitch, type EverydaySwitch } from "../../services/wasteland/everyday/everydaySwitch.js";
import type { adminOnly as AdminGuard } from "./routes.js";
import { parseBridgeSwitch } from "./telegramBridge.js";

/**
 * The everyday Frozen Wasteland's switch on the dashboard's Events page
 * (`services/wasteland/everyday/everydaySwitch.ts`,
 * `web/src/admin/everydayWasteland.ts`). Owner-only.
 *
 * - `GET /api/:apiVersion/admin/everydaywasteland` → `{ on, updatedAt, updatedBy }`
 * - `POST /api/:apiVersion/admin/everydaywasteland { on }` switches it on or
 *   off for everyone; answers as the GET does.
 */
export const mountAdminEverydayWastelandRoutes = (
  router: Router,
  admin: string,
  adminOnly: typeof AdminGuard,
  em: () => EntityManager,
): void => {
  const answer = (ctx: Context, state: EverydaySwitch) => {
    ctx.status = Status.OK;
    ctx.set("Cache-Control", "no-store");
    ctx.body = { error: 0, ...state };
  };

  router.get(`${admin}/everydaywasteland`, apiVersion, adminOnly, async (ctx) => {
    answer(ctx, await loadEverydaySwitch(em()));
  });

  router.post(`${admin}/everydaywasteland`, apiVersion, adminOnly, async (ctx) => {
    const on = parseBridgeSwitch(ctx.request.body);
    if (on === null) {
      ctx.status = Status.BAD_REQUEST;
      ctx.set("Cache-Control", "no-store");
      ctx.body = { error: "Nothing to change.", reason: "badChange" };
      return;
    }
    answer(ctx, await saveEverydaySwitch(em(), on, ctx.authUser.userid));
  });
};
