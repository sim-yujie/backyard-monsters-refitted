import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import Router from "@koa/router";
import { MikroORM } from "@mikro-orm/postgresql";
import type { Server } from "node:http";
import Koa, { type Context, type Next } from "koa";
import bodyParser from "koa-bodyparser";

import ormConfig from "../../mikro-orm.config.js";
import { getGameVersion } from "../../config/VersionManifestConfig.js";
import { Status } from "../../enums/StatusCodes.js";
import { jsonBodyCompat } from "../../middleware/jsonBody.js";
import { makeWordFilter } from "../../services/chat/badWords.js";
import { RECEIVED_MAX } from "../../services/yardplanner/blueprintRules.js";
import { mountBlueprintRoutes } from "./blueprintRoutes.js";

/**
 * Shared blueprints over HTTP against a real Postgres (beta 12): a code is a
 * frozen copy of types and positions only, traps only when ticked, the Yard
 * Planner gate on making and pasting, main and Inferno codes kept apart, the
 * last 5 pasted per yard kind, and removing one.
 *
 * Opt-in, like the other database tests: runs only when DASHBOARD_TEST_DB
 * names a throwaway database with every migration applied (never `bym`).
 * Players are `bptest_*`, account numbers from 996401. Everything is deleted
 * afterwards. The sign-in is a stand-in: `Authorization: Bearer <userid>`.
 */

const dbName = process.env.DASHBOARD_TEST_DB;

const SHARER = 996401;
const VIEWER = 996402;
const NO_PLANNER = 996403;
const ALL = [SHARER, VIEWER, NO_PLANNER];
const LIST = ALL.join(",");
const INFERNO_OF = (userid: number) => `${userid}99`;

const PLANNER = 10;
const TOWN_HALL = 14;
const WALL = 17;
const BOOBY = 24;

const fakeSignIn = async (ctx: Context, next: Next) => {
  const userid = Number(/^Bearer (\d+)$/.exec(ctx.get("Authorization"))?.[1]);
  if (!userid) ctx.throw(Status.UNAUTHORIZED, "Sign in");
  ctx.authUser = { userid } as Context["authUser"];
  await next();
};

/** A yard's buildingdata: these types, one entry each, finished. */
const buildings = (...types: number[]) =>
  Object.fromEntries(types.map((t, i) => [String(i + 1), { t, X: 0, Y: 0, l: 1 }]));

