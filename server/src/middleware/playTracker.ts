import type { Context, Next } from "koa";

import { answeredOk, isRealActionRequest } from "../services/user/realActions.js";
import { playRecorder, type PlayRecorder } from "../services/suspicious/recorder.js";
import { isStaticPath } from "../utils/staticPaths.js";

/**
 * Feeds the Suspicious play counters (`services/suspicious/recorder.ts`):
 * every answered API request, signed in or not, and every real game action.
 * Mounted just inside `trackResponseTimes` and outside `ErrorInterceptor`
 * (`server.ts`), so it sees the status the client got (a 401 included) and
 * reads the account `verifyUserAuth` set, after the route has run. The
 * `/connection` heartbeat (also the health check Caddy and the uptime check
 * call), static files and CORS preflights (`OPTIONS`, which carry no sign-in
 * and are answered before this anyway) are skipped. It only adds to
 * counts in memory, never waits on a store, and never throws.
 *
 * @param recorder - The recorder; the process's own by default.
 */
export const playTracker =
  (recorder: () => PlayRecorder | null = playRecorder) =>
  async (ctx: Context, next: Next): Promise<void> => {
    if (ctx.method === "OPTIONS" || ctx.path === "/connection" || isStaticPath(ctx.path)) return next();
    const started = performance.now();
    try {
      await next();
    } finally {
      const into = recorder();
      if (into) {
        try {
          const atMs = Date.now();
          const authUserid = (ctx as { authUser?: { userid?: unknown } }).authUser?.userid;
          const userid = typeof authUserid === "number" ? authUserid : null;
          const ua = ctx.get("user-agent") || undefined;
          into.request({ userid, ip: ctx.ip, ua, path: ctx.path, status: ctx.status, ms: performance.now() - started, atMs });
          const matched = (ctx as { _matchedRoute?: string | RegExp })._matchedRoute;
          if (userid !== null && typeof matched === "string" && isRealActionRequest(ctx, matched) && answeredOk(ctx)) {
            into.action(userid, `${ctx.method} ${matched}`, atMs);
          }
        } catch {
          // A lost count only weakens one day's report.
        }
      }
    }
  };
