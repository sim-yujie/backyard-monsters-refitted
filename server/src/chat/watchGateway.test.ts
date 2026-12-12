import { afterEach, describe, expect, test } from "bun:test";

import type { SocketData } from "./chatState.js";
import { closeWatch, fanOutWatch, initWatchGateway, routeWatch, watchSocketCount } from "./watchGateway.js";

type ServerWebSocket<T> = import("bun").ServerWebSocket<T>;

/**
 * Player watch's socket: a ticket signs a socket in to one player's feed,
 * feed lines reach only the sockets watching that player, a bad ticket is
 * refused and closed, and the frames of chat and the live map are left alone.
 */

const fakeSocket = (data: Partial<SocketData> = {}) => {
  const sent: unknown[] = [];
  let closed: [number, string] | null = null;
  const ws = {
    data: { userId: null, displayName: "", lastMsgAt: 0, ...data } as SocketData,
    readyState: 1,
    send: (text: string) => void sent.push(JSON.parse(text)),
    close: (code: number, reason: string) => void (closed = [code, reason]),
  } as unknown as ServerWebSocket<SocketData>;
  return { ws, sent, closed: () => closed };
};

const tickets: Record<string, { admin: number; userid: number }> = {
  "ticket-for-7": { admin: 1, userid: 7 },
  "ticket-for-8": { admin: 1, userid: 8 },
};

initWatchGateway({
  redeem: async (ticket) => {
    const found = tickets[ticket] ?? null;
    delete tickets[ticket];
    return found;
  },
  warn: () => undefined,
});

const open: ServerWebSocket<SocketData>[] = [];
afterEach(() => {
  for (const ws of open.splice(0)) closeWatch(ws);
});

const signIn = async (ticket: string) => {
  const socket = fakeSocket();
  open.push(socket.ws);
  expect(await routeWatch(socket.ws, JSON.stringify({ type: "watch.auth", ticket }))).toBe(true);
  return socket;
};

describe("player watch's socket", () => {
  test("a ticket signs in to one player's feed", async () => {
    const a = await signIn("ticket-for-7");
    const b = await signIn("ticket-for-8");
    expect(a.sent).toEqual([{ type: "watch.ok", u: 7 }]);
    expect(b.sent).toEqual([{ type: "watch.ok", u: 8 }]);
    expect(watchSocketCount()).toBe(2);

    fanOutWatch(JSON.stringify({ u: 7, w: 3, e: { at: 1, kind: "action", route: "POST /x" } }));
    fanOutWatch(JSON.stringify({ u: 7, w: 3, stopped: true }));
    fanOutWatch("not json");
    expect(a.sent.slice(1)).toEqual([
      { type: "watch.event", u: 7, w: 3, e: { at: 1, kind: "action", route: "POST /x" } },
      { type: "watch.stopped", u: 7, w: 3 },
    ]);
    expect(b.sent.length).toBe(1);

    // A ping on a signed-in socket is taken (and does nothing).
    expect(await routeWatch(a.ws, '{"type":"watch.ping"}')).toBe(true);
    expect(closeWatch(a.ws)).toBe(true);
    expect(closeWatch(a.ws)).toBe(false);
    fanOutWatch(JSON.stringify({ u: 7, w: 3, e: {} }));
    expect(a.sent.length).toBe(3);
  });

  test("a used or unknown ticket is refused and the socket closed", async () => {
    const socket = await signIn("ticket-for-7");
    expect(socket.sent).toEqual([{ type: "watch.fail" }]);
    expect(socket.closed()?.[0]).toBe(1008);
    expect(watchSocketCount()).toBe(0);
  });

  test("leaves chat's and the live map's frames alone", async () => {
    const chat = fakeSocket({ userId: 5 });
    expect(await routeWatch(chat.ws, JSON.stringify({ type: "watch.auth", ticket: "x" }))).toBe(false);
    const fresh = fakeSocket();
    expect(await routeWatch(fresh.ws, JSON.stringify({ type: "live.auth", token: "x" }))).toBe(false);
    expect(await routeWatch(fresh.ws, JSON.stringify({ type: "auth", token: "x" }))).toBe(false);
    expect(fresh.sent).toEqual([]);
  });
});
