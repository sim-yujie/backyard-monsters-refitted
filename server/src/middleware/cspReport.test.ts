import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import Koa from "koa";
import type { Server } from "node:http";

import { CSP_BODY_MAX, CSP_REPORT_PATH, CspReportBuffer } from "../services/errors/cspReports.js";
import { cspReportRoute } from "./cspReport.js";

/**
 * `POST /api/csp-report` (patch 11.7): reads the two report types itself, at
 * most 16 KB, answers 204 whatever it kept, and leaves every other request to
 * the next middleware.
 */

let server: Server;
let base = "";
let limited = false;
let passedOn = 0;
const buffer = new CspReportBuffer();

beforeAll(async () => {
  const app = new Koa();
  app.use(
    cspReportRoute({
      limiter: async (ctx, next) => {
        if (limited) {
          ctx.status = 204;
          return;
        }
        await next();
      },
      buffer,
    }),
  );
  app.use((ctx) => {
    passedOn += 1;
    ctx.body = "next";
  });
  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const address = server.address();
  base = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
});

afterAll(() => server.close());

const post = (body: string, type = "application/csp-report") =>
  fetch(`${base}${CSP_REPORT_PATH}`, { method: "POST", headers: { "Content-Type": type }, body });

const report = (blocked: string) =>
  JSON.stringify({ "csp-report": { "document-uri": "https://play.test/", "effective-directive": "img-src", "blocked-uri": blocked } });

const waitingMessages = () =>
  [...(buffer as unknown as { waiting: Map<string, { message: string; count: number }> }).waiting.values()].map((e) => `${e.message} x${e.count}`);

describe("the CSP report address", () => {
  test("keeps both report types and answers 204", async () => {
    expect((await post(report("https://a.example/x.png"))).status).toBe(204);
    const list = JSON.stringify([{ type: "csp-violation", body: { documentURL: "https://play.test/", effectiveDirective: "connect-src", blockedURL: "wss://b.example/s" } }]);
    expect((await post(list, "application/reports+json")).status).toBe(204);
    expect(waitingMessages()).toEqual(["CSP: img-src blocked a.example x1", "CSP: connect-src blocked b.example x1"]);
  });

  test("a body over 16 KB, another type, or bad JSON is answered the same and dropped", async () => {
    const before = buffer.size;
    const big = JSON.stringify({ "csp-report": { "effective-directive": "img-src", "blocked-uri": "https://c.example/", pad: "x".repeat(CSP_BODY_MAX) } });
    expect((await post(big)).status).toBe(204);
    expect((await post(report("https://d.example/"), "text/plain")).status).toBe(204);
    expect((await post("{not json")).status).toBe(204);
    expect(buffer.size).toBe(before);
  });

  test("over the rate limit: answered, not kept", async () => {
    limited = true;
    const before = buffer.size;
    expect((await post(report("https://e.example/"))).status).toBe(204);
    expect(buffer.size).toBe(before);
    limited = false;
  });

  test("other paths and methods go on to the next middleware", async () => {
    const start = passedOn;
    expect(await (await fetch(`${base}/api/v1/other`, { method: "POST", body: "{}" })).text()).toBe("next");
    expect(await (await fetch(`${base}${CSP_REPORT_PATH}`)).text()).toBe("next");
    expect(passedOn).toBe(start + 2);
  });
});