describe.skipIf(!dbName)("shared blueprints on a real database", () => {
  let orm: MikroORM;
  let server: Server;
  let base = "";
  let infernoOn = true;
  const em = () => orm.em.fork();
  const sql = <R = Record<string, any>>(query: string, params: unknown[] = []) => em().execute<R[]>(query, params);

  const call = async (method: string, path: string, as: number, body?: unknown) => {
    const response = await fetch(`${base}/api/v/bm/yardplanner/${path}`, {
      method,
      headers: { Authorization: `Bearer ${as}`, ...(body ? { "Content-Type": "application/json" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return { status: response.status, body: (await response.json()) as Record<string, any> };
  };

  const SHARED = [
    { id: 1, t: PLANNER, x: -200, y: -200, l: 3 },
    { id: 2, t: TOWN_HALL, x: -60, y: -60, l: 7, fort: 2 },
    { id: 3, t: WALL, x: 200, y: 200, l: 4 },
    { id: 4, t: BOOBY, x: 300, y: 300 },
  ];
  const share = (as: number, extra: Record<string, unknown> = {}) =>
    call("POST", "blueprints", as, { name: "Ring base", traps: false, nodes: SHARED, ...extra });
  const paste = (as: number, code: string, baseid?: string) =>
    call("POST", "received", as, { code, ...(baseid ? { baseid } : {}) });

  const setYard = (userid: number, type: "main" | "inferno", data: Record<string, unknown>, expansion: number) =>
    sql(`UPDATE bym.save SET buildingdata = ?::jsonb, storedata = ?::jsonb WHERE userid = ? AND type = ?`, [
      JSON.stringify(data),
      JSON.stringify(expansion > 0 ? { [type === "inferno" ? "ENLI" : "ENL"]: { q: expansion } } : {}),
      userid,
      type,
    ]);

  const clean = async () => {
    await sql(`DELETE FROM bym.blueprint_received WHERE userid IN (${LIST})`);
    await sql(`DELETE FROM bym.blueprint_share WHERE userid IN (${LIST})`);
  };

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("DASHBOARD_TEST_DB must be a throwaway database, not bym");
    orm = await MikroORM.init({ ...ormConfig, dbName, debug: false, pool: { min: 0, max: 4 } });
    await clean();
    await sql(`UPDATE bym."user" SET save_basesaveid = NULL WHERE userid IN (${LIST})`);
    await sql(`DELETE FROM bym.save WHERE userid IN (${LIST})`);
    for (const userid of ALL) {
      const name = `bptest_${userid}`;
      await sql(
        `INSERT INTO bym."user" (userid, username, email, password, blocked_users) VALUES (?, ?, ?, 'x', '[]') ON CONFLICT DO NOTHING`,
        [userid, name, `${name}@test.invalid`],
      );
      const [main] = await sql(
        `INSERT INTO bym.save (userid, saveuserid, baseid, baseid_inferno, type, points, basevalue, createtime, name, credits, attacks,
                               takeover_date, created_at, lastupdate_at)
         VALUES (?, ?, ?, ?, 'main', '0', '0', 0, 'yard', 0, '[]', now(), now(), now()) RETURNING basesaveid`,
        [userid, userid, `${userid}00`, Number(INFERNO_OF(userid))],
      );
      await sql(
        `INSERT INTO bym.save (userid, saveuserid, baseid, type, points, basevalue, createtime, name, credits, attacks,
                               takeover_date, created_at, lastupdate_at)
         VALUES (?, ?, ?, 'inferno', '0', '0', 0, 'inferno', 0, '[]', now(), now(), now())`,
        [userid, userid, INFERNO_OF(userid)],
      );
      await sql(`UPDATE bym."user" SET save_basesaveid = ? WHERE userid = ?`, [main!.basesaveid, userid]);
    }

    const version = getGameVersion();
    const app = new Koa();
    const router = new Router();
    const filter = makeWordFilter({});
    const pass = async (_ctx: Context, next: Next) => next();
    mountBlueprintRoutes(router, {
      em,
      signedIn: [fakeSignIn],
      limiters: { create: pass, write: pass, read: pass },
      filter: () => filter,
      infernoOn: () => infernoOn,
    });
    app.use(bodyParser({ enableTypes: ["json"] }));
    app.use(jsonBodyCompat);
    app.use(async (ctx, next) => {
      ctx.path = ctx.path.replace(/^\/api\/v\//, `/api/${version ?? "v"}/`);
      await next();
    });
    app.use(router.routes());
    await new Promise<void>((resolve) => {
      server = app.listen(0, () => resolve());
    });
    const address = server.address();
    base = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
  });

  beforeEach(async () => {
    infernoOn = true;
    await clean();
    await setYard(SHARER, "main", buildings(PLANNER, TOWN_HALL, WALL, BOOBY), 3);
    await setYard(SHARER, "inferno", buildings(PLANNER, TOWN_HALL, WALL), 0);
    await setYard(VIEWER, "main", buildings(PLANNER, TOWN_HALL), 1);
    await setYard(VIEWER, "inferno", buildings(PLANNER), 0);
    await setYard(NO_PLANNER, "main", buildings(TOWN_HALL), 0);
    await setYard(NO_PLANNER, "inferno", buildings(TOWN_HALL), 0);
  });

  afterAll(async () => {
    server?.close();
    if (!orm) return;
    await clean();
    await sql(`UPDATE bym."user" SET save_basesaveid = NULL WHERE userid IN (${LIST})`);
    await sql(`DELETE FROM bym.save WHERE userid IN (${LIST})`);
    await sql(`DELETE FROM bym."user" WHERE userid IN (${LIST})`);
    await orm.close();
  });

  test("a share stores types and positions only, the yard's own plot size, no traps unless ticked", async () => {
    const made = await share(SHARER);
    expect(made.status).toBe(200);
    const blueprint = made.body.blueprint;
    expect(blueprint.code).toMatch(/^BP-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{5}$/);
    expect(blueprint).toMatchObject({ name: "Ring base", sharer: `bptest_${SHARER}`, kind: "main", expansion: 3, traps: false });
    expect(blueprint.nodes).toEqual([
      { t: PLANNER, x: -200, y: -200 },
      { t: TOWN_HALL, x: -60, y: -60 },
      { t: WALL, x: 200, y: 200 },
    ]);
    const [row] = await sql(`SELECT nodes::text AS nodes FROM bym.blueprint_share WHERE code = ?`, [blueprint.code.slice(3)]);
    expect(row!.nodes).not.toContain('"id"');
    expect(row!.nodes).not.toContain('"l"');

    const withTraps = await share(SHARER, { traps: true });
    expect(withTraps.body.blueprint.traps).toBe(true);
    expect(withTraps.body.blueprint.nodes.map((node: { t: number }) => node.t)).toEqual([PLANNER, TOWN_HALL, WALL, BOOBY]);

    // Read back by code, in any spelling.
    const read = await call("GET", `blueprints/${blueprint.code.toLowerCase()}`, VIEWER);
    expect(read.status).toBe(200);
    expect(read.body.blueprint).toEqual(blueprint);
  });

  test("names go through the word filter; a layout the yard does not have is refused", async () => {
    expect((await share(SHARER, { name: "fuck walls" })).body.reason).toBe("badWords");
    expect((await share(SHARER, { name: "  " })).body.reason).toBe("nameNeeded");
    expect((await share(SHARER, { name: "x".repeat(21) })).body.reason).toBe("tooLong");
    const twoHalls = [...SHARED, { id: 9, t: TOWN_HALL, x: 400, y: 400 }];
    const refused = await share(SHARER, { nodes: twoHalls });
    expect(refused.status).toBe(400);
    expect(refused.body.reason).toBe("badLayout");
    expect((await share(SHARER, { nodes: [SHARED[3]] })).body.reason).toBe("empty");
    expect(await sql(`SELECT 1 FROM bym.blueprint_share WHERE userid = ?`, [SHARER])).toHaveLength(0);
  });

  test("making and pasting both need a Yard Planner in that yard (409, never 403)", async () => {
    const refused = await call("POST", "blueprints", NO_PLANNER, { name: "Mine", nodes: [{ t: TOWN_HALL, x: 0, y: 0 }] });
    expect(refused.status).toBe(409);
    expect(refused.body).toMatchObject({ reason: "plannerNeeded", error: "Build a Yard Planner" });

    const code = (await share(SHARER)).body.blueprint.code;
    const pasted = await paste(NO_PLANNER, code);
    expect(pasted.status).toBe(409);
    expect(pasted.body.reason).toBe("plannerNeeded");
    expect((await call("GET", "received", NO_PLANNER)).body.received).toEqual([]);
  });

  test("main codes open only in the main yard, Inferno codes only in the Inferno", async () => {
    const main = (await share(SHARER)).body.blueprint;
    const inferno = (
      await call("POST", "blueprints", SHARER, {
        name: "Hot ring",
        traps: false,
        nodes: [{ t: WALL, x: 0, y: 0 }],
        baseid: INFERNO_OF(SHARER),
      })
    ).body.blueprint;
    expect(inferno).toMatchObject({ kind: "inferno", expansion: 0 });

    const wrongInInferno = await paste(VIEWER, main.code, INFERNO_OF(VIEWER));
    expect(wrongInInferno.status).toBe(409);
    expect(wrongInInferno.body).toMatchObject({ reason: "forMain", error: "That is a main yard blueprint. Open it in your main yard." });
    expect((await paste(VIEWER, inferno.code)).body.reason).toBe("forInferno");

    expect((await paste(VIEWER, main.code)).body.received.map((b: { code: string }) => b.code)).toEqual([main.code]);
    expect((await paste(VIEWER, inferno.code, INFERNO_OF(VIEWER))).body.received.map((b: { code: string }) => b.code)).toEqual([
      inferno.code,
    ]);
    // Each yard lists its own.
    expect((await call("GET", "received", VIEWER)).body.received).toHaveLength(1);
    expect((await call("GET", `received?baseid=${INFERNO_OF(VIEWER)}`, VIEWER)).body.received).toHaveLength(1);

    // Someone else's Inferno, or the Inferno switched off: not here.
    expect((await paste(VIEWER, inferno.code, INFERNO_OF(SHARER))).body.reason).toBe("notHere");
    infernoOn = false;
    expect((await paste(VIEWER, inferno.code, INFERNO_OF(VIEWER))).body.reason).toBe("notHere");
  });

  test("bad and unknown codes get a plain short answer", async () => {
    const bad = await paste(VIEWER, "hello");
    expect(bad.status).toBe(400);
    expect(bad.body).toEqual({ error: "That is not a blueprint code.", reason: "badCode" });
    const unknown = await paste(VIEWER, "BP-ZZZZZ");
    expect(unknown.status).toBe(404);
    expect(unknown.body).toEqual({ error: "No blueprint has that code.", reason: "unknownCode" });
  });

  test("the list keeps the last 5 pasted, newest first; a repeat moves up; one can be removed", async () => {
    const codes: string[] = [];
    for (let i = 0; i < RECEIVED_MAX + 2; i++) {
      codes.push((await share(SHARER, { name: `Base ${i + 1}` })).body.blueprint.code);
    }
    for (const code of codes) await paste(VIEWER, code);
    let list = (await call("GET", "received", VIEWER)).body.received as { code: string; name: string; sharer: string }[];
    expect(list.map((b) => b.code)).toEqual(codes.slice(-RECEIVED_MAX).reverse());
    expect(list[0]).toMatchObject({ name: `Base ${RECEIVED_MAX + 2}`, sharer: `bptest_${SHARER}` });
    expect(await sql(`SELECT 1 FROM bym.blueprint_received WHERE userid = ?`, [VIEWER])).toHaveLength(RECEIVED_MAX);

    // Pasting one already on the list brings it to the top, nothing drops.
    const oldest = codes[2]!;
    list = (await paste(VIEWER, oldest)).body.received;
    expect(list.map((b) => b.code)[0]).toBe(oldest);
    expect(list).toHaveLength(RECEIVED_MAX);

    const removed = await call("DELETE", `received/${oldest}`, VIEWER);
    expect(removed.status).toBe(200);
    expect(removed.body.received.map((b: { code: string }) => b.code)).not.toContain(oldest);
    expect(removed.body.received).toHaveLength(RECEIVED_MAX - 1);
    // The code itself lives on: it never expires.
    expect((await call("GET", `blueprints/${oldest}`, VIEWER)).status).toBe(200);
  });
});
