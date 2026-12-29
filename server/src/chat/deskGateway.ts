import { CHAT_SOCKET_LIMITS } from "../config/SpamLimitConfig.js";
import type { DeskTicket } from "../services/desk/deskTicket.js";
import type { SocketData } from "./chatState.js";

type ServerWebSocket<T> = import("bun").ServerWebSocket<T>;

/**
 * The new dashboard's live line (29 Dec 2026, docs/design/new-dashboard.md),
 * on the chat socket port as player watch is (`watchGateway.ts`):
 *
 * - `desk.auth {ticket}`: the ticket from the owner-only
 *   `POST /admin/live/ticket`. Answered `desk.ok` once the database's notices
 *   are heard here, so nothing after it is missed; or `desk.fail` and closed.
 * - pushed `desk.changed {t}`: the parts to read again. Words only (`reports`,
 *   `chat`...), never an id or anything about a player; `player` means the
 *   player whose page this socket said it has open.
 * - `desk.look {player}`: that page is open (0: none).
 * - `desk.ping`, answered `desk.pong`: keeps the line inside the server's idle
 *   timeout and lets the page notice a dead one.
 * - `desk.out` and closed: the owner signed out, or signed in elsewhere.
 *   Asked of Redis with every push and ping, so nothing is pushed to a
 *   session that ended.
 *
 * Every chat server hears the database itself (`utils/pgNotices.ts`), but only
 * while it holds a dashboard's socket: with none open there is no connection
 * and no cost. When it stops hearing the database it closes its lines, so the
 * page says it is not live, comes back and reads everything again.
 */

/** Most lines one process holds: a handful of tabs in practice. */
export const MAX_DESK_SOCKETS = 30;
/** Changes this close together are one push. */
const GATHER_MS = 120;

export const DESK_TOPICS = [
  "reports",
  "tickets",
  "suggestions",
  "chat",
  "photos",
  "moderation",
  "shiny",
  "repairs",
  // The pages under More (`20270215_AddMoreNotices`).
  "announcements",
  "events",
  "settings",
  "service",
  "words",
  "moderators",
  "watches",
  "scans",
  "bans",
  "alliances",
] as const;
export type DeskTopic = (typeof DESK_TOPICS)[number];

export interface DeskSocket {
  readonly ws: ServerWebSocket<SocketData>;
  readonly ticket: DeskTicket;
  /** The player whose page is open there; 0 for none. */
  looking: number;
  /** `desk.ok` was sent. */
  live: boolean;
}

export interface DeskNotices {
  readonly listening: () => boolean;
  stop(): Promise<void>;
}

export interface DeskGatewayDeps {
  /** Takes a ticket (once); null when it is unknown or used. */
  redeem(ticket: string): Promise<DeskTicket | null>;
  /** Still the owner, and still signed in with that session. */
  allowed(ticket: DeskTicket): Promise<boolean>;
  /** Starts hearing the database. */
  listen(on: { notice: (topic: string) => void; listening: () => void; lost: () => void }): DeskNotices;
  /** Tells the game servers which player's page is open. */
  looking(userid: number): void;
  warn(message: string): void;
}

let deps: DeskGatewayDeps | null = null;
let notices: DeskNotices | null = null;
const sockets = new Set<DeskSocket>();
const gathered = new Set<string>();
let timer: ReturnType<typeof setTimeout> | null = null;

export const initDeskGateway = (next: DeskGatewayDeps | null): void => {
  deps = next;
};

const sendTo = (ws: ServerWebSocket<SocketData>, message: unknown): void => {
  ws.send(JSON.stringify(message));
};

const welcome = (socket: DeskSocket): void => {
  if (socket.live) return;
  socket.live = true;
  sendTo(socket.ws, { type: "desk.ok" });
};

const startListening = (use: DeskGatewayDeps): void => {
  notices ??= use.listen({
    notice: (topic) => {
      if ((DESK_TOPICS as readonly string[]).includes(topic)) gather(topic);
    },
    listening: () => {
      for (const socket of sockets) welcome(socket);
    },
    // Whatever changes now is not heard: the pages come back and read it all.
    lost: () => {
      for (const socket of [...sockets]) if (socket.live) socket.ws.close(1012, "Not live");
    },
  });
};

