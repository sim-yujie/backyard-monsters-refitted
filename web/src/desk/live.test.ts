// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WatchLinkSocket } from "@/api/watchSocket";
import { ApiError } from "@/api/http";
import { LiveLine, PONG_WAIT_MS, type LiveState, type Topic } from "./live";

/** The live line: says what changed, tries again by itself, and stops when the sign-in ends. */

class FakeSocket implements WatchLinkSocket {
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  readonly sent: Record<string, unknown>[] = [];
  closed = false;
  constructor(readonly url: string) {}
  send(data: string): void {
    this.sent.push(JSON.parse(data) as Record<string, unknown>);
  }
  close(): void {
    this.closed = true;
  }
  say(message: object): void {
    this.onmessage?.({ data: JSON.stringify(message) });
  }
}

let sockets: FakeSocket[] = [];
let states: LiveState[] = [];
let heard: Topic[][] = [];
let tickets = 0;
let refuse: unknown = null;
let line: LiveLine;

beforeEach(() => {
  vi.useFakeTimers();
  sockets = [];
  states = [];
  heard = [];
  tickets = 0;
  refuse = null;
  line = new LiveLine({
    ticket: async () => {
      if (refuse) throw refuse;
      return { ticket: `once-${++tickets}`, server: "localhost:3101" };
    },
    onChange: (topics) => heard.push([...topics]),
    onState: (state) => states.push(state),
    socket: (url) => {
      const socket = new FakeSocket(url);
      sockets.push(socket);
      return socket;
    },
    secure: false,
  });
});

afterEach(() => {
  line.stop();
  vi.useRealTimers();
});

const up = async (): Promise<FakeSocket> => {
  await vi.advanceTimersByTimeAsync(0);
  const socket = sockets.at(-1)!;
  socket.onopen?.();
  socket.say({ type: "desk.ok" });
  return socket;
};

describe("LiveLine", () => {
  it("gives its one-use ticket in the first message, never in the address", async () => {
    line.start();
    const socket = await up();
    expect(socket.sent[0]).toEqual({ type: "desk.auth", ticket: "once-1" });
    expect(socket.url).not.toContain("once-1");
    expect(states).toEqual(["live"]);
  });

  it("passes on the topics it knows and nothing else", async () => {
    line.start();
    const socket = await up();
    socket.say({ type: "desk.changed", t: ["reports", "nonsense", "tickets"] });
    socket.say({ type: "desk.changed", t: ["nonsense"] });
    socket.onmessage?.({ data: "not json" });
    expect(heard).toEqual([["reports", "tickets"]]);
  });

  it("comes back by itself with a new ticket, waits longer each time, and tells the server the open player again", async () => {
    line.start();
    line.look(42);
    const first = await up();
    expect(first.sent).toContainEqual({ type: "desk.look", player: 42 });
    first.onclose?.();
    expect(states).toEqual(["live", "lost"]);
    refuse = new TypeError("Failed to fetch");
    await vi.advanceTimersByTimeAsync(2_000);
    refuse = null;
    await vi.advanceTimersByTimeAsync(3_900);
    expect(sockets).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(200);
    const second = await up();
    expect(second.sent[0]).toEqual({ type: "desk.auth", ticket: "once-2" });
    expect(second.sent).toContainEqual({ type: "desk.look", player: 42 });
    expect(states).toEqual(["live", "lost", "live"]);
  });

  it("takes a line that no longer answers for lost", async () => {
    line.start();
    const socket = await up();
    line.check();
    expect(socket.sent.at(-1)).toEqual({ type: "desk.ping" });
    await vi.advanceTimersByTimeAsync(PONG_WAIT_MS);
    expect(states).toEqual(["live", "lost"]);
    expect(socket.closed).toBe(true);
  });

  it("stops asking when the sign-in ended, and when this server has no line", async () => {
    refuse = new ApiError("Not Found", { status: 404 });
    line.start();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(states).toEqual(["out"]);
    expect(tickets).toBe(0);
  });

  it("asks for a new ticket when the server says the sign-in is over", async () => {
    line.start();
    const socket = await up();
    refuse = new ApiError("Not Found", { status: 404 });
    socket.say({ type: "desk.out" });
    await vi.advanceTimersByTimeAsync(2_000);
    expect(states).toEqual(["live", "lost", "out"]);
    expect(socket.closed).toBe(true);
  });
});
