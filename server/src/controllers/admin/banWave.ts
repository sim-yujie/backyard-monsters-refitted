import type Router from "@koa/router";
import type { EntityManager } from "@mikro-orm/postgresql";
import type { Context } from "koa";

import { Status } from "../../enums/StatusCodes.js";
import { apiVersion } from "../../middleware/apiVersioning.js";
import type { ModerationEffects } from "../../services/admin/moderation.js";
import {
  BAN_WAVE,
  banWave,
  banWaveList,
  liftBotBan,
  parseWave,
  readBanLog,
  windowStart,
  type BanWaveDeps,
} from "../../services/suspicious/banWave.js";
import { BOT_CHECK_LOG_MAX, readBotCheckLog } from "../../services/user/botCheckLog.js";
import { playTurnstileResultsFor } from "../../services/user/playTurnstile.js";
import { flushMouseCounts } from "../../services/watch/mouseCounts.js";
import { pageSorter } from "../../services/watch/noNote.js";
import type { adminOnly as AdminGuard } from "./routes.js";

/**
 * The bot ban wave on the dashboard's Suspicious play tab (patch 11.7;
 * `services/suspicious/banWave.ts`, `web/src/admin/banWave.ts`):
 *
 * - `GET  /api/:apiVersion/admin/banwave`: the candidates with every bot
 *   signal, the rule's numbers, and when the game's notes started.
 * - `POST /api/:apiVersion/admin/banwave { userids, count }`: bans the ticked
 *   players (`count` = how many the confirm step showed); answers who was
 *   banned and who skipped.
 * - `GET  /api/:apiVersion/admin/banwave/log`: every wave ban, newest first, with its evidence.
 * - `POST /api/:apiVersion/admin/banwave/lift/:id`: lifts one.
 *
 * Owner-only, like every dashboard route (`adminOnly`).
 */

export const banWaveDeps: BanWaveDeps = {
  botLog: () => readBotCheckLog(BOT_CHECK_LOG_MAX),
  turnstile: playTurnstileResultsFor,
};

const LIFT_WORDS = {
  notFound: "There is no such ban in the log.",
  alreadyLifted: "This ban is already lifted.",
} as const;

export const mountAdminBanWaveRoutes = (
  router: Router,
  admin: string,
  adminOnly: typeof AdminGuard,
  em: () => EntityManager,
  effects: ModerationEffects,
  deps: BanWaveDeps = banWaveDeps,
): void => {
  const answer = (ctx: Context, body: Record<string, unknown>) => {
    ctx.status = Status.OK;
    ctx.set("Cache-Control", "no-store");
    ctx.body = { error: 0, ...body };
  };
  const refuse = (ctx: Context, status: number, message: string, reason: string) => {
    ctx.status = status;
    ctx.set("Cache-Control", "no-store");
    ctx.body = { error: message, reason };
  };

  router.get(`${admin}/banwave`, apiVersion, adminOnly, async (ctx) => {
    // This server's last minute of counts first, so the list is up to now.
    await flushMouseCounts();
    const now = Date.now();
    answer(ctx, {
      candidates: await banWaveList(em(), deps, now),
      rule: { minActions: BAN_WAVE.minActions, minDays: BAN_WAVE.minDays, windowDays: BAN_WAVE.windowDays, maxPerWave: BAN_WAVE.maxPerWave },
      windowFrom: windowStart(now),
      noteSince: pageSorter.noteSince === null ? null : new Date(pageSorter.noteSince).toISOString(),
    });
  });

  router.post(`${admin}/banwave`, apiVersion, adminOnly, async (ctx) => {
    const parsed = parseWave(ctx.request.body);
    if (!parsed.ok) {
      refuse(ctx, Status.BAD_REQUEST, parsed.message, "badWave");
      return;
    }
    const outcome = await banWave(em(), deps, ctx.authUser.userid, parsed.userids, effects);
    answer(ctx, { ...outcome });
  });

  router.get(`${admin}/banwave/log`, apiVersion, adminOnly, async (ctx) => {
    answer(ctx, { bans: await readBanLog(em()) });
  });

  router.post(`${admin}/banwave/lift/:id`, apiVersion, adminOnly, async (ctx) => {
    const id = Number(ctx.params.id);
    if (!Number.isSafeInteger(id) || id < 1) {
      refuse(ctx, Status.NOT_FOUND, LIFT_WORDS.notFound, "notFound");
      return;
    }
    const outcome = await liftBotBan(em(), id, ctx.authUser.userid, effects);
    if (outcome !== "done") {
      refuse(ctx, outcome === "notFound" ? Status.NOT_FOUND : Status.CONFLICT, LIFT_WORDS[outcome], outcome);
      return;
    }
    answer(ctx, { lifted: true });
  });
};
