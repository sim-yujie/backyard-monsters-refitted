import { afterEach, beforeEach, describe, expect, jest, test } from "bun:test";

import type { VisitorYard } from "../services/yard/live/visitorYard.js";
import { markOf, marksOf } from "../services/yard/live/visitorYard.js";
import type { SocketData } from "./chatState.js";
import { closeYard, initYardGateway, MAX_YARD_SOCKETS_EACH, routeYard, yardGatewaySize, yardsWritten } from "./yardGateway.js";

type ServerWebSocket<T> = import("bun").ServerWebSocket<T>;

/**
 * A visit's live yard: a ticket signs a socket in to one yard; it is told what
 * changes at the second it does or once it is written; nothing is read for a
 * yard nobody watches.
 */

const START = 1_800_000_000;
const now = () => Math.floor(Date.now() / 1000);

const fakeSocket = () => {
  const sent: { type: string; c?: unknown[]; all?: boolean }[] = [];
  const closed: number[] = [];
  const ws = {
    data: { userId: null, displayName: "", lastMsgAt: 0 } as SocketData,
    readyState: 1,
    send: (text: string) => void sent.push(JSON.parse(text)),
    close: (code: number) => void closed.push(code),
  } as unknown as ServerWebSocket<SocketData>;
  return { ws, sent, closed };
};

let reads: number[];
/** The yard's one job ends then; the harvester counts on at every read. */
let endsAt: number;
let level: number;
let broken: boolean;

const yardNow = (): VisitorYard => ({
  buildings: {
    "5": { id: 5, t: 20, X: 0, Y: 0, ...(now() < endsAt ? { l: level, busy: "upgrade" } : { l: level + 1 }) },
    "6": { id: 6, t: 1, X: 0, Y: 0, l: 3, st: now() } as never,
  } as never,
  health: {},
});
const mark = () => markOf(marksOf(yardNow()));

let tickets: Map<string, { viewer: number; yard: number; mark: string }>;
const open: ServerWebSocket<SocketData>[] = [];

/** Lets the promises between two timers run. */
const settle = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};
const pass = async (seconds: number) => {
  for (let i = 0; i < seconds * 4; i++) {
    jest.advanceTimersByTime(250);
    await settle();
  }
};

const visit = async (viewer: number, yard = 900, at = mark()) => {
  const socket = fakeSocket();
  const ticket = `ticket-${viewer}-${yard}-${tickets.size}`;
  tickets.set(ticket, { viewer, yard, mark: at });
  open.push(socket.ws);
  expect(await routeYard(socket.ws, JSON.stringify({ type: "yard.auth", ticket }))).toBe(true);
  await settle();
  return socket;
};

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(START * 1_000 + 400);
  reads = [];
  level = 4;
  endsAt = START + 10;
  broken = false;
  tickets = new Map();
  initYardGateway({
    redeem: async (ticket) => tickets.get(ticket) ?? null,
    read: async () => {
      reads.push(now());
      if (broken) throw new Error("no database");
      return { yard: yardNow(), next: now() < endsAt ? endsAt : null };
    },
    warn: () => undefined,
  });
});

afterEach(() => {
  for (const ws of open.splice(0)) closeYard(ws);
  jest.useRealTimers();
  expect(yardGatewaySize()).toEqual({ sockets: 0, yards: 0 });
});

describe("a visit's live yard", () => {
  test("a building is finished at the second it is, for everyone watching, from two reads", async () => {
    const [a, b] = [await visit(1), await visit(2)];
    expect(a.sent).toEqual([{ type: "yard.ok" }]);
    await pass(1);
    const joined = reads.length;
    expect(joined).toBe(2);
    await pass(8);
    expect(reads).toHaveLength(joined);
    expect(a.sent).toHaveLength(1);
    await pass(1);
    expect(reads.slice(joined)).toEqual([endsAt]);
    const told = { type: "yard.change", c: [["5", { id: 5, t: 20, X: 0, Y: 0, l: 5 }, null]] };
    expect(a.sent.slice(1)).toEqual([told]);
    expect(b.sent.slice(1)).toEqual([told]);
    // Nothing more to wait for: no timer, no read.
    await pass(120);
    expect(reads).toHaveLength(joined + 1);
  });

  test("a write is read once a second at most, and tells nothing when nothing a visitor sees changed", async () => {
    const a = await visit(1);
    await pass(5);
    const before = reads.length;
    for (let i = 0; i < 8; i++) {
      yardsWritten("[900,901]");
      await pass(0.25);
    }
    await pass(1);
    expect(reads.length - before).toBeLessThanOrEqual(4);
    expect(a.sent).toHaveLength(1);

    level = 7;
    yardsWritten("[900]");
    await pass(1);
    expect(a.sent.at(-1)).toMatchObject({ type: "yard.change", c: [["5", { l: 7, busy: "upgrade" }, null]] });
  });

  test("the first read after a sign-in fails: whoever the yard changed under is still brought level by the next (review 2, no. 14)", async () => {
    const loaded = mark();
    await pass(11); // The job ends between the load and the sign-in.
    broken = true;
    const a = await visit(1, 900, loaded);
    const b = await visit(2);
    expect([a.sent, b.sent]).toEqual([[{ type: "yard.ok" }], [{ type: "yard.ok" }]]);
    await pass(5);
    broken = false;
    await pass(31);
    expect(a.sent[1]).toMatchObject({ type: "yard.change", all: true });
    expect(a.sent[1]!.c).toContainEqual(["5", { id: 5, t: 20, X: 0, Y: 0, l: 5 }, null]);
    expect(a.sent).toHaveLength(2);
    // As it was when they loaded it: nothing to say.
    expect(b.sent).toHaveLength(1);
  });

  test("a crowd signing in at once shares a read (review 2, no. 14)", async () => {
    const all = await Promise.all(Array.from({ length: 200 }, (_, i) => visit(i + 1, 900, i % 2 ? "older" : mark())));
    await pass(2);
    expect(reads.length).toBeLessThanOrEqual(2);
    expect(all.map((one) => one.sent.length)).toEqual(all.map((_, i) => (i % 2 ? 2 : 1)));
  });

  test("a yard that changed between its load and the sign-in is sent whole", async () => {
    const a = await visit(1, 900, "older");
    expect(a.sent[1]).toMatchObject({ all: true });
    expect(a.sent[1]!.c).toHaveLength(2);
  });

  test("nobody watching: nothing is read, whatever is written", async () => {
    const a = await visit(1);
    closeYard(a.ws);
    const before = reads.length;
    yardsWritten("[900]");
    yardsWritten("not json");
    await pass(30);
    expect(reads).toHaveLength(before);
    expect(yardGatewaySize()).toEqual({ sockets: 0, yards: 0 });
  });

  test("a read that fails is tried again later, and the finish is still told", async () => {
    const a = await visit(1);
    broken = true;
    await pass(12);
    expect(a.sent).toHaveLength(1);
    broken = false;
    await pass(30);
    expect(a.sent.at(-1)).toMatchObject({ c: [["5", { l: 5 }, null]] });
  });

  test("a bad ticket and one tab too many are refused, and other frames left alone", async () => {
    const bad = fakeSocket();
    await routeYard(bad.ws, '{"type":"yard.auth","ticket":"unknown"}');
    expect([bad.sent, bad.closed]).toEqual([[{ type: "yard.fail" }], [1008]]);
    for (let i = 0; i < MAX_YARD_SOCKETS_EACH; i++) await visit(1);
    expect((await visit(1)).closed).toEqual([1008]);
    expect(await routeYard(fakeSocket().ws, '{"type":"auth"}')).toBe(false);
  });
});
