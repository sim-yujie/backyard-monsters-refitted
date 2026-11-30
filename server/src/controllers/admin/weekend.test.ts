import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import Router from "@koa/router";
import type { EntityManager } from "@mikro-orm/postgresql";
import type { Server } from "node:http";
import Koa, { type Context, type Next } from "koa";

import { getGameVersion } from "../../config/VersionManifestConfig.js";
import { bodyParsers } from "../../middleware/bodyLimits.js";
import { jsonBodyCompat } from "../../middleware/jsonBody.js";
import { holdSchedule, resetHeldSchedule } from "../../services/events/eventSchedule/scheduleCache.js";
import type { Change } from "../../services/events/eventSchedule/scheduleRules.js";
import type { saveChange } from "../../services/events/eventSchedule/scheduleSave.js";
import { seedScheduleDoc } from "../../services/events/eventSchedule/scheduleSeed.js";
import { getCurrentDateTime } from "../../utils/getCurrentDateTime.js";
import { mountAdminWeekendRoutes, weekendPanel } from "./weekend.js";

/**
 * The dashboard's OLD weekend panel over HTTP, through the same body parsers
 * the server mounts (`bodyParsers` then `jsonBodyCompat`), now a view of the
 * stored events schedule. The JSON middleware turns the dashboard's
 * `rotation` array and `percent` table into JSON text before the route sees
 * them; "Save settings" once failed on exactly that with "The rotation lists
 * unknown events." (400).
 *
 * No database: the schedule is held in memory and the save is a stand-in
 * that records the schedule change it was handed (the rules themselves are
 * `scheduleRules.test.ts`'s). The owner-only check is a stand-in too.
 */

const OWNER = 996201;
const LIVE_WEEKEND = {
  forced: null,
  enabled: true,
  percent: { hatch: 30, study: 30, plunder: 30, builders: 30 },
  rotation: ["builders", "plunder", "study", "hatch"],
  overrides: {},
  lengthHours: 48,
  firstWeekend: "2026-11-14",
  announceHours: 24,
  utcOffsetMinutes: 0,
};

const saved: Change[] = [];
const fakeSave = (async (_em: unknown, change: Change) => {
  saved.push(change);
  return { ok: true, applied: { summary: "saved" }, version: 2 };
}) as unknown as typeof saveChange;

const fakeOwner = async (ctx: Context, next: Next) => {
  ctx.authUser = { userid: OWNER } as Context["authUser"];
  await next();
};

describe("POST /admin/weekend through the real body middleware", () => {
  let server: Server;
  let url = "";

  const post = async (body: unknown) => {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return { status: response.status, body: (await response.json()) as any };
  };

  beforeAll(async () => {
    holdSchedule(seedScheduleDoc(getCurrentDateTime(), { weekend_events: LIVE_WEEKEND }));
    const app = new Koa();
    const router = new Router();
    mountAdminWeekendRoutes(router, "/api/:apiVersion/admin", fakeOwner as never, () => ({}) as EntityManager, fakeSave);
    app.use(bodyParsers());
    app.use(jsonBodyCompat);
    app.use(router.routes());
    await new Promise<void>((resolve) => {
      server = app.listen(0, () => resolve());
    });
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;
    url = `http://127.0.0.1:${port}/api/${getGameVersion() ?? "v"}/admin/weekend`;
  });

  afterAll(async () => {
    resetHeldSchedule();
    server?.close();
  });

  test("hands the dashboard's settings, rotation and percentages included, to the schedule as weekly rules", async () => {
    // The body exactly as the dashboard's "Save settings" sends it.
    const sent = {
      action: "settings",
      rotation: ["hatch", "builders", "study", "plunder"],
      percent: { builders: 25, plunder: 40, study: 30, hatch: 35 },
      firstWeekend: weekendPanel(getCurrentDateTime()).settings.firstWeekend,
      utcOffsetMinutes: 0,
      lengthHours: 48,
      announceHours: 24,
    };
    const { status, body } = await post(sent);
    expect(status).toBe(200);
    expect(body.error).toBe(0);
    expect(saved.at(-1) as unknown).toEqual({ action: "weekendRules", rotation: sent.rotation, percent: sent.percent, hours: 48, announceHours: 24 });
  });

  test("a new first weekend or time zone, Run now, Stop and Reset belong to the Events page", async () => {
    for (const body of [
      { action: "settings", firstWeekend: "2026-11-07" },
      { action: "settings", utcOffsetMinutes: 480 },
      { action: "force", event: "hatch", hours: 2 },
      { action: "stopForce" },
      { action: "reset" },
    ]) {
      const answer = await post(body);
      expect(answer.status).toBe(409);
      expect(answer.body.reason).toBe("useEventsPage");
    }
  });

  test("a weekend's swap or skip becomes that weekend run's own choice", async () => {
    const plan = weekendPanel(getCurrentDateTime()).plan;
    const later = plan[2]!;
    expect((await post({ action: "weekend", weekend: later.key, event: "skip" })).status).toBe(200);
    expect(saved.at(-1)).toMatchObject({ action: "weekend", boost: "skip" });
    expect((await post({ action: "weekend", weekend: later.key, event: null })).status).toBe(200);
    expect(saved.at(-1)).toMatchObject({ action: "weekend", boost: "rotation" });
  });

  test("still refuses a rotation with an unknown event", async () => {
    const { status, body } = await post({ action: "settings", rotation: ["builders", "picnic"] });
    expect(status).toBe(400);
    expect(body.error).toBe("The rotation lists unknown events.");
  });

  test("still refuses an empty rotation and a bad percentage", async () => {
    expect((await post({ action: "settings", rotation: [] })).body.error).toContain("at least one event");
    expect((await post({ action: "settings", percent: { builders: 500 } })).body.error).toContain("whole numbers");
  });
});

describe("the old panel's view of the schedule", () => {
  test("a run by hand whose end has passed is no longer 'running by hand'", () => {
    const now = getCurrentDateTime();
    holdSchedule(seedScheduleDoc(now, { weekend_events: { ...LIVE_WEEKEND, forced: { id: "hatch", since: now - 3600, until: now + 60 } } }));
    expect(weekendPanel(now).settings.forced).toMatchObject({ id: "hatch" });
    expect(weekendPanel(now + 61).settings.forced).toBeNull();
    resetHeldSchedule();
  });
});
