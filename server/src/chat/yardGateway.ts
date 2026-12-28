import { CHAT_SOCKET_LIMITS } from "../config/SpamLimitConfig.js";
import type { SeenBuilding, VisitorYard, YardMarks } from "../services/yard/live/visitorYard.js";
import { changesSince, markOf, marksOf } from "../services/yard/live/visitorYard.js";
import type { YardTicket } from "../services/yard/live/yardTicket.js";
import type { SocketData } from "./chatState.js";

type ServerWebSocket<T> = import("bun").ServerWebSocket<T>;

/**
 * The live yard of a visit (`docs/design/yard-clock.md` §9): someone looking
 * at another player's yard sees a building finish at the second it does, and
 * what its owner builds, without loading it again. On the chat socket's port,
 * as the live map and player watch are.
 *
 * - `yard.auth {ticket}`: the visit's one-use ticket (`yardTicket.ts`);
 *   answered `yard.ok`, or `yard.fail` and closed.
 * - pushed `yard.change {c, all?}`: buildings as the visitor may see them
 *   (`visitorYard.ts`), each with its health; with `all`, they are the whole
 *   yard. Never a time, not even that one is coming.
 * - `yard.ping`: keeps the socket inside the server's idle timeout.
 *
 * **Nothing polls.** A watched yard has one timer, set to the next second it
 * looks different by itself, and is read again then or when a server says it
 * was written, at most once a second. A yard nobody watches costs nothing.
 */

/** Most visits one process holds, and most one player does (their open tabs). */
export const MAX_YARD_SOCKETS = 4_000;
export const MAX_YARD_SOCKETS_EACH = 4;
/** A yard is read at most this often, however often it is written. */
const READ_EVERY_MS = 1_000;
/** After a read that failed. */
const AFTER_FAILURE_MS = 30_000;
/** `setTimeout` holds 24 days; a longer wait looks again after one. */
const LONGEST_WAIT_MS = 24 * 60 * 60 * 1_000;

export interface YardSocket {
  readonly ws: ServerWebSocket<SocketData>;
  readonly viewer: number;
  readonly yard: number;
}

export interface YardGatewayDeps {
  redeem(ticket: string): Promise<YardTicket | null>;
  /** The yard as a visitor sees it now, and the next second that changes by itself; null when it is gone. */
  read(yard: number): Promise<{ yard: VisitorYard; next: number | null } | null>;
  warn(message: string): void;
}

interface Watched {
  readonly id: number;
  readonly sockets: Set<YardSocket>;
  /** Visitors signed in and waiting for the read that levels them ({@link join}). */
  joining: number;
  /** What its visitors have, once it has been read. */
  marks: YardMarks | null;
  timer: ReturnType<typeof setTimeout> | null;
  readAt: number;
  reading: Promise<void> | null;
  /** Written while it was being read: read once more. */
  again: boolean;
}

let deps: YardGatewayDeps | null = null;
const watched = new Map<number, Watched>();
const held = new Map<number, number>();
let count = 0;

export const initYardGateway = (next: YardGatewayDeps | null): void => {
  deps = next;
};

const sendTo = (ws: ServerWebSocket<SocketData>, message: unknown): void => void ws.send(JSON.stringify(message));

/** Takes a frame if it is the live yard's; false for anything else. */
export const routeYard = async (ws: ServerWebSocket<SocketData>, data: string | Buffer): Promise<boolean> => {
  if (ws.data.yard) return true; // A ping, or nothing this knows: the frame itself resets the idle timer.
  if (ws.data.userId !== null || ws.data.live || ws.data.watch) return false;
  const text = typeof data === "string" ? data : data.toString();
  if (!text.startsWith('{"type":"yard.')) return false;
  if (Buffer.byteLength(text) > CHAT_SOCKET_LIMITS.maxUnauthenticatedBytes) ws.close(1009, "Message too large");
  else await signIn(ws, text);
  return true;
};

