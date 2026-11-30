import type Router from "@koa/router";
import type { EntityManager } from "@mikro-orm/postgresql";
import type { Context } from "koa";

import { Status } from "../../enums/StatusCodes.js";
import { apiVersion } from "../../middleware/apiVersioning.js";
import { USE_EVENTS_PAGE } from "../../services/events/eventSchedule/scheduleWords.js";
import { loadWaveRuns, waveEventsPanel } from "../../services/events/waves/waveRuns.js";
import { getCurrentDateTime } from "../../utils/getCurrentDateTime.js";
import type { adminOnly as AdminGuard } from "./routes.js";

/**
 * The dashboard's wave events box (`web/src/admin/waveEvents.ts`), in the
 * Events tab: Start and Stop per event, one wave event on at a time (owner,
 * 27 Nov 2026). The generic control every wave event uses (Wild Monster
 * Invasion 1 and 2 now; Blitzkrieg, Brukkarg War's waves and Christmas later).
 * - `GET /api/:apiVersion/admin/wave-events`: every event, its last run and the run on now.
 * - `POST /api/:apiVersion/admin/wave-events`: refused (`409 useEventsPage`)
 *   since the stored events schedule: runs are set ahead on the Events page
 *   (`controllers/admin/eventSchedule.ts`) and a running one is locked.
 * Owner-only (`adminOnly`). A change reaches this server at once and any other within a minute.
 */
export const mountAdminWaveEventRoutes = (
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

  router.get(`${admin}/wave-events`, apiVersion, adminOnly, async (ctx) => {
    await loadWaveRuns(em());
    answer(ctx, Status.OK, { error: 0, ...waveEventsPanel(getCurrentDateTime()) });
  });

  // Since the stored events schedule (events-sched, 30 Nov 2026) wave events
  // run on dates set ahead on the Events page, and a running run is locked:
  // no start-now, no stop (owner, 30 Nov 2026).
  router.post(`${admin}/wave-events`, apiVersion, adminOnly, (ctx) => {
    answer(ctx, Status.CONFLICT, { error: USE_EVENTS_PAGE, reason: "useEventsPage", ...waveEventsPanel(getCurrentDateTime()) });
  });
};
