// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { WatchLink, type WatchFeedEvent, type WatchLinkSocket, type WatchLinkState } from "./watchSocket";

/**
 * Player watch's socket: signs in with its ticket, hands on each pushed
 * line, keeps itself alive with a ping, closes for good when the watch stops,
 * tries again (with a fresh ticket) after a drop, and gives up when the
 * server says the watch is not running or the socket is off.
 */

class FakeSocket implements WatchLinkSocket {
  sent: string[] = [];
  closed = false;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: ((event: { code: number }) => void) | null = null;
  constructor(readonly url: string) {}
  send(data: string): void {
    this.sent.push(data);
  }
  close(): void {
    this.closed = true;
  }
  push(message: unknown): void {
    this.onmessage?.({ data: JSON.stringify(message) });
  }
}

const event: WatchFeedEvent = { at: 1, kind: "action", route: "POST /x", detail: "yard build", device: "pc", dev: "d", net: "n", input: "m0" };

describe("player watch's socket", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const linkWith = (ticket: () => Promise<{ server: string; ticket: string }>) => {
    const sockets: FakeSocket[] = [];
    const events: WatchFeedEvent[] = [];
    const states: WatchLinkState[] = [];
    const link = new WatchLink({
      userid: 7,
      ticket,
      onEvent: (e) => events.push(e),
      onState: (s) => states.push(s),
      socket: (url) => {
        const socket = new FakeSocket(url);
        sockets.push(socket);
        return socket;
      },
      secure: true,
    });
    return { link, sockets, events, states };
  };

  it("signs in, hands on lines, pings, and closes when the watch stops", async () => {
    let n = 0;
    const t = linkWith(async () => ({ server: "api.example.com/chat", ticket: `ticket-${++n}` }));
    t.link.start();
    await vi.advanceTimersByTimeAsync(0);
    const socket = t.sockets[0]!;
    expect(socket.url).toBe("wss://api.example.com/chat");
    socket.onopen?.();
    expect(JSON.parse(socket.sent[0]!)).toEqual({ type: "watch.auth", ticket: "ticket-1" });
    socket.push({ type: "watch.ok", u: 7 });
    expect(t.states.at(-1)).toBe("live");
    socket.push({ type: "watch.event", u: 7, w: 1, e: event });
    expect(t.events).toEqual([event]);
    await vi.advanceTimersByTimeAsync(45_000);
    expect(socket.sent).toContain('{"type":"watch.ping"}');
    socket.push({ type: "watch.stopped", u: 7, w: 1 });
    expect(socket.closed).toBe(true);
    expect(t.states.at(-1)).toBe("stopped");
  });

  it("tries again with a fresh ticket after a drop", async () => {
    let n = 0;
    const t = linkWith(async () => ({ server: "localhost:3552", ticket: `ticket-${++n}` }));
    t.link.start();
    await vi.advanceTimersByTimeAsync(0);
    t.sockets[0]!.onclose?.({ code: 1006 });
    expect(t.states.at(-1)).toBe("retrying");
    await vi.advanceTimersByTimeAsync(2_000);
    expect(t.sockets.length).toBe(2);
    t.sockets[1]!.onopen?.();
    expect(JSON.parse(t.sockets[1]!.sent[0]!).ticket).toBe("ticket-2");
    t.link.stop();
    expect(t.sockets[1]!.closed).toBe(true);
  });

  it("gives up when the watch is not running or the socket is off", async () => {
    const refusal = (reason: string) => Object.assign(new Error("no"), { details: { data: { reason } } });
    const stopped = linkWith(async () => Promise.reject(refusal("notWatched")));
    stopped.link.start();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(stopped.states).toEqual(["connecting", "stopped"]);
    const off = linkWith(async () => Promise.reject(refusal("noSocket")));
    off.link.start();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(off.states).toEqual(["connecting", "off"]);
    expect(off.sockets).toEqual([]);
  });
});