/** Whether this line may still be used; closes it when not. An error of ours closes nothing but pushes nothing. */
const stillAllowed = async (socket: DeskSocket): Promise<boolean> => {
  if (!deps) return false;
  try {
    if (await deps.allowed(socket.ticket)) return true;
  } catch (error) {
    deps.warn(`Dashboard line not checked: ${error}`);
    socket.ws.close(1011, "Not checked");
    return false;
  }
  sendTo(socket.ws, { type: "desk.out" });
  socket.ws.close(1008, "Signed out");
  return false;
};

const push = async (socket: DeskSocket, topics: readonly string[]): Promise<void> => {
  if (socket.live && (await stillAllowed(socket)) && sockets.has(socket)) sendTo(socket.ws, { type: "desk.changed", t: topics });
};

const gather = (topic: string): void => {
  gathered.add(topic);
  timer ??= setTimeout(() => {
    timer = null;
    const topics = [...gathered];
    gathered.clear();
    for (const socket of sockets) void push(socket, topics);
  }, GATHER_MS);
};

/** The player whose page is open did something, or their yard was attacked (`services/desk/deskLook.ts`). */
export const fanOutLooked = (payload: string): void => {
  const userid = Number(payload);
  if (!userid) return;
  for (const socket of sockets) if (socket.looking === userid) void push(socket, ["player"]);
};

/** Takes a frame if it is the dashboard's: a socket signed in as one, or a `desk.auth` on a socket not signed in to anything. */
export const routeDesk = async (ws: ServerWebSocket<SocketData>, data: string | Buffer): Promise<boolean> => {
  const socket = ws.data.desk;
  if (!socket && (ws.data.userId !== null || ws.data.live || ws.data.watch || ws.data.yard)) return false;
  const text = typeof data === "string" ? data : data.toString();
  if (!socket && !text.startsWith('{"type":"desk.')) return false;
  if (Buffer.byteLength(text) > CHAT_SOCKET_LIMITS.maxUnauthenticatedBytes) {
    ws.close(1009, "Message too large");
    return true;
  }
  let message: Record<string, unknown>;
  try {
    message = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return true;
  }
  if (!socket) await signIn(ws, message);
  else if (message.type === "desk.look") look(socket, message.player);
  else if (message.type === "desk.ping" && (await stillAllowed(socket))) {
    sendTo(ws, { type: "desk.pong" });
    if (socket.looking) deps?.looking(socket.looking);
  }
  return true;
};

const look = (socket: DeskSocket, player: unknown): void => {
  if (typeof player !== "number" || !Number.isSafeInteger(player) || player < 0) return;
  socket.looking = player;
  if (player) deps?.looking(player);
};

const signIn = async (ws: ServerWebSocket<SocketData>, message: Record<string, unknown>): Promise<void> => {
  const use = deps;
  if (message.type !== "desk.auth" || typeof message.ticket !== "string" || !use) return;
  let ticket: DeskTicket | null = null;
  try {
    ticket = await use.redeem(message.ticket);
    if (ticket && !(await use.allowed(ticket))) ticket = null;
  } catch (error) {
    ticket = null;
    use.warn(`Dashboard line sign-in failed: ${error}`);
  }
  if (!ticket || sockets.size >= MAX_DESK_SOCKETS) {
    sendTo(ws, { type: "desk.fail" });
    ws.close(1008, "Sign-in refused");
    return;
  }
  // The socket may have closed, or sent the same again, while the ticket was checked.
  if ((ws.readyState !== undefined && ws.readyState > 1) || ws.data.desk) return;
  const socket: DeskSocket = { ws, ticket, looking: 0, live: false };
  ws.data.desk = socket;
  if (ws.data.loginDeadline) clearTimeout(ws.data.loginDeadline);
  ws.data.loginDeadline = null;
  sockets.add(socket);
  startListening(use);
  if (notices?.listening()) welcome(socket);
};

/** Forgets a closed socket; false when it was not the dashboard's. The last one stops hearing the database. */
export const closeDesk = (ws: ServerWebSocket<SocketData>): boolean => {
  const socket = ws.data.desk;
  if (!socket) return false;
  sockets.delete(socket);
  ws.data.desk = undefined;
  if (sockets.size === 0) stopDeskNotices();
  return true;
};

/** Stops hearing the database (the last line closed, or the server stops). */
export const stopDeskNotices = (): void => {
  const current = notices;
  notices = null;
  if (timer) clearTimeout(timer);
  timer = null;
  gathered.clear();
  current?.stop().catch(() => undefined);
};

/** Lines held, for tests. */
export const deskSocketCount = (): number => sockets.size;
