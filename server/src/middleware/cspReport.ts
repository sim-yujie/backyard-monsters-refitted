import type { Context, Middleware, Next } from "koa";
import type { Readable } from "node:stream";

import { Status } from "../enums/StatusCodes.js";
import { CSP_BODY_MAX, CSP_REPORT_PATH, cspReportBuffer, parseCspReports, type CspReportBuffer } from "../services/errors/cspReports.js";
import { cspReportLimiter } from "./rateLimiters.js";

/**
 * `POST /api/csp-report`: the game page's safety-rule reports (patch 11.7,
 * `services/errors/cspReports.ts`). Mounted in `server.ts` before the body
 * parser, which would read up to 2 MB: this reads at most
 * {@link CSP_BODY_MAX} itself, of the two report types only, and answers 204
 * whatever it kept, so a sender learns nothing. The CORS preflight the
 * Reporting API sends first is answered by `corsCacheControl`.
 */

const REPORT_TYPES = ["application/csp-report", "application/reports+json", "application/json"];

/** The body as text, or null when it runs past `max` bytes (reading stops there). */
export const readCapped = (stream: Readable, max: number): Promise<string | null> =>
  new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let done = false;
    const finish = (value: string | null) => {
      if (done) return;
      done = true;
      stream.removeAllListeners("data");
      resolve(value);
    };
    stream.on("data", (chunk: Buffer | string) => {
      const part = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
      size += part.length;
      if (size > max) {
        stream.pause();
        finish(null);
        return;
      }
      chunks.push(part);
    });
    stream.on("end", () => finish(Buffer.concat(chunks).toString("utf8")));
    stream.on("error", (err) => {
      if (!done) {
        done = true;
        reject(err);
      }
    });
  });

export interface CspReportDeps {
  readonly limiter: Middleware;
  readonly buffer: CspReportBuffer;
}

export const cspReportRoute =
  (deps: CspReportDeps = { limiter: cspReportLimiter, buffer: cspReportBuffer }) =>
  async (ctx: Context, next: Next): Promise<void> => {
    if (ctx.path !== CSP_REPORT_PATH || ctx.method !== "POST") return next();
    await deps.limiter(ctx, async () => {
      ctx.status = Status.NO_CONTENT;
      if (!ctx.request.is(REPORT_TYPES)) return;
      const declared = Number(ctx.get("Content-Length"));
      if (Number.isFinite(declared) && declared > CSP_BODY_MAX) return;
      let raw: string | null;
      try {
        raw = await readCapped(ctx.req, CSP_BODY_MAX);
      } catch {
        return;
      }
      if (raw === null) return;
      let body: unknown;
      try {
        body = JSON.parse(raw);
      } catch {
        return;
      }
      const violations = parseCspReports(body);
      if (violations.length > 0) deps.buffer.add(violations, ctx.ip);
    });
  };
