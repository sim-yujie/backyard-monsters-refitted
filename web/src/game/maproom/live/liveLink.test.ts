import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SightPush } from "../Sight";
import { CHECK_MS, FIRST_RETRY_MS, LiveLink, MAX_RETRY_MS, PING_MS, WATCH_DEBOUNCE_MS, type LiveSocketLike } from "./liveLink";

/** The live map's connection (beta 9): sign-in, watch, version check, quiet reconnects. */

class FakeSocket implements LiveSocketLike {
  readyState = 0;
  sent: Record<string, unknown>[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  close() {
    this.readyState = 3;
    this.onclose?.();
  }
  opened() {
    this.readyState = 1;
    this.onopen?.();
  }
  hear(message: unknown) {
    this.onmessage?.({ data: JSON.stringify(message) });
  }
  drop() {
    this.readyState = 3;
    this.onclose?.();
  }
}

let sockets: FakeSocket[];
let watch: number[];
let versions: { pairs: [number, number][]; all: boolean }[];
let sights: SightPush[];
let sightVersions: string[];
let status: boolean[];

const make = (token: string | null = "tok") =>
  new LiveLink({
    url: "ws://x",
    token: () => token,
    watchList: () => watch,
    onVersions: (pairs, all) => versions.push({ pairs, all }),
    onSight: (push) => sights.push(push),
    onSightVersion: (sv) => sightVersions.push(sv),
    onStatus: (up) => status.push(up),
    socket: () => {
      const socket = new FakeSocket();
      sockets.push(socket);
      return socket;
    },
    timers: { setTimeout, clearTimeout, setInterval, clearInterval },
  });

beforeEach(() => {
  vi.useFakeTimers();
  sockets = [];
  watch = [1, 2];
  versions = [];
  sights = [];
  sightVersions = [];
  status = [];
});
afterEach(() => vi.useRealTimers());

const signIn = (link: LiveLink) => {
  link.start();
  const socket = sockets.at(-1)!;
  socket.opened();
  socket.hear({ type: "live.ok" });
  return socket;
};

describe("LiveLink", () => {
  it("a map opened again goes on from where its last link had got to", () => {
    vi.setSystemTime(1_000_000);
    const first = make();
    const socket = signIn(first);
    socket.hear({ type: "live.cells", id: "77-1", z: [[1, 2]], c: [] });
    expect(first.place).toEqual({ id: null, heardAt: 1_000_000 });
    vi.setSystemTime(1_005_000);
    first.stop();
    expect(first.place).toEqual({ id: null, heardAt: 1_005_000 });

    vi.setSystemTime(1_065_000);
    const next = new LiveLink({
      url: "ws://x",
      token: () => "tok",
      watchList: () => watch,
      onVersions: () => undefined,
      onSight: () => undefined,
      from: { id: "77-1", heardAt: 1_005_000 },
      socket: () => {
        const made = new FakeSocket();
        sockets.push(made);
        return made;
      },
      timers: { setTimeout, clearTimeout, setInterval, clearInterval },
    });
    const again = signIn(next);
    expect(again.sent[1]).toEqual({ type: "live.watch", z: [1, 2], since: "77-1", own: 1, away: 60_000 });
    again.hear({ type: "live.own", c: [], all: 1 });
    next.check();
    expect(again.sent[2]).toEqual({ type: "live.watch", z: [1, 2], since: "77-1" });
  });

  it("after a break it says how long it was away; a check while up does not", () => {
    vi.setSystemTime(1_000_000);
    const link = make();
    const socket = signIn(link);
    expect(socket.sent[1]).toEqual({ type: "live.watch", z: [1, 2] });
    link.check();
    expect(socket.sent[2]).toEqual({ type: "live.watch", z: [1, 2] });
    socket.drop();
    vi.advanceTimersByTime(FIRST_RETRY_MS);
    const back = sockets.at(-1)!;
    back.opened();
    back.hear({ type: "live.ok" });
    expect(back.sent[1]).toEqual({ type: "live.watch", z: [1, 2], away: FIRST_RETRY_MS });
  });

  it("signs in with the game token and watches at once", () => {
    const link = make();
    const socket = signIn(link);
    expect(socket.sent[0]).toEqual({ type: "live.auth", token: "tok" });
    expect(socket.sent[1]).toEqual({ type: "live.watch", z: [1, 2] });
    expect(link.up).toBe(true);
    expect(status).toEqual([true]);
  });

  it("passes on pushes and watch answers, and sight nudges", () => {
    const socket = signIn(make());
    socket.hear({ type: "live.zones", z: [[1, 4]] });
    socket.hear({ type: "live.zones", all: 1, z: [[1, 4], [2, 0], ["x", 1]] });
    const push = { from: "a.0.b", sv: "a.0.c", own: { w: 1, d: "" }, ally: { d: "AQE=" } };
    socket.hear({ type: "live.sight", ...push });
    // An older server's nudge, and a frame that is not one: a version no sight has, so the map asks.
    socket.hear({ type: "live.sight", att: 5 });
    socket.hear({ type: "live.zones", all: 1, sv: "a.0.d", z: [] });
    expect(versions).toEqual([
      { pairs: [[1, 4]], all: false },
      { pairs: [[1, 4], [2, 0]], all: true },
      { pairs: [], all: true },
    ]);
    expect(sights).toEqual([push, { sv: "" }]);
    expect(sightVersions).toEqual(["a.0.d"]);
  });

  it("a pan sends one watch once it settles, and none when the list did not change", () => {
    const link = make();
    const socket = signIn(link);
    socket.sent.length = 0;
    link.viewChanged();
    vi.advanceTimersByTime(WATCH_DEBOUNCE_MS);
    expect(socket.sent).toEqual([]);
    watch = [3];
    link.viewChanged();
    vi.advanceTimersByTime(WATCH_DEBOUNCE_MS / 2);
    link.viewChanged();
    vi.advanceTimersByTime(WATCH_DEBOUNCE_MS);
    expect(socket.sent).toEqual([{ type: "live.watch", z: [3] }]);
  });

  it("checks versions every 5 minutes and pings inside the idle timeout", () => {
    const socket = signIn(make());
    socket.sent.length = 0;
    vi.advanceTimersByTime(CHECK_MS);
    expect(socket.sent.filter((m) => m.type === "live.watch")).toHaveLength(1);
    expect(socket.sent.filter((m) => m.type === "live.ping").length).toBe(Math.floor(CHECK_MS / PING_MS));
  });

  it("reconnects quietly with growing waits, and watches again (the catch-up) once back", () => {
    const link = make();
    signIn(link);
    sockets.at(-1)!.drop();
    expect(link.up).toBe(false);
    expect(status).toEqual([true, false]);
    vi.advanceTimersByTime(FIRST_RETRY_MS);
    expect(sockets).toHaveLength(2);
    sockets.at(-1)!.drop();
    vi.advanceTimersByTime(FIRST_RETRY_MS);
    expect(sockets).toHaveLength(2);
    vi.advanceTimersByTime(FIRST_RETRY_MS);
    expect(sockets).toHaveLength(3);
    for (let i = 0; i < 10; i++) {
      sockets.at(-1)!.drop();
      vi.advanceTimersByTime(MAX_RETRY_MS);
    }
    const back = sockets.at(-1)!;
    back.opened();
    back.hear({ type: "live.ok" });
    expect(back.sent.at(-1)).toEqual({ type: "live.watch", z: [1, 2], away: expect.any(Number) });
    expect(link.up).toBe(true);
  });

  it("a check while down reconnects at once; stop ends everything", () => {
    const link = make();
    signIn(link);
    sockets.at(-1)!.drop();
    link.check();
    expect(sockets).toHaveLength(2);
    link.stop();
    vi.advanceTimersByTime(MAX_RETRY_MS * 4);
    expect(sockets).toHaveLength(2);
  });

  it("no token: the socket closes and tries again later", () => {
    const link = make(null);
    link.start();
    sockets[0]!.opened();
    expect(sockets[0]!.sent).toEqual([]);
    vi.advanceTimersByTime(FIRST_RETRY_MS);
    expect(sockets).toHaveLength(2);
    link.stop();
  });
});

describe("LiveLink cells and catch-up (stage 2)", () => {
  const withCells = (take: () => boolean) => {
    const frames: unknown[] = [];
    const own: unknown[] = [];
    const redo: number[][] = [];
    const link = new LiveLink({
      url: "ws://x",
      token: () => "tok",
      watchList: () => watch,
      onVersions: () => {},
      onCells: (frame) => (frames.push(frame), take()),
      onOwn: (cells) => own.push(cells),
      onRedo: (zones) => redo.push(zones),
      onSight: () => {},
      socket: () => {
        const socket = new FakeSocket();
        sockets.push(socket);
        return socket;
      },
      timers: { setTimeout, clearTimeout, setInterval, clearInterval },
    });
    return { link, frames, own, redo };
  };

  it("hands on pushed cells, own cells and the players whose relation changed", () => {
    const { link, frames, own, redo } = withCells(() => true);
    const socket = signIn(link);
    socket.hear({ type: "live.cells", id: "5-0", z: [[1, 4]], c: [[12, 13, { uid: 3 }]], ad: [{ alliance_id: 2 }], rz: [1] });
    socket.hear({ type: "live.own", c: [[12, 13, { uid: 1, mine: 1 }]] });
    socket.hear({ type: "live.redo", u: [7, 8] });
    expect(frames).toEqual([{ id: "5-0", z: [[1, 4]], c: [[12, 13, { uid: 3 }]], ad: [{ alliance_id: 2 }], rz: [1] }]);
    expect(own).toEqual([[[12, 13, { uid: 1, mine: 1 }]]]);
    expect(redo).toEqual([[7, 8]]);
    expect(link.seenId).toBe("5-0");
  });

  it("after a reconnect the first watch asks for what was missed since the last push taken", () => {
    const { link } = withCells(() => true);
    const first = signIn(link);
    first.hear({ type: "live.cells", id: "7-0", z: [[1, 4]], c: [] });
    first.hear({ type: "live.cells", id: "6-3", z: [[1, 3]], c: [] });
    first.drop();
    vi.advanceTimersByTime(FIRST_RETRY_MS);
    const second = sockets.at(-1)!;
    second.opened();
    second.hear({ type: "live.ok" });
    expect(second.sent[1]).toEqual({ type: "live.watch", z: [1, 2], since: "7-0", away: expect.any(Number) });
  });

  it("a push the map did not take (hidden tab) is not counted: coming back replays it", () => {
    const { link } = withCells(() => false);
    const socket = signIn(link);
    socket.hear({ type: "live.cells", id: "9-0", z: [[1, 4]], c: [] });
    expect(link.seenId).toBeNull();
    socket.sent.length = 0;
    link.check();
    expect(socket.sent).toEqual([{ type: "live.watch", z: [1, 2] }]);
  });

  it("the tab coming back replays from the last push; the 5-minute check does not", () => {
    const { link } = withCells(() => true);
    const socket = signIn(link);
    socket.hear({ type: "live.cells", id: "9-0", z: [[1, 4]], c: [] });
    socket.sent.length = 0;
    vi.advanceTimersByTime(CHECK_MS);
    expect(socket.sent.at(-1)).toEqual({ type: "live.watch", z: [1, 2] });
    link.check();
    expect(socket.sent.at(-1)).toEqual({ type: "live.watch", z: [1, 2], since: "9-0" });
  });
});
