import type Router from "@koa/router";
import type { EntityManager } from "@mikro-orm/postgresql";
import type { Context } from "koa";

import { Status } from "../../enums/StatusCodes.js";
import { MONSTER_MADNESS_DAYS, MONSTER_MADNESS_GOALS } from "../../game-data/events/monsterMadness.js";
import { apiVersion } from "../../middleware/apiVersioning.js";
import { USE_EVENTS_PAGE } from "../../services/events/eventSchedule/scheduleWords.js";
import {
  loadMonsterMadnessRuns,
  monsterMadnessMeta,
  monsterMadnessRuns,
  runningRun,
} from "../../services/events/monsterMadnessRuns.js";
import { getCurrentDateTime } from "../../utils/getCurrentDateTime.js";
import type { adminOnly as AdminGuard } from "./routes.js";

/**
 * The dashboard's Monster Madness box (`web/src/admin/monsterMadness.ts`), in
 * the Events tab. The event is on no calendar (owner, 11 Nov 2026): it runs
 * only when started here.
 *
 * - `GET /api/:apiVersion/admin/monster-madness`: the run on now (or null),
 *   the last run, the length and goals, and who changed it last.
 * - `POST /api/:apiVersion/admin/monster-madness`: refused (`409
 *   useEventsPage`) since the stored events schedule: runs are set ahead on
 *   the Events page (`controllers/admin/eventSchedule.ts`) and a running one
 *   is locked.
 *
 * Owner-only, like every dashboard route (`adminOnly`). A change reaches this
 * server at once and any other within a minute.
 */

export const monsterMadnessPanel = (now: number) => {
  const runs = monsterMadnessRuns();
  return {
    now,
    running: runningRun(now, runs),
    last: runs.at(-1) ?? null,
    days: MONSTER_MADNESS_DAYS,
    goals: MONSTER_MADNESS_GOALS,
    ...monsterMadnessMeta(),
  };
};

export const mountAdminMonsterMadnessRoutes = (
  router: Router,
  admin: string,
  adminOnly: typeof AdminGuard,
  em: () => EntityManager
): void => {
  const answer = (ctx: Context, status: number, body: Record<string, unknown>) => {
    ctx.status = status;
    ctx.set("Cache-Control", "no-store");
    ctx.body = body;
  };

  router.get(`${admin}/monster-madness`, apiVersion, adminOnly, async (ctx) => {
    await loadMonsterMadnessRuns(em());
    answer(ctx, Status.OK, { error: 0, ...monsterMadnessPanel(getCurrentDateTime()) });
  });

  // Since the stored events schedule (events-sched, 30 Nov 2026) Monster Madness
  // runs on dates set ahead on the Events page, and a running run is locked:
  // no start-now, no stop (owner, 30 Nov 2026).
  router.post(`${admin}/monster-madness`, apiVersion, adminOnly, (ctx) => {
    answer(ctx, Status.CONFLICT, { error: USE_EVENTS_PAGE, reason: "useEventsPage", ...monsterMadnessPanel(getCurrentDateTime()) });
  });
};
