import { afterEach, describe, expect, mock, test } from "bun:test";
import type Router from "@koa/router";

/** While the Radio Tower is off its routes answer without a look at the database, the body or a limiter. */
const touched: string[] = [];
const forbidden = new Proxy({}, { get: (_, key) => { touched.push(String(key)); throw new Error("the database was asked"); } });
mock.module("../../server.js", () => ({ postgres: { em: forbidden }, redis: forbidden }));

const { mountRadioRoutes } = await import("./routes.js");
const { verifyUserAuth } = await import("../../middleware/auth.js");
const { setRadioOn } = await import("../../services/radio/state.js");
const { zonesKept } = await import("../../services/radio/quiet.js");

type Step = (ctx: any, next: () => Promise<void>) => Promise<void>;
const routes = new Map<string, Step[]>();
const note = (method: string) => (path: string, ...steps: Step[]) => void routes.set(`${method} ${path.split("/player/")[1]}`, steps);
mountRadioRoutes({ get: note("GET"), post: note("POST") } as unknown as Router);

const run = async (route: string, body: unknown) => {
  const steps = routes.get(route)!;
  const after = steps.slice(steps.indexOf(verifyUserAuth as unknown as Step) + 1);
  const ctx = { method: route.split(" ")[0], request: { body }, authUser: { userid: 5 }, set: () => {}, status: 0, body: null as any };
  const next = (i: number): Promise<void> => after[i]?.(ctx, () => next(i + 1)) ?? Promise.resolve();
  await next(0);
  return ctx;
};

describe("the Radio Tower's routes while it is off", () => {
  afterEach(() => void (touched.length = 0));

  test("the window only hears that it is off", async () => {
    setRadioOn(false);
    const ctx = await run("GET radio", undefined);
    expect([ctx.status, ctx.body.radio.available, ctx.body.radio.on]).toEqual([200, false, false]);
    expect(touched).toEqual([]);
  });
  test("nothing is saved, and no time zone is even read", async () => {
    setRadioOn(false);
    const before = zonesKept();
    for (const route of ["POST radio", "POST radio/test"]) {
      for (const body of [{ daily: 5 }, { kinds: '{"mail":false}' }, { on: false }, { tz: "eUROPE/bERLIN" }]) {
        const ctx = await run(route, body);
        expect([ctx.status, ctx.body.reason]).toEqual([409, "off"]);
      }
    }
    expect(touched).toEqual([]);
    expect(zonesKept()).toBe(before);
  });
});
