import type Router from "@koa/router";
import type { EntityManager } from "@mikro-orm/postgresql";
import type { Context } from "koa";

import { starEditorEnabled } from "../../config/StarEditorConfig.js";
import { Status } from "../../enums/StatusCodes.js";
import { apiVersion } from "../../middleware/apiVersioning.js";
import {
  allConstellations,
  loadStarFigures,
  parseFigureChange,
  saveStarFigure,
} from "../../services/alliance/starFigures.js";
import { logger } from "../../utils/logger.js";
import type { adminOnly as AdminGuard } from "./routes.js";

/**
 * The in-game star editor (web `ui/alliance/StarEditor.ts`), owner-only like
 * every dashboard route:
 *
 * - `GET /api/:apiVersion/admin/star-figures`: every constellation (id, name,
 *   type, kind) and the figures saved so far.
 * - `POST /api/:apiVersion/admin/star-figures { id, figure }` saves one
 *   figure; `{ id, reset: true }` drops it so the built-in one shows again.
 *   Answers as the GET does.
 *
 * Saved figures reach every player through `myalliance` (`star_figures`).
 *
 * Test game only (owner, 4 Dec 2026): off (`config/StarEditorConfig.ts`, so
 * always on the live server), the routes are not registered at all and answer
 * 404 like any unknown path; each handler checks the switch again. Returns
 * whether it mounted them.
 */
export const mountAdminStarFigureRoutes = (
  router: Router,
  admin: string,
  adminOnly: typeof AdminGuard,
  em: () => EntityManager,
  enabled: boolean = starEditorEnabled()
): boolean => {
  if (!enabled) return false;

  const notFound = (ctx: Context): boolean => {
    if (starEditorEnabled()) return false;
    ctx.status = Status.NOT_FOUND;
    ctx.body = { error: "Not found", reason: "starEditorOff" };
    return true;
  };

  const answer = async (ctx: Context) => {
    ctx.status = Status.OK;
    ctx.set("Cache-Control", "no-store");
    ctx.body = { error: 0, constellations: allConstellations(), figures: await loadStarFigures(em()) };
  };

  router.get(`${admin}/star-figures`, apiVersion, adminOnly, async (ctx) => {
    if (notFound(ctx)) return;
    await answer(ctx);
  });

  router.post(`${admin}/star-figures`, apiVersion, adminOnly, async (ctx) => {
    if (notFound(ctx)) return;
    const parsed = parseFigureChange(ctx.request.body);
    if (!parsed.ok) {
      ctx.status = Status.BAD_REQUEST;
      ctx.set("Cache-Control", "no-store");
      ctx.body = { error: parsed.reason, reason: "badFigure" };
      return;
    }
    await saveStarFigure(em(), parsed.change, ctx.authUser.userid);
    logger.info(
      `Star editor: ${parsed.change.id} ${"reset" in parsed.change ? "reset" : "saved"} by ${ctx.authUser.userid}`
    );
    await answer(ctx);
  });
  return true;
};
