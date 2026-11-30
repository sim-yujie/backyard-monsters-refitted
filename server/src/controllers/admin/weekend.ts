import type Router from "@koa/router";
import type { EntityManager } from "@mikro-orm/postgresql";
import type { Context } from "koa";

import { Status } from "../../enums/StatusCodes.js";
import {
  DEFAULT_WEEKEND_SETTINGS,
  WEEKEND_EVENT_IDS,
  WEEKEND_EVENT_INFO,
  WEEKEND_LIMITS,
  type WeekendOverride,
  type WeekendSettings,
} from "../../game-data/events/weekendEvents.js";
import { apiVersion } from "../../middleware/apiVersioning.js";
import { heldSchedule, loadSchedule } from "../../services/events/eventSchedule/scheduleCache.js";
import { runsBetween, type ScheduleDoc } from "../../services/events/eventSchedule/scheduleDoc.js";
import { currentWeekendSeries, firstReachableWeekend, type Change } from "../../services/events/eventSchedule/scheduleRules.js";
import { saveChange } from "../../services/events/eventSchedule/scheduleSave.js";
import { USE_EVENTS_PAGE } from "../../services/events/eventSchedule/scheduleWords.js";
import { weekendState } from "../../services/events/weekendSchedule.js";
import { envForced, parseWeekendChange, weekendSettings, type WeekendChange } from "../../services/events/weekendSettings.js";
import { getCurrentDateTime } from "../../utils/getCurrentDateTime.js";
import { logger } from "../../utils/logger.js";
import type { adminOnly as AdminGuard } from "./routes.js";

/**
 * The dashboard's OLD weekend events panel (`web/src/admin/weekend.ts`), kept
 * working on the stored events schedule (events-sched, 30 Nov 2026) until
 * the new Events page replaces it (`controllers/admin/eventSchedule.ts`).
 * The schedule is the only store: this panel reads it and writes to it, and
 * the old `weekend_events` row is no longer read or written.
 *
 * - `GET /api/:apiVersion/admin/weekend`: the weekend rules in the old shape,
 *   what runs now and next, the next 8 weekends. A "Run now" run whose end has
 *   passed is reported as none (the stale "Running by hand" fixed).
 * - `POST /api/:apiVersion/admin/weekend { action, … }`: `weekend` (swap or
 *   skip one weekend, or back to its turn) and `settings` (percentages,
 *   rotation, length, pop-up lead; `enabled: false` cancels every weekend
 *   from the next one on) go through the schedule's rules: a running weekend
 *   is locked, nothing may change inside the last hour. `force`, `stopForce`,
 *   `reset`, and a new first weekend or time zone are refused
 *   (`useEventsPage`): no "Run now" (the 1-hour rule), no stop (the lock).
 *
 * Owner-only, like every dashboard route (`adminOnly`).
 */

/** The weekend rules in the old settings' shape, from the schedule. */
const settingsFromSchedule = (doc: ScheduleDoc, now: number): WeekendSettings => {
  const series = currentWeekendSeries(doc, now);
  const rules = series?.weekend;
  const overrides: Record<string, WeekendOverride> = {};
  for (const run of runsBetween(doc, now, now + 10 * 7 * 86_400)) {
    if (run.event !== "weekend" || !run.weekend || run.weekend.how === "byHand") continue;
    if (run.cancelled) overrides[run.gameId] = "skip";
    else if (run.weekend.how === "swapped") overrides[run.gameId] = run.weekend.boost;
  }
  const byHand = runsBetween(doc, now, now + 1).find((run) => run.weekend?.how === "byHand" && !run.cancelled && run.startsAt <= now);
  const pattern = series ? runsBetween({ ...doc, series: [series] }, 0, series.endsAt).find((run) => run.k === 0) : null;
  return {
    enabled: series !== null,
    rotation: rules?.rotation ?? DEFAULT_WEEKEND_SETTINGS.rotation,
    percent: rules?.percent ?? DEFAULT_WEEKEND_SETTINGS.percent,
    firstWeekend: pattern ? pattern.gameId : DEFAULT_WEEKEND_SETTINGS.firstWeekend,
    utcOffsetMinutes: rules?.keyOffsetMinutes ?? 0,
    lengthHours: series ? Math.round((series.endsAt - series.startsAt) / 3600) : DEFAULT_WEEKEND_SETTINGS.lengthHours,
    announceHours: rules?.announceHours ?? DEFAULT_WEEKEND_SETTINGS.announceHours,
    overrides,
    // Only a run by hand still on: one whose end has passed is no longer "running by hand".
    forced: byHand ? { id: byHand.weekend!.boost, since: byHand.startsAt, until: byHand.endsAt } : null,
  };
};