const signIn = async (ws: ServerWebSocket<SocketData>, text: string): Promise<void> => {
  let ticket: YardTicket | null = null;
  try {
    const message = JSON.parse(text) as { type?: unknown; ticket?: unknown };
    if (message.type === "yard.auth" && typeof message.ticket === "string") ticket = (await deps?.redeem(message.ticket)) ?? null;
  } catch (err) {
    deps?.warn(`Live yard sign-in failed: ${err}`);
  }
  // The socket may have closed, or signed in with another frame, while the ticket was checked.
  if (ws.data.yard || (ws.readyState !== undefined && ws.readyState > 1)) return;
  if (!ticket || count >= MAX_YARD_SOCKETS || (held.get(ticket.viewer) ?? 0) >= MAX_YARD_SOCKETS_EACH) {
    sendTo(ws, { type: "yard.fail" });
    ws.close(1008, "Sign-in refused");
    return;
  }
  const socket: YardSocket = { ws, viewer: ticket.viewer, yard: ticket.yard };
  ws.data.yard = socket;
  if (ws.data.loginDeadline) clearTimeout(ws.data.loginDeadline);
  ws.data.loginDeadline = null;
  count++;
  held.set(socket.viewer, (held.get(socket.viewer) ?? 0) + 1);
  let one = watched.get(socket.yard);
  if (!one) watched.set(socket.yard, (one = { id: socket.yard, sockets: new Set(), joining: 0, marks: null, timer: null, readAt: 0, reading: null, again: false }));
  sendTo(ws, { type: "yard.ok" });
  await join(one, socket, ticket.mark);
};

/** Brings a new visitor level with the yard's others: nothing to send, unless it changed since their load. */
const join = async (one: Watched, socket: YardSocket, mark: string): Promise<void> => {
  // Read before it is among the others, so that nothing sent to them is missed or sent on top of an older yard.
  one.joining++;
  const now = await readNow(one);
  one.joining--;
  if (socket.ws.data.yard !== socket) return drop(one);
  one.sockets.add(socket);
  if (!now) return;
  if (markOf(one.marks!) !== mark) sendTo(socket.ws, { type: "yard.change", all: true, c: changesSince(new Map(), now, one.marks!) });
};

/** Reads the yard, tells its visitors what changed, sets the timer; the yard as read, or null. */
const readNow = async (one: Watched): Promise<VisitorYard | null> => {
  while (one.reading) await one.reading;
  let seen: VisitorYard | null = null;
  const reading = (async () => {
    one.again = false;
    one.readAt = Date.now();
    const found = await deps?.read(one.id);
    if (!found) return;
    seen = found.yard;
    const marks = marksOf(found.yard);
    const changes: SeenBuilding[] = one.marks ? changesSince(one.marks, found.yard, marks) : [];
    one.marks = marks;
    if (changes.length > 0) {
      const frame = JSON.stringify({ type: "yard.change", c: changes });
      for (const socket of one.sockets) socket.ws.send(frame);
    }
    // A moment past the second, so that the read finds it begun.
    if (found.next !== null) wake(one, found.next * 1_000 - Date.now() + 50);
  })()
    .catch((err) => {
      deps?.warn(`Live yard ${one.id} could not be read: ${err}`);
      wake(one, AFTER_FAILURE_MS);
    })
    .finally(() => {
      one.reading = null;
      if (one.again) wake(one, 0);
      // Whoever was watching left while it was read.
      drop(one);
    });
  one.reading = reading;
  await reading;
  return seen;
};

/** Reads the yard again in `ms`, at the soonest the limit allows. */
const wake = (one: Watched, ms: number): void => {
  if (one.timer) clearTimeout(one.timer);
  const soonest = one.readAt + READ_EVERY_MS - Date.now();
  one.timer = setTimeout(
    () => {
      one.timer = null;
      if (one.sockets.size > 0) void readNow(one);
    },
    Math.min(Math.max(ms, soonest, 0), LONGEST_WAIT_MS)
  );
};

/** Forgets a yard nobody watches. */
const drop = (one: Watched): void => {
  if (one.sockets.size > 0 || one.joining > 0 || one.reading) return;
  if (one.timer) clearTimeout(one.timer);
  one.timer = null;
  if (watched.get(one.id) === one) watched.delete(one.id);
};

/** Forgets a closed socket; false when it was not a visit's. */
export const closeYard = (ws: ServerWebSocket<SocketData>): boolean => {
  const socket = ws.data.yard;
  if (!socket) return false;
  ws.data.yard = undefined;
  count--;
  const left = (held.get(socket.viewer) ?? 1) - 1;
  if (left > 0) held.set(socket.viewer, left);
  else held.delete(socket.viewer);
  const one = watched.get(socket.yard);
  one?.sockets.delete(socket);
  if (one) drop(one);
  return true;
};

/** The yards a server wrote (`yardWrites.ts`): the watched ones are read again. */
export const yardsWritten = (payload: string): void => {
  let ids: unknown;
  try {
    ids = JSON.parse(payload);
  } catch {
    return;
  }
  if (!Array.isArray(ids)) return;
  for (const id of ids) {
    const one = watched.get(id as number);
    if (!one) continue;
    if (one.reading) one.again = true;
    else wake(one, 0);
  }
};

/** Visits and watched yards held, for tests and the log. */
export const yardGatewaySize = (): { sockets: number; yards: number } => ({ sockets: count, yards: watched.size });
