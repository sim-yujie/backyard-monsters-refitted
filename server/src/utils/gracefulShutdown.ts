import type { Server } from "node:http";
import type { Context, Next } from "koa";
import { logger } from "./logger.js";

/**
 * A clean stop on SIGTERM (beta 10, owner's pick B+, 27 Nov 2026; ticket
 * B10-24), and the keep-alive the server agrees with Caddy.
 *
 * A release restarts the game server (`deploy/prod.sh up -d --build`):
 * Docker sends SIGTERM, waits `stop_grace_period` (docker-compose.prod.yml),
 * then kills. Before this, a request being handled at that moment was cut
 * off: an attack start, a save, a purchase answered with a network error.
 * Now the server:
 *
 * 1. answers every request from then on with `Connection: close`
 *    ({@link closeConnectionsWhileStopping}), so Caddy drops each kept
 *    connection once its answer is in, instead of sending the next request
 *    down a connection that is about to be cut;
 * 2. stops the background sweeps and the chat sockets at once
 *    (`stoppers`), so nothing new starts on the database meanwhile;
 * 3. keeps listening and answering for {@link SHUTDOWN_QUIET_MS}, its
 *    health check ({@link HEALTH_PATH}) saying 503, so Caddy stops sending
 *    it requests (deploy/Caddyfile `health_uri`) and every connection Caddy
 *    kept is used and dropped that way;
 * 4. stops taking new connections, so Caddy's next try fails to connect and
 *    it holds the request until the new server is up (`lb_try_duration`,
 *    deploy/Caddyfile) instead of answering with an error, and lets every
 *    request already being handled finish, up to `graceMs` from the signal;
 * 5. closes whatever is still open after that, then runs the closers (the
 *    error buffer, the database and Redis, the log files) and exits 0, and
 *    exits by {@link SHUTDOWN_DEADLINE_MS} whatever is still running, well
 *    before Docker's kill.
 *
 * SIGINT (Ctrl+C on a development server) is left as it was: it stops at once.
 *
 * ## Keep-alive (B10-24)
 *
 * Caddy keeps its connections to the server open between requests and reuses
 * them. Whichever side closes an idle one first must be Caddy: when the
 * server closes it, a request Caddy is just then sending down it is lost, and
 * Caddy cannot send a POST again, so the player gets a 502 (2,730 of them in
 * the week to 28 Nov). Bun closes an idle connection after 5 s by default and
 * Caddy after 2 minutes, so the server's side is set to
 * {@link KEEP_ALIVE_MS}, past both Caddy's default and the 60 s the
 * Caddyfile asks for.
 */

export interface ShutdownOptions {
  /** The game API's HTTP server (`app.listen`). */
  readonly http: Pick<Server, "close" | "closeIdleConnections" | "closeAllConnections">;
  /** Run at once, before the requests finish: background sweeps and sockets that must not start new work. */
  readonly stoppers?: ReadonlyArray<readonly [name: string, stop: () => unknown]>;
  /** Run in order once the HTTP server is closed; one that fails or hangs does not stop the rest. */
  readonly closers?: ReadonlyArray<readonly [name: string, close: () => unknown]>;
  /** How long open requests get to finish. Keep it under the compose file's stop_grace_period. */
  readonly graceMs?: number;
  /** How long each closer gets. */
  readonly closerMs?: number;
  /** When it exits whatever is still running, from the signal. */
  readonly deadlineMs?: number;
  /** How long it keeps listening, every answer closing its connection, before it stops taking connections. Part of `graceMs`. */
  readonly quietMs?: number;
  readonly exit?: (code: number) => void;
}

/** Open requests get 10 s. */
export const SHUTDOWN_GRACE_MS = 10_000;
/** Each closer gets 2 s. */
export const CLOSER_MS = 2_000;
/**
 * It exits by 24 s after SIGTERM whatever is still running; Docker kills at
 * 30 s (`stop_grace_period`), so 6 s are always left over (a test holds the
 * compose file to this).
 */
export const SHUTDOWN_DEADLINE_MS = 24_000;
/**
 * For the first 3 s after SIGTERM the server still listens and answers, each
 * answer saying `Connection: close`, so Caddy drops every connection it uses
 * safely before the server closes any (cutting one Caddy was sending on lost
 * a request). Part of {@link SHUTDOWN_GRACE_MS}.
 */
export const SHUTDOWN_QUIET_MS = 3_000;
/** How often idle keep-alive connections are closed while requests finish, after the quiet time. */
const IDLE_SWEEP_MS = 200;

/**
 * How long the server keeps an idle connection from Caddy open: longer than
 * Caddy's own `keepalive 60s` (deploy/Caddyfile) and its 2-minute default, so
 * Caddy always closes first.
 */
export const KEEP_ALIVE_MS = 150_000;

