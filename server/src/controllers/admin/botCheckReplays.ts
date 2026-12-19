import type Router from "@koa/router";
import type { EntityManager } from "@mikro-orm/postgresql";
import alea from "alea";
import type { Context } from "koa";

import { Status } from "../../enums/StatusCodes.js";
import { apiVersion } from "../../middleware/apiVersioning.js";
import { PICTURE_HEIGHT, PICTURE_WIDTH, renderPicture, renderPortrait } from "../../services/user/botPicture.js";
import { listPlayerReplays, readCheckReplay, REPLAY_KEEP_DAYS } from "../../services/user/checkReplayStore.js";
import { ROBOT_LIKE_SCORE, RULES } from "../../services/user/cursorScore.js";
import type { adminOnly as AdminGuard } from "./routes.js";

/**
 * The picture checks' cursor replays on the owner's dashboard (owner's
 * grilling, 14 Dec 2026, beta 12; `web/src/admin/checkReplay.ts`).
 * Owner-only, like every dashboard route; the player is never told.
 *
 * - `GET /admin/botcheck/replays?userid=`: a player's answers, newest first
 *   (kept {@link REPLAY_KEEP_DAYS} days), with result, solve time and score.
 * - `GET /admin/botcheck/replays/:id`: one answer whole: the recording, the
 *   taps, the targets, and the picture the player saw, drawn again from its
 *   seed (and a fresh portrait of the monster).
 */

const answer = (ctx: Context, body: Record<string, unknown>): void => {
  ctx.status = Status.OK;
  ctx.set("Cache-Control", "no-store");
  ctx.body = { error: 0, ...body };
};

// 400, never 404 for a known route: the dashboard reads a 404 as signed out.
const refuse = (ctx: Context, message: string, reason: string): void => {
  ctx.status = Status.BAD_REQUEST;
  ctx.set("Cache-Control", "no-store");
  ctx.body = { error: message, reason };
};

const idOf = (raw: unknown): number | null => {
  const id = typeof raw === "string" && /^\d{1,15}$/.test(raw) ? Number(raw) : NaN;
  return Number.isSafeInteger(id) && id > 0 ? id : null;
};

const pngUrl = (png: Buffer): string => `data:image/png;base64,${png.toString("base64")}`;

export const mountAdminBotCheckReplayRoutes = (
  router: Router,
  admin: string,
  adminOnly: typeof AdminGuard,
  em: () => EntityManager,
): void => {
  router.get(`${admin}/botcheck/replays`, apiVersion, adminOnly, async (ctx) => {
    const userid = idOf(ctx.query.userid);
    if (userid === null) return refuse(ctx, "Pick a player.", "badRequest");
    answer(ctx, { replays: await listPlayerReplays(em(), userid), keepDays: REPLAY_KEEP_DAYS, robotLike: ROBOT_LIKE_SCORE });
  });

  router.get(`${admin}/botcheck/replays/:id`, apiVersion, adminOnly, async (ctx) => {
    const id = idOf(ctx.params.id);
    const row = id === null ? null : await readCheckReplay(em(), id);
    if (!row) return refuse(ctx, `That replay is gone (kept ${REPLAY_KEEP_DAYS} days).`, "noReplay");
    const picture = pngUrl(renderPicture(row.target, row.count, alea(row.seed)).png);
    const reference = pngUrl(renderPortrait(row.target, alea(`${row.seed}|portrait`)));
    answer(ctx, {
      replay: row,
      picture,
      reference,
      width: PICTURE_WIDTH,
      height: PICTURE_HEIGHT,
      robotLike: ROBOT_LIKE_SCORE,
      rules: RULES,
    });
  });
};
