import type Router from "@koa/router";
import type { EntityManager } from "@mikro-orm/postgresql";
import type { Context } from "koa";

import { publishTelegramBridgeChanged } from "../../chat/chatControl.js";
import { Status } from "../../enums/StatusCodes.js";
import { apiVersion } from "../../middleware/apiVersioning.js";
import { telegramBridgeStatus } from "../../services/telegramBridge/bridge.js";
import { bridgeSwitchState, loadBridgeSwitch, saveBridgeSwitch } from "../../services/telegramBridge/bridgeSwitch.js";
import type { adminOnly as AdminGuard } from "./routes.js";

/**
 * The global chat's Telegram bridge on the dashboard's Chat page (owner,
 * 12 Dec 2026; `services/telegramBridge/`, `web/src/admin/telegramBridge.ts`):
 *
 * - `GET /api/:apiVersion/admin/telegrambridge`: the switch, whether this
 *   server has the bridge's settings (and why not), whether it runs it, and
 *   when Telegram last answered. Never the token or the chat id.
 * - `POST /api/:apiVersion/admin/telegrambridge { on }`: switches it on or
 *   off on every chat server; answers as the GET does.
 *
 * Owner-only, like every dashboard route (`adminOnly`).
 */

const iso = (ms: number | null): string | null => (ms === null ? null : new Date(ms).toISOString());

export const telegramBridgePanel = () => {
  const status = telegramBridgeStatus();
  const { on, updatedAt, updatedBy } = bridgeSwitchState();
  return {
    on,
    updatedAt,
    updatedBy,
    configured: status.configured,
    off: status.off,
    running: status.running,
    lastPollOkAt: iso(status.lastPollOkAt),
    lastSentAt: iso(status.lastSentAt),
    lastError: status.lastError ? { at: iso(status.lastError.at), reason: status.lastError.reason } : null,
    linesForwarded: status.linesForwarded,
    repliesPosted: status.repliesPosted,
  };
};

/** `{ on: true | false | "true" | "false" }` → the boolean, or null. */
export const parseBridgeSwitch = (body: unknown): boolean | null => {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const raw = (body as Record<string, unknown>).on;
  const value = raw === "true" ? true : raw === "false" ? false : raw;
  return typeof value === "boolean" ? value : null;
};

export const mountAdminTelegramBridgeRoutes = (
  router: Router,
  admin: string,
  adminOnly: typeof AdminGuard,
  em: () => EntityManager
): void => {
  const answer = (ctx: Context) => {
    ctx.status = Status.OK;
    ctx.set("Cache-Control", "no-store");
    ctx.body = { error: 0, ...telegramBridgePanel() };
  };

  router.get(`${admin}/telegrambridge`, apiVersion, adminOnly, async (ctx) => {
    await loadBridgeSwitch(em());
    answer(ctx);
  });

  router.post(`${admin}/telegrambridge`, apiVersion, adminOnly, async (ctx) => {
    const on = parseBridgeSwitch(ctx.request.body);
    if (on === null) {
      ctx.status = Status.BAD_REQUEST;
      ctx.set("Cache-Control", "no-store");
      ctx.body = { error: "Nothing to change.", reason: "badChange" };
      return;
    }
    await saveBridgeSwitch(em(), on, ctx.authUser.userid);
    await publishTelegramBridgeChanged();
    answer(ctx);
  });
};
