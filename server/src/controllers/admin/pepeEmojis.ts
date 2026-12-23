import type Router from "@koa/router";
import type { EntityManager } from "@mikro-orm/postgresql";
import type { Context } from "koa";

import { Status } from "../../enums/StatusCodes.js";
import { apiVersion } from "../../middleware/apiVersioning.js";
import { loadPepeSwitch, pepeCount, savePepeSwitch } from "../../services/chat/pepeSwitch.js";
import type { adminOnly as AdminGuard } from "./routes.js";
import { parseBridgeSwitch } from "./telegramBridge.js";

/**
 * The Pepe emojis' switch on the dashboard's Chat page (beta 13;
 * `services/chat/pepeSwitch.ts`, `web/src/admin/pepeEmojis.ts`). Owner-only.
 *
 * - `GET /api/:apiVersion/admin/pepeemojis` → `{ on, count, updatedAt, updatedBy }`
 * - `POST /api/:apiVersion/admin/pepeemojis { on }` switches the set on or
 *   off for everyone; answers as the GET does.
 */
export const mountAdminPepeEmojiRoutes = (
  router: Router,
  admin: string,
  adminOnly: typeof AdminGuard,
  em: () => EntityManager,
): void => {
  const answer = (ctx: Context, state: Awaited<ReturnType<typeof loadPepeSwitch>>) => {
    ctx.status = Status.OK;
    ctx.set("Cache-Control", "no-store");
    ctx.body = { error: 0, ...state, count: pepeCount() };
  };

  router.get(`${admin}/pepeemojis`, apiVersion, adminOnly, async (ctx) => {
    answer(ctx, await loadPepeSwitch(em()));
  });

  router.post(`${admin}/pepeemojis`, apiVersion, adminOnly, async (ctx) => {
    const on = parseBridgeSwitch(ctx.request.body);
    if (on === null) {
      ctx.status = Status.BAD_REQUEST;
      ctx.set("Cache-Control", "no-store");
      ctx.body = { error: "Nothing to change.", reason: "badChange" };
      return;
    }
    answer(ctx, await savePepeSwitch(em(), on, ctx.authUser.userid));
  });
};
