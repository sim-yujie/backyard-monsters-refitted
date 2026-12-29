import Router from "@koa/router";
import { describe, expect, mock, test } from "bun:test";

/** The new dashboard's own addresses: the real owner guard in front of each, and what they refuse. */

mock.module("../../server.js", () => ({ postgres: {}, redis: {} }));

const { mountAdminDeskRoutes } = await import("./desk.js");
const { makeAdminGuard } = await import("../../services/admin/adminGuard.js");

const mounted = (userid: number | null, socketHost: string | null = "chat.test") => {
  const guard = makeAdminGuard(
    async (ctx, next) => {
      if (userid === null) throw new Error("signed out");
      ctx.authUser = { userid } as never;
      await next();
    },
    (id) => id === 1
  );
  const written: string[][] = [];
  const router = new Router();
  mountAdminDeskRoutes(router, "/admin", guard as never, {
    em: () => ({ execute: async () => [] }) as never,
    redis: { send: async (command, args) => (written.push([command, ...args]), null) },
    socketHost: () => socketHost,
  });
  const call = async (method: string, path: string, id?: string) => {
    const layer = router.stack.find((one) => one.methods.includes(method) && one.path === path)!;
    const ctx = { params: { id, apiVersion: "v1.7.10-beta" }, query: {}, headers: {}, request: {}, method, path, set: () => undefined } as any;
    const run = async (i: number): Promise<void> => void (await layer.stack[i]?.(ctx, () => run(i + 1)));
    // The first is the address's version check, tested on its own.
    await run(1);
    return ctx as { status: number; body: any };
  };
  return { router, call, written };
};

const ALL = [
  ["POST", "/admin/live/ticket"],
  ["GET", "/admin/release-check"],
  ["GET", "/admin/players/:id/page"],
  ["POST", "/admin/players/:id/email"],
] as const;

describe("the new dashboard's addresses", () => {
  test("a player, or anyone signed out, gets the plain 404 of an unknown address, and no ticket is made", async () => {
    for (const who of [2, null]) {
      const { router, call, written } = mounted(who);
      expect(router.stack).toHaveLength(ALL.length);
      for (const [method, path] of ALL) expect(await call(method, path, "5")).toMatchObject({ status: 404, body: "Not Found" });
      expect(written).toEqual([]);
    }
  });

  test("the owner is told when live updates cannot work here, and that a player does not exist", async () => {
    expect(await mounted(1, null).call("POST", "/admin/live/ticket")).toMatchObject({ status: 409, body: { reason: "noSocket" } });
    for (const id of ["5", "0", "1; DROP"]) {
      expect(await mounted(1).call("GET", "/admin/players/:id/page", id)).toMatchObject({ status: 409, body: { reason: "noPlayer" } });
      expect(await mounted(1).call("POST", "/admin/players/:id/email", id)).toMatchObject({ status: 409, body: { reason: "noPlayer" } });
    }
  });
});