/** The next 8 weekends in the old panel's rows. */
const planFromSchedule = (doc: ScheduleDoc, now: number) =>
  runsBetween(doc, now, now + 9 * 7 * 86_400)
    .filter((run) => run.event === "weekend" && run.weekend && run.weekend.how !== "byHand" && run.endsAt > now)
    .sort((a, b) => a.startsAt - b.startsAt)
    .slice(0, 8)
    .map((run) => ({
      key: run.gameId,
      startsAt: run.startsAt,
      rotation: run.weekend!.rotationBoost,
      override: run.cancelled ? ("skip" as const) : run.weekend!.how === "swapped" ? run.weekend!.boost : null,
      runs: run.cancelled ? null : run.weekend!.boost,
    }));

/** The panel's whole answer. */
export const weekendPanel = (now: number) => {
  const held = heldSchedule(now);
  return {
    now,
    settings: settingsFromSchedule(held.doc, now),
    updatedAt: held.updatedAt,
    updatedBy: held.updatedBy,
    // What players get, `WEEKEND_FORCE` included.
    state: weekendState(weekendSettings(), now),
    plan: planFromSchedule(held.doc, now),
    // A local `WEEKEND_FORCE` overrides what is stored here.
    envForced: envForced(process.env)?.id ?? null,
    events: WEEKEND_EVENT_IDS.map((id) => WEEKEND_EVENT_INFO[id]),
    limits: WEEKEND_LIMITS,
  };
};

/** The old panel's change as a schedule change, or why it cannot be one. */
export const scheduleChangeOf = (change: WeekendChange, doc: ScheduleDoc, now: number): Change | { refused: string } => {
  switch (change.action) {
    case "weekend": {
      const run = runsBetween(doc, now - 7 * 86_400, now + 400 * 86_400).find(
        (one) => one.event === "weekend" && one.weekend?.how !== "byHand" && one.gameId === change.weekend
      );
      if (!run) return { refused: "That weekend has no boost in the schedule." };
      return { action: "weekend", ref: run.ref, boost: change.event === null ? "rotation" : change.event };
    }
    case "settings": {
      const current = settingsFromSchedule(doc, now);
      if ((change.firstWeekend !== undefined && change.firstWeekend !== current.firstWeekend) ||
          (change.utcOffsetMinutes !== undefined && change.utcOffsetMinutes !== current.utcOffsetMinutes)) {
        return { refused: USE_EVENTS_PAGE };
      }
      if (change.enabled === false) {
        const series = currentWeekendSeries(doc, now);
        const k = series ? firstReachableWeekend(series, now) : null;
        if (!series || k === null) return { refused: "Weekend boosts are already off." };
        return { action: "cancel", ref: `${series.id}.${k}`, scope: "later" };
      }
      if (change.enabled === true && !current.enabled) return { refused: USE_EVENTS_PAGE };
      return {
        action: "weekendRules",
        ...(change.rotation ? { rotation: change.rotation } : {}),
        ...(change.percent ? { percent: change.percent } : {}),
        ...(change.lengthHours !== undefined ? { hours: change.lengthHours } : {}),
        ...(change.announceHours !== undefined ? { announceHours: change.announceHours } : {}),
      };
    }
    default:
      return { refused: USE_EVENTS_PAGE };
  }
};

export const mountAdminWeekendRoutes = (
  router: Router,
  admin: string,
  adminOnly: typeof AdminGuard,
  em: () => EntityManager,
  save: typeof saveChange = saveChange
): void => {
  const answer = (ctx: Context, status: number, body: Record<string, unknown>) => {
    ctx.status = status;
    ctx.set("Cache-Control", "no-store");
    ctx.body = body;
  };

  router.get(`${admin}/weekend`, apiVersion, adminOnly, async (ctx) => {
    await loadSchedule(em());
    answer(ctx, Status.OK, { error: 0, ...weekendPanel(getCurrentDateTime()) });
  });

  router.post(`${admin}/weekend`, apiVersion, adminOnly, async (ctx) => {
    const parsed = parseWeekendChange(ctx.request.body);
    if (!parsed.ok) {
      answer(ctx, Status.BAD_REQUEST, { error: parsed.message, reason: "badChange" });
      return;
    }
    const now = getCurrentDateTime();
    const doc = heldSchedule(now).doc;
    const change = scheduleChangeOf(parsed.value, doc, now);
    if ("refused" in change) {
      answer(ctx, Status.CONFLICT, { error: change.refused, reason: "useEventsPage", ...weekendPanel(now) });
      return;
    }
    const outcome = await save(em(), change, { version: null, by: ctx.authUser.userid, now });
    if (!outcome.ok) {
      answer(ctx, outcome.refusal.reason === "badNumber" || outcome.refusal.reason === "badChange" ? Status.BAD_REQUEST : Status.CONFLICT, {
        ...outcome.refusal,
        ...weekendPanel(now),
      });
      return;
    }
    logger.info(`Dashboard (old weekend panel): ${parsed.value.action} by ${ctx.authUser.userid}: ${outcome.applied.summary}`);
    answer(ctx, Status.OK, { error: 0, ...weekendPanel(now) });
  });
};
