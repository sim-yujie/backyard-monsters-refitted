import Router from "@koa/router";
import { describe, expect, mock, test } from "bun:test";

/** What the pages under More read: the real owner guard in front, and what each refuses. */

mock.module("../../server.js", () => ({ postgres: {}, redis: {} }));

const { mountAdminMoreRoutes } = await import("./more.js");
const { makeAdminGuard } = await import("../../services/admin/adminGuard.js");
const { parseCursor } = await import("../../services/desk/doneLog.js");
const { builtInScheduleDoc } = await import("../../services/events/eventSchedule/scheduleSeed.js");

const mounted = (userid: number | null, execute: (sql: string) => Promise<unknown[]> = async () => []) => {
  const guard = makeAdminGuard(
    async (ctx, next) => {
      if (userid === null) throw new Error("signed out");
      ctx.authUser = { userid } as never;
      await next();
    },
    (id) => id === 1
  );
  let read = 0;
  const router = new Router();
  mountAdminMoreRoutes(router, "/admin", guard as never, {
    em: () => ({ execute: (sql: string) => (read++, execute(sql)) }) as never,
    schedule: builtInScheduleDoc,
    autoFund: () => false,
  });
  const call = async (path: string, query: Record<string, string> = {}) => {
    const layer = router.stack.find((one) => one.path === path)!;
    const ctx = { params: { apiVersion: "v1.7.10-beta" }, query, headers: {}, request: {}, method: "GET", path, set: () => undefined } as any;
    const run = async (i: number): Promise<void> => void (await layer.stack[i]?.(ctx, () => run(i + 1)));
    await run(1);
    return ctx as { status: number; body: any };
  };
  return { router, call, reads: () => read };
};

describe("the routes behind More", () => {
  test("a player, or anyone signed out, gets the plain 404 of an unknown address and nothing is read", async () => {
    for (const who of [2, null]) {
      const { router, call, reads } = mounted(who);
      expect(router.stack.map((one) => one.path)).toEqual(["/admin/more", "/admin/done"]);
      for (const { path } of router.stack) expect(await call(path as string)).toMatchObject({ status: 404, body: "Not Found" });
      expect(reads()).toBe(0);
    }
  });

  test("one part that cannot be read is null and the rest of the menu still comes", async () => {
    const { call } = mounted(1, async (sql) => {
      if (sql.includes("chat_moderator")) throw new Error("away");
      if (sql.includes("count(")) return [{ n: 3, live: 1, coming: 0, drafts: 2 }];
      return [];
    });
    const { status, body } = await call("/admin/more");
    expect(status).toBe(200);
    expect(body.more).toMatchObject({ moderators: null, words: 3, maintenance: { on: false }, announcements: { live: 1, drafts: 2 }, scan: null });
    expect(body.more.events.now).toBeArray();
    // Nothing stored: the Telegram bridge and the three bot checks start on.
    expect(body.more.helpersOff).toEqual(["discordBot", "discordLink", "serviceAccount", "mouseCheck"]);
  });

  test("the record refuses a part or a place that does not exist", async () => {
    const { call, reads } = mounted(1);
    for (const query of <Record<string, string>[]>[{ kind: "users" }, { before: "yesterday" }, { before: "2026-12-30T10:00:00.000000Z~users~1" }]) {
      expect(await call("/admin/done", query)).toMatchObject({ status: 400, body: { reason: "badQuery" } });
    }
    expect(reads()).toBe(0);
    expect(await call("/admin/done")).toMatchObject({ status: 200, body: { rows: [], next: null } });
    expect(parseCursor("2026-12-30T10:00:00.123456Z~shiny~12")).toEqual({ at: "2026-12-30T10:00:00.123456Z", kind: "shiny", id: 12 });
  });
});
