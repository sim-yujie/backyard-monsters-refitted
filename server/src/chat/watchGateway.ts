import { CHAT_SOCKET_LIMITS } from "../config/SpamLimitConfig.js";
import type { SocketData } from "./chatState.js";

type ServerWebSocket<T> = import("bun").ServerWebSocket<T>;

/**
 * Player watch's push (owner 12 Dec 2026, decision 12): the dashboard's live
 * action feed and the game's live yard view of a watched player, on the
 * chat socket port, as the live map does (`liveGateway.ts`).
 *
 * A dashboard page asks the API for a ticket (`POST /admin/watch/ticket`,
 * owner-only; a one-use Redis key living a minute) and opens its own socket:
 *
 * - `watch.auth {ticket}`: the ticket names the owner and the watched player;
 *   answered `watch.ok {u}`, or `watch.fail` and closed.
 * - pushed `watch.event {u, w, e}`: a feed line (`services/watch/watchFeed.ts`);
 *   `watch.stopped {u, w}`: the watch was stopped.
 * - `watch.ping`: keeps the socket inside the server's idle timeout.
 *
 * Every socket server takes every feed line from Redis
 * (`player-watch:feed`, which only carries anything while someone is
 * watched) and sends it to its own sockets watching that player, so a
 * dashboard on any server sees actions handled by any other.
 */

/** Most watch sockets one process holds (a handful of dashboard tabs in practice). */
export const MAX_WATCH_SOCKETS = 50;

export interface WatchSocket {
  readonly ws: ServerWebSocket<SocketData>;
  readonly admin: number;
  readonly userid: number;
}

export interface WatchTicket {
  readonly admin: number;
  readonly userid: number;
}

export interface WatchGatewayDeps {
  /** Takes a ticket (once); null when it is unknown or used. */
  redeem(ticket: string): Promise<WatchTicket | null>;
  warn(message: string): void;
}

let deps: WatchGatewayDeps | null = null;
const byPlayer = new Map<number, Set<WatchSocket>>();
let count = 0;

export const initWatchGateway = (next: WatchGatewayDeps | null): void => {
  deps = next;
};

const bytesOf = (data: string | Buffer): number => (typeof data === "string" ? Buffer.byteLength(data) : data.byteLength);

const sendTo = (ws: ServerWebSocket<SocketData>, message: unknown): void => {
  ws.send(JSON.stringify(message));
};

/**
 * Takes a frame if it is player watch's: a socket signed in as a watch, or a
 * `watch.auth` on a socket not yet signed in to anything. Returns false for
 * anything else (the live map, chat).
 */
export const routeWatch = async (ws: ServerWebSocket<SocketData>, data: string | Buffer): Promise<boolean> => {
  if (ws.data.watch) return true; // `watch.ping` and anything else: the frame itself resets the idle timer.
  if (ws.data.userId !== null || ws.data.live) return false;
  const text = typeof data === "string" ? data : data.toString();
  if (!text.startsWith('{"type":"watch.')) return false;
  if (bytesOf(data) > CHAT_SOCKET_LIMITS.maxUnauthenticatedBytes) {
    ws.close(1009, "Message too large");
    return true;
  }
  await signIn(ws, text);
  return true;
};

const signIn = async (ws: ServerWebSocket<SocketData>, text: string): Promise<void> => {
  let message: { type?: unknown; ticket?: unknown };
  try {
    message = JSON.parse(text);
  } catch {
    return;
  }
  if (message.type !== "watch.auth" || typeof message.ticket !== "string" || !message.ticket || message.ticket.length > 100 || !deps) return;
  let ticket: WatchTicket | null = null;
  try {
    ticket = await deps.redeem(message.ticket);
  } catch (error) {
    deps.warn(`Watch socket sign-in failed: ${error}`);
  }
  if (!ticket || count >= MAX_WATCH_SOCKETS) {
    sendTo(ws, { type: "watch.fail" });
    ws.close(1008, "Sign-in refused");
    return;
  }
  // The socket may have closed while the ticket was checked.
  if (ws.readyState !== undefined && ws.readyState > 1) return;
  const socket: WatchSocket = { ws, admin: ticket.admin, userid: ticket.userid };
  ws.data.watch = socket;
  if (ws.data.loginDeadline) clearTimeout(ws.data.loginDeadline);
  ws.data.loginDeadline = null;
  let set = byPlayer.get(socket.userid);
  if (!set) byPlayer.set(socket.userid, (set = new Set()));
  set.add(socket);
  count++;
  sendTo(ws, { type: "watch.ok", u: socket.userid });
};

/** Forgets a closed socket; false when it was not a watch socket. */
export const closeWatch = (ws: ServerWebSocket<SocketData>): boolean => {
  const socket = ws.data.watch;
  if (!socket) return false;
  const set = byPlayer.get(socket.userid);
  if (set?.delete(socket)) count--;
  if (set && set.size === 0) byPlayer.delete(socket.userid);
  ws.data.watch = undefined;
  return true;
};

/** A feed line from Redis: to this process's sockets watching that player. */
export const fanOutWatch = (payload: string): void => {
  let message: { u?: unknown; w?: unknown; e?: unknown; stopped?: unknown };
  try {
    message = JSON.parse(payload);
  } catch {
    return;
  }
  if (typeof message.u !== "number") return;
  const set = byPlayer.get(message.u);
  if (!set) return;
  const frame = JSON.stringify(
    message.stopped === true
      ? { type: "watch.stopped", u: message.u, w: message.w }
      : { type: "watch.event", u: message.u, w: message.w, e: message.e },
  );
  for (const socket of set) socket.ws.send(frame);
};

/** Sockets held, for tests. */
export const watchSocketCount = (): number => count;
