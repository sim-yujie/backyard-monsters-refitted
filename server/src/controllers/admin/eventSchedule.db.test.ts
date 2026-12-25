import { afterAll, beforeAll, describe, expect, setSystemTime, test } from "bun:test";
import Router from "@koa/router";
import { MikroORM } from "@mikro-orm/postgresql";
import type { Server } from "node:http";
import Koa, { type Context, type Next } from "koa";

import { getGameVersion } from "../../config/VersionManifestConfig.js";
import { bodyParsers } from "../../middleware/bodyLimits.js";
import { jsonBodyCompat } from "../../middleware/jsonBody.js";
import ormConfig from "../../mikro-orm.config.js";
import { loadSchedule, resetHeldSchedule, seedScheduleIfMissing } from "../../services/events/eventSchedule/scheduleCache.js";
import { clearLiveCache } from "../../services/events/eventSchedule/scheduleLive.js";
import { getCurrentDateTime } from "../../utils/getCurrentDateTime.js";
import { mountAdminEventScheduleRoutes } from "./eventSchedule.js";

/**
 * The Events page's API over HTTP against a real Postgres, through the body
 * parsers the server mounts: the page's answer, a check, a save, a stale
 * save, a locked run, the live count. Redis is a stand-in.
 *
 * Opt-in: runs only when EVENTS_TEST_DB names a throwaway database with the
 * migrations applied, and refuses the shared `bym`. It EMPTIES
 * `bym.event_schedule` there and seeds it again, at a set time when Christmas
 * 2026 is still coming up.
 */
const dbName = process.env.EVENTS_TEST_DB;

const fakeOwner = async (ctx: Context, next: Next) => {
  ctx.authUser = { userid: 996_202 } as Context["authUser"];
  await next();
};

describe.skipIf(!dbName)("the Events page's API", () => {
  let orm: MikroORM;
  let server: Server;
  let base = "";
  const em = () => orm.em.fork();
  const get = async (path: string) => {
    const response = await fetch(`${base}${path}`);
    return { status: response.status, body: (await response.json()) as any };
  };
  const post = async (path: string, body: unknown) => {
    const response = await fetch(`${base}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    return { status: response.status, body: (await response.json()) as any };
  };

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("EVENTS_TEST_DB must be a throwaway database, not bym");
    setSystemTime(new Date("2026-12-10T12:00:00Z"));
    orm = await MikroORM.init({ ...ormConfig, dbName, debug: false, pool: { min: 0, max: 8 } });
    await em().execute(`DELETE FROM bym.event_schedule`);
    resetHeldSchedule();
    clearLiveCache();
    await seedScheduleIfMissing(em(), getCurrentDateTime());
    await loadSchedule(em());
    const redis = { smembers: async () => ["1", "2", "999999999"], sadd: async () => 0, incrby: async () => 0, get: async () => null, expire: async () => 0 };
    const app = new Koa();
    const router = new Router();
    mountAdminEventScheduleRoutes(router, "/api/:apiVersion/admin", fakeOwner as never, em, () => ({ em: em(), redis }));
    app.use(bodyParsers());
    app.use(jsonBodyCompat);
    app.use(router.routes());
    await new Promise<void>((resolve) => {
      server = app.listen(0, () => resolve());
    });
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;
    base = `http://127.0.0.1:${port}/api/${getGameVersion() ?? "v"}/admin/events`;
  });

  afterAll(async () => {
    setSystemTime();
    server?.close();
    resetHeldSchedule();
    await orm.close(true);
  });

  test("the page's answer: running, coming up, not scheduled, the weekly rules, the catalogue", async () => {
    const { status, body } = await get("/schedule");
    expect(status).toBe(200);
    expect(body.source).toBe("stored");
    expect(body.liveCount).toBe(body.running.length);
    expect(body.catalogue.map((entry: any) => entry.event)).toContain("krallen");
    expect(body.notScheduled.map((entry: any) => entry.event)).toEqual(expect.arrayContaining(["wmi1", "wmi2", "carnage", "brukwar", "madness"]));
    expect(body.weekend.rules).toMatchObject({ percent: { builders: 30 }, hours: 48, checkinGlimmers: 50, startDay: "Saturday", startTime: "08:00" });
    for (const run of body.running) expect(run).toMatchObject({ status: "running", edit: "locked" });
    const christmas = body.upcoming.find((run: any) => run.gameId === "christmas-2026");
    expect(christmas).toMatchObject({ edit: "open", numbers: { dayGlimmers: 15, tierGlimmers: [20, 135, 55, 80] } });
    expect(body.upcoming.filter((run: any) => run.event === "weekend").length).toBeLessThanOrEqual(12);
  });

  test("check: a change is checked and previewed, nothing saved", async () => {
    const before = (await get("/schedule")).body.version;
    const { status, body } = await post("/check", { action: "edit", ref: "christmas.0", scope: "this", hours: 480 });
    expect(status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.preview).toMatchObject({ action: "edit", affects: "Only this run", hours: 480 });
    expect(body.preview.changes.map((one: any) => one.field)).toEqual(["endsAt"]);
    expect(Array.isArray(body.overlaps)).toBe(true);
    expect((await get("/schedule")).body.version).toBe(before);

    const blocked = await post("/check", { action: "create", event: "wmi1", startsAt: getCurrentDateTime() + 600, hours: 168, repeat: "once" });
    expect(blocked.body).toMatchObject({ ok: false, refusal: { reason: "tooSoon" } });
    expect((await post("/check", { action: "edit" })).status).toBe(400);
  });

  test("save: with the version it started from; a stale one gets the latest back", async () => {
    const page = (await get("/schedule")).body;
    const saved = await post("/save", { action: "edit", ref: "christmas.0", scope: "this", hours: 480, version: page.version });
    expect(saved.status).toBe(200);
    expect(saved.body.saved.summary).toContain("Christmas");
    expect(saved.body.schedule.version).toBe(page.version + 1);
    const stale = await post("/save", { action: "cancel", ref: "christmas.1", scope: "this", version: page.version });
    expect(stale.status).toBe(409);
    expect(stale.body.reason).toBe("changedElsewhere");
    expect(stale.body.schedule.version).toBe(page.version + 1);
  });

  test("a running run is locked; an unknown run is not found", async () => {
    const page = (await get("/schedule")).body;
    const running = page.running[0];
    if (running) {
      const locked = await post("/save", { action: "cancel", ref: running.ref, scope: "this", version: page.version });
      expect(locked.status).toBe(409);
      expect(locked.body.reason).toBe("locked");
    }
    expect((await get("/runs/nope.0")).status).toBe(404);
    const detail = await get("/runs/krallen.1");
    expect(detail.status).toBe(200);
    expect(detail.body.series.repeat).toBe("monthly");
  });

  test("live: the badge count and players today", async () => {
    const { body } = await get("/live");
    expect(body.count).toBe((await get("/schedule")).body.running.length);
    for (const run of body.running) expect(run.playersToday === null || typeof run.playersToday === "number").toBe(true);
  });
});
