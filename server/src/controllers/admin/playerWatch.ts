import type Router from "@koa/router";
import type { EntityManager } from "@mikro-orm/postgresql";
import type { Context } from "koa";

import { Status } from "../../enums/StatusCodes.js";
import { apiVersion } from "../../middleware/apiVersioning.js";
import { MOUSE_CHECK, readMouseSwitch, saveMouseSwitch } from "../../services/watch/mouseCheck.js";
import { MOUSE_REPORT_MIN_CLICKS } from "../../services/watch/mouseCounts.js";
import { publishWatchStopped } from "../../services/watch/watchFeed.js";
import { announceWatchChange, reloadWatchState } from "../../services/watch/watchState.js";
import {
  WATCH_KEEP_DAYS,
  listWatches,
  readWatchFeed,
  readWatchRow,
  startWatch,
  stopWatch,
} from "../../services/watch/watchStore.js";
import { mintWatchTicket } from "../../services/watch/watchTicket.js";
import { logger } from "../../utils/logger.js";
import type { adminOnly as AdminGuard } from "./routes.js";

/**
 * Player watch and the mouse check's switch on the owner's dashboard
 * (owner's bot-check grilling, 12 Dec 2026, decisions 2, 8, 11 and 12;
 * `web/src/admin/watch.ts`). Owner-only, like every dashboard route; the
 * player is never told.
 *
 * - `GET /admin/watch`: the watches (running first, then stopped, kept
 *   {@link WATCH_KEEP_DAYS} days), the mouse switch and its numbers, and
 *   whether this server has the socket for the live feed.
 * - `POST /admin/watch {userid}`: starts watching a player (a running watch
 *   is answered as it is).
 * - `GET /admin/watch/:id`: one watch and its feed.
 * - `POST /admin/watch/:id/stop`: stops it.
 * - `POST /admin/watch/ticket {userid}`: a one-use ticket for the live
 *   socket (`chat/watchGateway.ts`) of a player watched now.
 * - `POST /admin/watch/mouse-check {on}`: the mouse check's switch.
 */

export interface PlayerWatchRouteDeps {
  readonly em: () => EntityManager;
  readonly send: (command: string, args: string[]) => Promise<unknown>;
  readonly publish: (channel: string, message: string) => Promise<unknown>;
  /** The chat socket's address for the browser (`CHAT_WS_HOST`); null when chat is off on this server. */
  readonly socketHost: () => string | null;
}

const answer = (ctx: Context, body: Record<string, unknown>): void => {
  ctx.status = Status.OK;
  ctx.set("Cache-Control", "no-store");
  ctx.body = { error: 0, ...body };
};

// 400/409, never 404 for a known route: the dashboard reads a 404 as signed out.
const refuse = (ctx: Context, status: number, message: string, reason: string): void => {
  ctx.status = status;
  ctx.set("Cache-Control", "no-store");
  ctx.body = { error: message, reason };
};

const idOf = (raw: unknown): number | null => {
  const id = typeof raw === "number" ? raw : typeof raw === "string" && /^\d{1,9}$/.test(raw) ? Number(raw) : NaN;
  return Number.isSafeInteger(id) && id > 0 ? id : null;
};

const bodyOf = (ctx: Context): Record<string, unknown> => (ctx.request.body as Record<string, unknown> | undefined) ?? {};

export const mountAdminPlayerWatchRoutes = (
  router: Router,
  admin: string,
  adminOnly: typeof AdminGuard,
  deps: PlayerWatchRouteDeps,
): void => {
  /** Every server reads the watched players and the switch again (this one at once). */
  const changed = async (): Promise<void> => {
    await reloadWatchState(deps.em());
    await announceWatchChange(deps.publish).catch((err) => logger.warn(`Player watch change not announced: ${err}`));
  };

  const mouseCheck = async () => ({
    ...(await readMouseSwitch(deps.em())),
    minClicks: MOUSE_CHECK.minClicks,
    stillShare: MOUSE_CHECK.stillShare,
    reportMinClicks: MOUSE_REPORT_MIN_CLICKS,
  });

  router.get(`${admin}/watch`, apiVersion, adminOnly, async (ctx) => {
    answer(ctx, {
      watches: await listWatches(deps.em()),
      keepDays: WATCH_KEEP_DAYS,
      mouseCheck: await mouseCheck(),
      live: deps.socketHost() !== null,
    });
  });

  router.post(`${admin}/watch`, apiVersion, adminOnly, async (ctx) => {
    const userid = idOf(bodyOf(ctx).userid);
    if (userid === null) return refuse(ctx, Status.BAD_REQUEST, "Pick a player to watch.", "badRequest");
    const started = await startWatch(deps.em(), userid, ctx.authUser.userid);
    if (started.outcome === "noPlayer") return refuse(ctx, Status.BAD_REQUEST, "There is no such player.", "noPlayer");
    if (started.outcome === "started") {
      logger.info(`Player watch: ${ctx.authUser.userid} started watching ${userid} (watch ${started.watch.id})`);
      await changed();
    }
    answer(ctx, { watch: started.watch, started: started.outcome === "started" });
  });

  router.post(`${admin}/watch/ticket`, apiVersion, adminOnly, async (ctx) => {
    const userid = idOf(bodyOf(ctx).userid);
    if (userid === null) return refuse(ctx, Status.BAD_REQUEST, "Pick a player.", "badRequest");
    const server = deps.socketHost();
    if (server === null) return refuse(ctx, Status.CONFLICT, "The live feed needs the chat server, which is off here.", "noSocket");
    const [running] = (await listWatches(deps.em())).filter((w) => w.userid === userid && w.stoppedAt === null);
    if (!running) return refuse(ctx, Status.CONFLICT, "That player is not being watched.", "notWatched");
    answer(ctx, { server, ticket: await mintWatchTicket(deps.send, ctx.authUser.userid, userid), watch: running.id });
  });

  router.post(`${admin}/watch/mouse-check`, apiVersion, adminOnly, async (ctx) => {
    const on = bodyOf(ctx).on;
    if (typeof on !== "boolean") return refuse(ctx, Status.BAD_REQUEST, "Say on or off.", "badRequest");
    await saveMouseSwitch(deps.em(), on, ctx.authUser.userid);
    logger.info(`Mouse check switched ${on ? "on" : "off"} by ${ctx.authUser.userid}`);
    await changed();
    answer(ctx, { mouseCheck: await mouseCheck() });
  });

  router.get(`${admin}/watch/:id`, apiVersion, adminOnly, async (ctx) => {
    const id = idOf(ctx.params.id);
    const watch = id === null ? null : await readWatchRow(deps.em(), id);
    if (!watch) return refuse(ctx, Status.BAD_REQUEST, "That watch is gone (kept 14 days after Stop).", "noWatch");
    answer(ctx, { watch, feed: await readWatchFeed(deps.em(), watch.id) });
  });

  router.post(`${admin}/watch/:id/stop`, apiVersion, adminOnly, async (ctx) => {
    const id = idOf(ctx.params.id);
    const watch = id === null ? null : await stopWatch(deps.em(), id, ctx.authUser.userid);
    if (!watch) return refuse(ctx, Status.CONFLICT, "That watch is not running.", "notRunning");
    logger.info(`Player watch: ${ctx.authUser.userid} stopped watch ${watch.id} on ${watch.userid}`);
    await changed();
    await publishWatchStopped(deps.publish, watch.userid, watch.id).catch(() => undefined);
    answer(ctx, { watch });
  });
};
