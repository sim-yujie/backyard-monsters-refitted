import type Router from "@koa/router";
import type { EntityManager } from "@mikro-orm/postgresql";
import type { Context } from "koa";

import { Status } from "../../enums/StatusCodes.js";
import { apiVersion } from "../../middleware/apiVersioning.js";
import { heldSchedule, loadSchedule } from "../../services/events/eventSchedule/scheduleCache.js";
import { runByRef, runsBetween, type Run, type ScheduleDoc } from "../../services/events/eventSchedule/scheduleDoc.js";
import { liveNumbers, type LiveDeps } from "../../services/events/eventSchedule/scheduleLive.js";
import { parseChange, runName } from "../../services/events/eventSchedule/scheduleRules.js";
import { saveChange, SCHEDULE_UNREADABLE, type SaveRefusal } from "../../services/events/eventSchedule/scheduleSave.js";
import { previewView, runDetailView, scheduleView, type LiveNumbers } from "../../services/events/eventSchedule/scheduleViews.js";
import { getCurrentDateTime } from "../../utils/getCurrentDateTime.js";
import type { adminOnly as AdminGuard } from "./routes.js";

/**
 * The owner's Events page (events-sched, 30 Nov 2026; the API contract is
 * `agent-handoffs/events-api.md`). One schedule for every built event: the
 * owner sets dates, repeats and the main numbers without code; a running run
 * is fully locked. Every rule lives in `services/events/eventSchedule/scheduleRules.ts`.
 *
 * - `GET  /api/:v/admin/events/schedule`: the whole page.
 * - `GET  /api/:v/admin/events/live`: the running runs' count and live numbers (menu badge, Home line).
 * - `GET  /api/:v/admin/events/runs/:ref`: one run, for its edit sheet.
 * - `POST /api/:v/admin/events/check`: a change checked, nothing saved (the confirm sheet).
 * - `POST /api/:v/admin/events/save`: a change saved, if the schedule is still at `version`.
 *
 * Owner-only (`adminOnly`). A save reaches this server at once, others within a minute.
 */

const REFUSAL_STATUS: Record<string, number> = {
  badChange: Status.BAD_REQUEST,
  badNumber: Status.BAD_REQUEST,
  notFound: Status.NOT_FOUND,
  scheduleUnreadable: Status.SERVICE_UNAVAILABLE,
};

export const mountAdminEventScheduleRoutes = (
  router: Router,
  admin: string,
  adminOnly: typeof AdminGuard,
  em: () => EntityManager,
  liveDeps: () => LiveDeps
): void => {
  const answer = (ctx: Context, status: number, body: Record<string, unknown>) => {
    ctx.status = status;
    ctx.set("Cache-Control", "no-store");
    ctx.body = body;
  };
  const refuse = (ctx: Context, refusal: SaveRefusal, extra: Record<string, unknown> = {}) =>
    answer(ctx, REFUSAL_STATUS[refusal.reason] ?? Status.CONFLICT, { ...refusal, ...extra });

  /** The live numbers of the runs running in `doc` now. */
  const liveOf = async (doc: ScheduleDoc, now: number): Promise<(run: Run) => LiveNumbers | null> => {
    const running = runsBetween(doc, now, now + 1).filter((run) => !run.cancelled && run.startsAt <= now);
    const numbers = await liveNumbers(liveDeps(), running, now);
    return (run) => numbers.get(run.ref) ?? null;
  };

  const schedule = async (now: number) => {
    const held = heldSchedule(now);
    return scheduleView(held.doc, held, now, await liveOf(held.doc, now));
  };

  router.get(`${admin}/events/schedule`, apiVersion, adminOnly, async (ctx) => {
    const now = getCurrentDateTime();
    await loadSchedule(em(), now);
    answer(ctx, Status.OK, { error: 0, ...(await schedule(now)) });
  });

  router.get(`${admin}/events/live`, apiVersion, adminOnly, async (ctx) => {
    const now = getCurrentDateTime();
    const doc = heldSchedule(now).doc;
    const running = runsBetween(doc, now, now + 1)
      .filter((run) => !run.cancelled && run.startsAt <= now)
      .sort((a, b) => a.endsAt - b.endsAt);
    const live = await liveOf(doc, now);
    answer(ctx, Status.OK, {
      error: 0,
      now,
      count: running.length,
      running: running.map((run) => ({
        ref: run.ref,
        name: runName(run),
        kind: run.event,
        endsAt: run.endsAt,
        playersToday: live(run)?.playersToday ?? null,
      })),
    });
  });

  router.get(`${admin}/events/runs/:ref`, apiVersion, adminOnly, async (ctx) => {
    const now = getCurrentDateTime();
    const held = await loadSchedule(em(), now);
    const found = runByRef(held.doc, String(ctx.params.ref ?? ""));
    if (!found) {
      refuse(ctx, { reason: "notFound", error: "That run is no longer in the schedule. Refresh the page." });
      return;
    }
    answer(ctx, Status.OK, { error: 0, ...runDetailView(held.doc, found.run, held, now, await liveOf(held.doc, now)) });
  });

  router.post(`${admin}/events/check`, apiVersion, adminOnly, async (ctx) => {
    const now = getCurrentDateTime();
    const parsed = parseChange(ctx.request.body);
    if (!parsed.ok) {
      refuse(ctx, parsed.refusal);
      return;
    }
    const outcome = await saveChange(em(), parsed.change, { version: null, by: ctx.authUser.userid, now, dryRun: true });
    if (!outcome.ok) {
      if (outcome.refusal.reason === "scheduleUnreadable") {
        refuse(ctx, outcome.refusal);
        return;
      }
      answer(ctx, Status.OK, { error: 0, ok: false, refusal: outcome.refusal, overlaps: [], peakAtOnce: 1, preview: null });
      return;
    }
    answer(ctx, Status.OK, { error: 0, ok: true, refusal: null, ...previewView(outcome.before, outcome.applied, parsed.change, now) });
  });

  router.post(`${admin}/events/save`, apiVersion, adminOnly, async (ctx) => {
    const now = getCurrentDateTime();
    const body = (ctx.request.body ?? {}) as Record<string, unknown>;
    const parsed = parseChange(body);
    if (!parsed.ok) {
      refuse(ctx, parsed.refusal);
      return;
    }
    const version = Number(body.version);
    if (!Number.isSafeInteger(version)) {
      refuse(ctx, { reason: "badChange", error: "The page is out of date. Refresh it and try again.", field: "version" });
      return;
    }
    if (heldSchedule(now).source === "fallback") await loadSchedule(em(), now);
    const outcome = await saveChange(em(), parsed.change, { version, by: ctx.authUser.userid, now });
    if (!outcome.ok) {
      if (outcome.refusal.reason === "changedElsewhere") {
        await loadSchedule(em(), now);
        refuse(ctx, outcome.refusal, { schedule: await schedule(now) });
        return;
      }
      refuse(ctx, outcome.refusal.reason === "scheduleUnreadable" ? { reason: "scheduleUnreadable", error: SCHEDULE_UNREADABLE } : outcome.refusal);
      return;
    }
    answer(ctx, Status.OK, {
      error: 0,
      saved: { summary: outcome.applied.summary, ref: outcome.applied.ref },
      schedule: await schedule(now),
    });
  });
};