/** Applies {@link KEEP_ALIVE_MS} to the HTTP server; the header deadline stays above it, as Node asks. */
export const keepCaddyConnections = (http: Pick<Server, "keepAliveTimeout" | "headersTimeout">): void => {
  http.keepAliveTimeout = KEEP_ALIVE_MS;
  http.headersTimeout = KEEP_ALIVE_MS + 5_000;
};

let stopping = false;

/** Whether the server is stopping (SIGTERM came). */
export const isStopping = (): boolean => stopping;

/** Puts the stopping flag back, for a test. */
export const resetStopping = (): void => {
  stopping = false;
};

/** The health check Caddy asks every second (deploy/Caddyfile `health_uri`), and Docker's. */
export const HEALTH_PATH = "/connection";

/**
 * While the server is stopping, every answer says `Connection: close`, so the
 * connection it came on closes once it is sent, and the health check answers
 * 503, so Caddy stops sending this server requests within a second and holds
 * them for the next one. Mounted first, so it marks every answer, an error's
 * too.
 */
export const closeConnectionsWhileStopping = async (ctx: Context, next: Next): Promise<void> => {
  if (stopping && ctx.path === HEALTH_PATH) {
    ctx.status = 503;
    ctx.body = "stopping";
    ctx.set("Connection", "close");
    return;
  }
  try {
    await next();
  } finally {
    if (stopping && !ctx.headerSent) ctx.set("Connection", "close");
  }
};

const sleep = (ms: number) => new Promise<"timeout">((resolve) => setTimeout(() => resolve("timeout"), ms));

/**
 * Stops the server as above. Resolves once it has called `exit`.
 */
export const shutdownGracefully = async (reason: string, options: ShutdownOptions): Promise<void> => {
  const {
    http,
    stoppers = [],
    closers = [],
    graceMs = SHUTDOWN_GRACE_MS,
    closerMs = CLOSER_MS,
    deadlineMs = SHUTDOWN_DEADLINE_MS,
    quietMs = SHUTDOWN_QUIET_MS,
    exit = process.exit,
  } = options;
  const started = Date.now();
  stopping = true;
  let exited = false;
  const exitOnce = (code: number) => {
    if (exited) return;
    exited = true;
    clearTimeout(deadline);
    exit(code);
  };
  const deadline = setTimeout(() => {
    logger.warn("Shutdown: still running after {ms} ms, exiting now", { event: "shutdown", ms: deadlineMs });
    exitOnce(0);
  }, deadlineMs);
  logger.info("Shutting down ({reason}): answers close their connections, then no new connections", {
    event: "shutdown",
    reason,
  });

  for (const [name, stop] of stoppers) {
    try {
      await Promise.race([Promise.resolve().then(stop), sleep(closerMs)]);
    } catch (err) {
      logger.warn("Shutdown: {name} failed to stop: {err}", { event: "shutdown", name, err: String(err) });
    }
  }

  // The quiet time: still listening and answering, every answer with
  // `Connection: close`, and the health check saying 503. Caddy may be
  // sending a request down any of its kept connections at any moment, and a
  // connection the server cuts loses that request (a 502 for a POST; Bun's
  // close() cuts the idle ones at once). Within a second Caddy's health
  // check sees the 503 and it stops sending here, holding requests for the
  // next server; meanwhile each connection it uses closes after its answer,
  // safely. By the end of the quiet time Caddy keeps no connection here and
  // sends nothing new.
  await sleep(Math.max(0, Math.min(quietMs, graceMs) - (Date.now() - started)));

  const closed = new Promise<"closed">((resolve) => http.close(() => resolve("closed")));
  http.closeIdleConnections();
  // A keep-alive connection becomes idle once its request is answered; close
  // those as they come too.
  const sweep = setInterval(() => http.closeIdleConnections(), IDLE_SWEEP_MS);

  const drained = await Promise.race([closed, sleep(Math.max(0, graceMs - (Date.now() - started)))]);
  clearInterval(sweep);
  if (drained === "timeout") {
    logger.warn("Shutdown: requests still open after {ms} ms were cut off", { event: "shutdown", ms: graceMs });
    http.closeAllConnections();
  }

  // Said before the closers: the last of them closes the log files.
  logger.info("Shutdown: requests done in {ms} ms, closing services", { event: "shutdown", ms: Date.now() - started });
  for (const [name, close] of closers) {
    if (exited) return;
    try {
      const result = await Promise.race([Promise.resolve().then(close), sleep(closerMs)]);
      if (result === "timeout") logger.warn("Shutdown: {name} did not close in time", { event: "shutdown", name });
    } catch (err) {
      logger.warn("Shutdown: {name} failed to close: {err}", { event: "shutdown", name, err: String(err) });
    }
  }

  exitOnce(0);
};

/** Calls {@link shutdownGracefully} on SIGTERM, as Docker stops a container. */
export const stopGracefullyOnSigterm = (options: ShutdownOptions): void => {
  process.once("SIGTERM", () => void shutdownGracefully("SIGTERM", options));
};
